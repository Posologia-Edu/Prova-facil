// Ajustes de gabarito de uma prova já aplicada (decisão D6): anular questão, aceitar outra resposta e recalcular as notas.
// Só o professor dono da publicação. Cada ajuste fica registrado em exam_question_overrides (quem, quando, por quê).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { gradeObjective, isObjectiveType, norm, normTF } from "../_shared/exam-grading.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const PAGE = 1000;
const IN_CHUNK = 100;

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function getAuthenticatedUserId(req: Request) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;
  const authClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data, error } = await authClient.auth.getUser();
  if (error || !data.user) return null;
  return data.user.id;
}

async function assertPublicationOwner(req: Request, supabase: any, publicationId: string) {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) return { errorResponse: json({ error: "Não autenticado." }, 401) };

  const { data: publication, error } = await supabase
    .from("exam_publications")
    .select("id, user_id, exam_id")
    .eq("id", publicationId)
    .maybeSingle();

  if (error || !publication) return { errorResponse: json({ error: "Publicação não encontrada." }, 404) };
  if (publication.user_id !== userId) return { errorResponse: json({ error: "Acesso negado." }, 403) };
  return { userId, publication };
}

/** Lê todas as linhas de uma consulta, página por página (o Supabase corta em 1000 sem avisar). */
async function fetchAll(page: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: any }>): Promise<any[]> {
  const all: any[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    const rows = data || [];
    all.push(...rows);
    if (rows.length < PAGE) break;
  }
  return all;
}

interface RegradeStats {
  updatedSessions: number;
  updatedAnswers: number;
  failed: number;
}

const effectiveScore = (a: any) => Number(a.teacher_score ?? a.ai_score ?? a.points_earned) || 0;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Reaplica a correção em todas as respostas objetivas da publicação e refaz os totais das sessões enviadas. */
async function recalculate(supabase: any, publicationId: string, examId: string): Promise<RegradeStats> {
  const stats: RegradeStats = { updatedSessions: 0, updatedAnswers: 0, failed: 0 };

  const overrideRows = await fetchAll((from, to) =>
    supabase.from("exam_question_overrides").select("question_id, mode, correct_letters").eq("publication_id", publicationId).order("question_id").range(from, to)
  );
  const overrides: Record<string, { mode: "annul" | "set_correct"; correct_letters: string[] | null }> = {};
  for (const o of overrideRows) overrides[o.question_id] = { mode: o.mode, correct_letters: o.correct_letters };

  const examQuestions = await fetchAll((from, to) =>
    supabase.from("exam_questions").select("question_id, points").eq("exam_id", examId).order("question_id").range(from, to)
  );
  const pointsByQuestion: Record<string, number> = {};
  for (const eq of examQuestions) pointsByQuestion[eq.question_id] = eq.points != null ? Number(eq.points) : 1;

  const bank: Record<string, { type: string; content: Record<string, any> }> = {};
  for (const ids of chunk(examQuestions.map((q: any) => q.question_id), IN_CHUNK)) {
    const { data, error } = await supabase.from("question_bank").select("id, type, content_json").in("id", ids);
    if (error) throw error;
    for (const q of data || []) bank[q.id] = { type: q.type, content: (q.content_json || {}) as Record<string, any> };
  }

  const sessions = await fetchAll((from, to) =>
    supabase
      .from("exam_sessions")
      .select("id, status, shuffle_map, total_score, max_score")
      .eq("publication_id", publicationId)
      .in("status", ["submitted", "graded"])
      .order("id")
      .range(from, to)
  );

  for (const group of chunk(sessions, 50)) {
    const ids = group.map((s: any) => s.id);
    const answers = await fetchAll((from, to) =>
      supabase.from("student_answers").select("*").in("session_id", ids).order("id").range(from, to)
    );
    const bySession: Record<string, any[]> = {};
    for (const a of answers) (bySession[a.session_id] ||= []).push(a);

    for (const sess of group) {
      const list = bySession[sess.id] || [];
      const shuffleMap = (sess.shuffle_map || {}) as Record<string, string[]>;
      let sessionTouched = false;
      let sessionFailed = false;

      for (const a of list) {
        const q = bank[a.question_id];
        if (!q || !isObjectiveType(q.type)) continue; // dissertativas não mudam
        if (a.teacher_score != null) continue; // nota que o professor lançou à mão não é sobrescrita

        const points = a.max_points != null ? Number(a.max_points) : (pointsByQuestion[a.question_id] ?? 1);
        const graded = gradeObjective({
          type: q.type,
          content: q.content,
          answerJson: a.answer_json,
          shuffleMapForQuestion: shuffleMap[a.question_id],
          points,
          override: overrides[a.question_id],
        });

        const clearsAi = a.ai_score != null; // associação antiga corrigida pela IA: agora vale a correção em código
        const same =
          a.is_correct === graded.isCorrect &&
          Number(a.points_earned) === graded.pointsEarned &&
          a.grading_status === "graded" &&
          !clearsAi;
        if (same) continue;

        const patch: Record<string, unknown> = {
          is_correct: graded.isCorrect,
          points_earned: graded.pointsEarned,
          grading_status: "graded",
        };
        if (clearsAi) {
          patch.ai_score = null;
          patch.ai_feedback = null;
        }
        const { error } = await supabase.from("student_answers").update(patch).eq("id", a.id);
        if (error) {
          console.error("regrade: erro ao gravar resposta", a.id, error);
          stats.failed++;
          sessionFailed = true;
          continue;
        }
        Object.assign(a, patch);
        stats.updatedAnswers++;
        sessionTouched = true;
      }

      // Totais refeitos a partir de todas as respostas (inclui as dissertativas, que não mudaram)
      const total = round2(list.reduce((s: number, a: any) => s + effectiveScore(a), 0));
      const max = round2(list.reduce((s: number, a: any) => s + (Number(a.max_points) || 0), 0));
      const totalChanged = Number(sess.total_score) !== total || Number(sess.max_score) !== max;
      if (!sessionFailed && (sessionTouched || totalChanged) && list.length > 0) {
        const { error } = await supabase.from("exam_sessions").update({ total_score: total, max_score: max }).eq("id", sess.id);
        if (error) {
          console.error("regrade: erro ao gravar sessão", sess.id, error);
          stats.failed++;
        } else {
          stats.updatedSessions++;
        }
      }
    }
  }

  return stats;
}

function respondStats(stats: RegradeStats, extra: Record<string, unknown> = {}) {
  if (stats.failed > 0) {
    return json({ error: `O recálculo falhou em ${stats.failed} gravação(ões). Rode "Recalcular" de novo.`, ...stats, ...extra }, 500);
  }
  return json({ success: true, ...stats, ...extra });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  try {
    const body = await req.json();
    const { action, publicationId } = body;
    if (!action) return json({ error: "Ação obrigatória." }, 400);
    if (!publicationId) return json({ error: "publicationId obrigatório." }, 400);

    const auth = await assertPublicationOwner(req, supabase, publicationId);
    if (auth.errorResponse) return auth.errorResponse;
    const { userId, publication } = auth;

    if (action === "list-overrides") {
      const { data, error } = await supabase
        .from("exam_question_overrides")
        .select("id, question_id, mode, correct_letters, note, created_by, created_at")
        .eq("publication_id", publicationId)
        .order("created_at");
      if (error) return json({ error: "Não foi possível ler os ajustes." }, 500);
      return json({ overrides: data || [] });
    }

    if (action === "set-override") {
      const { questionId, mode, correctLetters, note } = body;
      if (!questionId) return json({ error: "questionId obrigatório." }, 400);
      if (mode !== "annul" && mode !== "set_correct") return json({ error: "Modo inválido." }, 400);

      const { data: eq } = await supabase
        .from("exam_questions")
        .select("question_id")
        .eq("exam_id", publication.exam_id)
        .eq("question_id", questionId)
        .maybeSingle();
      if (!eq) return json({ error: "Esta questão não pertence à prova." }, 404);

      const { data: q } = await supabase.from("question_bank").select("type").eq("id", questionId).maybeSingle();
      if (!q || !isObjectiveType(q.type)) return json({ error: "Só questões objetivas podem ser ajustadas." }, 400);

      let letters: string[] | null = null;
      if (mode === "set_correct") {
        if (q.type === "matching") return json({ error: "Associação só pode ser anulada." }, 400);
        const raw: unknown[] = Array.isArray(correctLetters) ? correctLetters : [];
        if (q.type === "true_false") {
          letters = [...new Set(raw.map((l) => normTF(l)).filter((l): l is "true" | "false" => !!l))];
        } else {
          letters = [...new Set(raw.map((l) => norm(l)).filter((l) => /^[a-z]$/.test(l)))];
        }
        if (letters.length === 0) return json({ error: "Informe pelo menos uma resposta correta." }, 400);
      }

      const { error: upErr } = await supabase
        .from("exam_question_overrides")
        .upsert(
          {
            publication_id: publicationId,
            question_id: questionId,
            mode,
            correct_letters: letters,
            note: typeof note === "string" && note.trim() ? note.trim().slice(0, 500) : null,
            created_by: userId,
            created_at: new Date().toISOString(),
          },
          { onConflict: "publication_id,question_id" },
        );
      if (upErr) {
        console.error("set-override:", upErr);
        return json({ error: "Não foi possível salvar o ajuste." }, 500);
      }

      return respondStats(await recalculate(supabase, publicationId, publication.exam_id));
    }

    if (action === "remove-override") {
      const { questionId } = body;
      if (!questionId) return json({ error: "questionId obrigatório." }, 400);
      const { error: delErr } = await supabase
        .from("exam_question_overrides")
        .delete()
        .eq("publication_id", publicationId)
        .eq("question_id", questionId);
      if (delErr) {
        console.error("remove-override:", delErr);
        return json({ error: "Não foi possível remover o ajuste." }, 500);
      }
      return respondStats(await recalculate(supabase, publicationId, publication.exam_id));
    }

    if (action === "recalculate") {
      return respondStats(await recalculate(supabase, publicationId, publication.exam_id));
    }

    return json({ error: "Ação inválida." }, 400);
  } catch (err) {
    console.error("exam-regrade error:", err);
    return json({ error: "Erro interno." }, 500);
  }
});
