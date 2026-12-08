import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { registrarEvento } from "../_shared/pesquisa-evento.ts";
import {
  norm,
  getAlternatives,
  toOriginalLetter,
  publicContent,
  gradeObjective,
  isObjectiveType,
  type Alt,
} from "../_shared/exam-grading.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Tolerância entre o relógio do aluno e o do servidor no envio (o cronômetro da tela usa o prazo do servidor).
const GRACE_MS = 30_000;
const MAX_ANSWER_TEXT = 30_000;
const MAX_ANSWER_JSON = 20_000;

// ─── Utilidades ───────────────────────────────────────────────────────────

const escapeLike = (s: string) => s.replace(/[\\%_]/g, "\\$&");
const isEmail = (s: string) => s.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(s);

function hashToInt(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  return Math.abs(h) || 1;
}
function seededShuffle<T>(arr: T[], seed: string): T[] {
  let s = hashToInt(seed);
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    s ^= s << 13;
    s ^= s >> 17;
    s ^= s << 5;
    s = s >>> 0;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function deadlineMs(sess: any, limitMinutes: number): number {
  const start = new Date(sess.clock_started_at || sess.started_at).getTime();
  return start + Number(limitMinutes) * 60_000 + (Number(sess.paused_seconds) || 0) * 1000;
}

function isCaseStem(type: string, points: unknown) {
  return type === "case_stem" || Number(points) === 0;
}

function cleanAnswer(a: any) {
  const text = String(a?.answer_text ?? "").slice(0, MAX_ANSWER_TEXT);
  let jsonVal: Record<string, unknown> = {};
  if (a?.answer_json && typeof a.answer_json === "object" && !Array.isArray(a.answer_json)) {
    try {
      if (JSON.stringify(a.answer_json).length <= MAX_ANSWER_JSON) jsonVal = a.answer_json;
    } catch { /* ignora */ }
  }
  return { answer_text: text, answer_json: jsonVal };
}

async function getUserIdFromRequest(req: Request): Promise<string | null> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;
  const authClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data, error } = await authClient.auth.getUser();
  if (error || !data.user) return null;
  return data.user.id;
}

// ─── Fechamento da sessão (envio do aluno e envio automático por tempo) ───

type FinalizeResult =
  | { ok: true; totalScore: number; maxScore: number; hasSubjective: boolean }
  | { ok: false; already: true }
  | { ok: false; error: string };

/**
 * Corrige as objetivas no servidor e fecha a sessão. `payload` = respostas enviadas pelo aluno; sem payload usa só o que já foi salvo.
 * Só a primeira chamada fecha a sessão (o UPDATE final exige status in_progress); as outras recebem already.
 */
async function finalizeSession(supabase: any, sess: any, examId: string, payload: Record<string, any> | null): Promise<FinalizeResult> {
  const { data: examQuestions, error: eqErr } = await supabase
    .from("exam_questions")
    .select("question_id, points")
    .eq("exam_id", examId);
  if (eqErr) return { ok: false, error: "Falha ao ler as questões da prova." };

  const questionIds = (examQuestions || []).map((eq: any) => eq.question_id);
  const { data: bankQuestions, error: bqErr } = await supabase
    .from("question_bank")
    .select("id, type, content_json")
    .in("id", questionIds);
  if (bqErr) return { ok: false, error: "Falha ao ler as questões da prova." };

  const { data: existingRows, error: exErr } = await supabase
    .from("student_answers")
    .select("id, question_id, answer_text, answer_json")
    .eq("session_id", sess.id);
  if (exErr) return { ok: false, error: "Falha ao ler as respostas salvas." };

  const existing: Record<string, any> = {};
  for (const r of existingRows || []) if (!existing[r.question_id]) existing[r.question_id] = r;

  const shuffleMap = (sess.shuffle_map || {}) as Record<string, string[]>;

  // Ajustes de gabarito feitos pelo professor (anulação, resposta aceita) valem também para quem entrega depois
  const overrides: Record<string, { mode: "annul" | "set_correct"; correct_letters: string[] | null }> = {};
  const { data: overrideRows, error: ovErr } = await supabase
    .from("exam_question_overrides")
    .select("question_id, mode, correct_letters")
    .eq("publication_id", sess.publication_id);
  if (ovErr) console.warn("Não foi possível ler os ajustes de gabarito:", ovErr.message);
  for (const o of overrideRows || []) overrides[o.question_id] = { mode: o.mode, correct_letters: o.correct_letters };

  let totalScore = 0;
  let maxScore = 0;
  let hasSubjective = false;
  const failures: string[] = [];

  for (const eq of examQuestions || []) {
    const bq = (bankQuestions || []).find((b: any) => b.id === eq.question_id);
    const type = bq?.type || "open_ended";
    if (isCaseStem(type, eq.points)) continue;

    const points = eq.points != null ? Number(eq.points) : 1;
    maxScore += points;

    const prev = existing[eq.question_id];
    const given = payload && payload[eq.question_id] ? cleanAnswer(payload[eq.question_id]) : null;
    const answerText = given ? given.answer_text : prev?.answer_text || "";
    const answerJson = given ? given.answer_json : prev?.answer_json || {};

    let isCorrect: boolean | null = null;
    let pointsEarned = 0;
    let gradingStatus = "pending";
    const content = (bq?.content_json || {}) as Record<string, any>;

    if (isObjectiveType(type)) {
      // objetivas e associação são corrigidas aqui, em código, com os ajustes de gabarito da publicação
      const graded = gradeObjective({
        type,
        content,
        answerJson: answerJson as Record<string, any>,
        shuffleMapForQuestion: shuffleMap[eq.question_id],
        points,
        override: overrides[eq.question_id],
      });
      if (graded.keyMissing) console.warn(`Questão ${eq.question_id} sem gabarito: nota 0.`);
      isCorrect = graded.isCorrect;
      pointsEarned = graded.pointsEarned;
      gradingStatus = "graded";
      totalScore += pointsEarned;
    } else if (type === "open_ended") {
      hasSubjective = true;
    }

    const row = {
      session_id: sess.id,
      question_id: eq.question_id,
      answer_text: answerText,
      answer_json: answerJson,
      is_correct: isCorrect,
      points_earned: pointsEarned,
      max_points: points,
      grading_status: gradingStatus,
    };

    let error: any = null;
    if (prev) {
      ({ error } = await supabase.from("student_answers").update(row).eq("id", prev.id));
    } else {
      ({ error } = await supabase.from("student_answers").insert(row));
      if (error?.code === "23505") {
        // outra chamada gravou a mesma resposta no meio tempo: atualiza
        ({ error } = await supabase.from("student_answers").update(row).eq("session_id", sess.id).eq("question_id", eq.question_id));
      }
    }
    if (error) {
      console.error("Erro ao gravar resposta:", eq.question_id, error);
      failures.push(eq.question_id);
    }
  }

  if (failures.length > 0) return { ok: false, error: "Não foi possível gravar todas as respostas. Tente enviar de novo." };

  const { data: claimed, error: claimErr } = await supabase
    .from("exam_sessions")
    .update({
      status: "submitted",
      finished_at: new Date().toISOString(),
      total_score: totalScore,
      max_score: maxScore,
    })
    .eq("id", sess.id)
    .eq("status", "in_progress")
    .select("id");

  if (claimErr) {
    console.error("Erro ao fechar a sessão:", claimErr);
    return { ok: false, error: "Não foi possível finalizar a prova. Tente enviar de novo." };
  }
  if (!claimed || claimed.length === 0) return { ok: false, already: true };

  return { ok: true, totalScore, maxScore, hasSubjective };
}

/** Pede a correção por IA das discursivas sem segurar a resposta ao aluno. */
function triggerAiGrading(sessionId: string) {
  const task = (async () => {
    try {
      const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/grade-exam`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
        },
        body: JSON.stringify({ sessionId }),
      });
      if (!res.ok) console.warn("grade-exam respondeu", res.status, await res.text().catch(() => ""));
    } catch (e) {
      console.warn("Correção por IA ficará para o professor acionar:", e);
    }
  })();
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(task);
}

/** Sessão do aluno com os dados da publicação; null se e-mail e sessão não casam. */
async function getSession(supabase: any, sessionId: string, normalizedEmail: string) {
  const { data } = await supabase
    .from("exam_sessions")
    .select("*, exam_publications(*)")
    .eq("id", sessionId)
    .eq("student_email", normalizedEmail)
    .maybeSingle();
  return data || null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  try {
    // sendBeacon manda o corpo como texto; req.json() aceita os dois
    const body = await req.json();
    const { action } = body;

    // ─── VALIDATE: email + pin → check class enrollment, return session ───
    if (action === "validate") {
      const { email, pin } = body;
      if (!email || !pin) return json({ error: "Email e PIN são obrigatórios." }, 400);

      const normalizedEmail = String(email).trim().toLowerCase();
      const normalizedPin = String(pin).trim().toLowerCase();
      if (!isEmail(normalizedEmail)) return json({ error: "E-mail inválido." }, 400);

      const { data: pubs, error: pubErr } = await supabase
        .from("exam_publications")
        .select("id, exam_id, user_id, time_limit_minutes, start_at, end_at, is_active, exams(title, class_id, deleted_at)")
        .eq("access_code", normalizedPin)
        .eq("is_active", true)
        .limit(2);

      const pub = pubs && pubs.length === 1 ? pubs[0] : null;
      if (pubErr || !pub) return json({ error: "Código de acesso inválido ou prova indisponível." }, 404);

      const now = new Date();
      if (pub.start_at && new Date(pub.start_at) > now) return json({ error: "Esta prova ainda não está disponível." }, 403);
      if (pub.end_at && new Date(pub.end_at) < now) return json({ error: "O prazo para esta prova já expirou." }, 403);

      const exam = pub.exams as unknown as { title: string; class_id: string | null; deleted_at: string | null };
      if (!exam || exam.deleted_at) return json({ error: "Esta prova não está mais disponível." }, 404);
      if (!exam?.class_id) return json({ error: "Esta prova não está vinculada a nenhuma turma." }, 400);

      // ilike com os curingas % e _ escapados: o e-mail tem de ser o do aluno, nunca um padrão
      const { data: students, error: studentErr } = await supabase
        .from("class_students")
        .select("id, student_name, student_email")
        .eq("class_id", exam.class_id)
        .ilike("student_email", escapeLike(normalizedEmail))
        .limit(1);

      const student = students?.[0] || null;
      if (studentErr || !student) {
        return json({ error: "Seu e-mail não está cadastrado nesta turma. Entre em contato com seu professor." }, 403);
      }

      const findExisting = async () => {
        const { data } = await supabase
          .from("exam_sessions")
          .select("id, status")
          .eq("publication_id", pub.id)
          .eq("student_email", normalizedEmail)
          .order("created_at", { ascending: true })
          .limit(1);
        return data?.[0] || null;
      };
      const respondExisting = (s: { id: string; status: string }) => {
        if (s.status === "submitted" || s.status === "graded") {
          return json({ sessionId: s.id, status: "finished", examTitle: exam.title });
        }
        if (s.status === "blocked") {
          return json({
            error: "Sua prova foi bloqueada por violações de segurança. Aguarde o desbloqueio do professor para continuar.",
            status: "blocked",
            sessionId: s.id,
            examTitle: exam.title,
          }, 403);
        }
        return json({ sessionId: s.id, status: "in_progress", examTitle: exam.title });
      };

      const existingSession = await findExisting();
      if (existingSession) return respondExisting(existingSession);

      // Limite do plano gratuito (10 alunos por prova)
      const teacherUserId = pub.user_id;
      let teacherIsPremium = false;

      const { data: invitation } = await supabase
        .from("admin_invitations")
        .select("id")
        .eq("created_user_id", teacherUserId)
        .eq("status", "completed")
        .maybeSingle();

      if (invitation) {
        teacherIsPremium = true;
      } else {
        try {
          const Stripe = (await import("https://esm.sh/stripe@18.5.0")).default;
          const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
          if (stripeKey) {
            const { data: teacherAuth } = await supabase.auth.admin.getUserById(teacherUserId);
            if (teacherAuth?.user?.email) {
              const stripe = new Stripe(stripeKey, { apiVersion: "2025-08-27.basil" });
              const customers = await stripe.customers.list({ email: teacherAuth.user.email, limit: 1 });
              if (customers.data.length > 0) {
                const subs = await stripe.subscriptions.list({ customer: customers.data[0].id, status: "active", limit: 1 });
                if (subs.data.length > 0) teacherIsPremium = true;
              }
            }
          }
        } catch (e) { console.warn("Stripe check failed, assuming free plan:", e); }
      }

      if (!teacherIsPremium) {
        const FREE_STUDENT_LIMIT = 10;
        const { count: sessionCount } = await supabase
          .from("exam_sessions")
          .select("id", { count: "exact", head: true })
          .eq("publication_id", pub.id);

        if (sessionCount !== null && sessionCount >= FREE_STUDENT_LIMIT) {
          return json({ error: `Esta prova atingiu o limite de ${FREE_STUDENT_LIMIT} alunos do plano gratuito do professor.` }, 403);
        }
      }

      const { data: newSession, error: sessErr } = await supabase
        .from("exam_sessions")
        .insert({
          publication_id: pub.id,
          student_email: normalizedEmail,
          student_name: student.student_name,
          status: "in_progress",
        })
        .select("id")
        .single();

      if (sessErr) {
        // duplo clique ou duas abas: o índice único barra a segunda; devolve a sessão que já existe
        if (sessErr.code === "23505") {
          const again = await findExisting();
          if (again) return respondExisting(again);
        }
        console.error("Session creation error:", sessErr);
        return json({ error: "Erro ao iniciar sessão." }, 500);
      }

      return json({ sessionId: newSession.id, status: "new", examTitle: exam.title });
    }

    // ─── LOAD: get questions for a session ───
    if (action === "load") {
      const { sessionId, email } = body;
      if (!sessionId || !email) return json({ error: "Dados incompletos." }, 400);

      const normalizedEmail = String(email).trim().toLowerCase();
      const sess = await getSession(supabase, sessionId, normalizedEmail);

      if (!sess) return json({ error: "Sessão não encontrada." }, 404);
      if (sess.status === "blocked") {
        return json({ error: "Sua prova está bloqueada aguardando liberação do professor.", status: "blocked" }, 423);
      }
      if (sess.status !== "in_progress") return json({ error: "Esta prova já foi finalizada.", status: "finished" }, 400);

      const pub = sess.exam_publications as unknown as { exam_id: string; time_limit_minutes: number };

      // O relógio começa na primeira abertura da prova (não na tela de consentimento nem no login)
      if (!sess.clock_started_at) {
        const nowIso = new Date().toISOString();
        const { data: started } = await supabase
          .from("exam_sessions")
          .update({ clock_started_at: nowIso })
          .eq("id", sessionId)
          .is("clock_started_at", null)
          .select("clock_started_at");
        if (started && started.length > 0) {
          sess.clock_started_at = started[0].clock_started_at;
        } else {
          const { data: fresh } = await supabase.from("exam_sessions").select("clock_started_at").eq("id", sessionId).maybeSingle();
          sess.clock_started_at = fresh?.clock_started_at || nowIso;
        }
      }

      const remaining = Math.max(0, Math.floor((deadlineMs(sess, pub.time_limit_minutes) - Date.now()) / 1000));

      if (remaining <= 0) {
        const result = await finalizeSession(supabase, sess, pub.exam_id, null);
        if (result.ok && result.hasSubjective) triggerAiGrading(sessionId);
        return json({ error: "Tempo esgotado. Sua prova foi enviada automaticamente.", status: "finished" }, 400);
      }

      const { data: exam } = await supabase.from("exams").select("title, proctoring_config, class_id").eq("id", pub.exam_id).single();
      const proctoringConfig = (exam as any)?.proctoring_config || {};
      // Pesquisa: evento de entrada, só se o aluno for elegível em algum projeto. Nunca derruba a prova.
      await registrarEvento(supabase, { modulo: "prova", classId: (exam as any)?.class_id, email: normalizedEmail, evento: "entrar", refType: "exam_session", refId: String(sessionId) });

      const { data: examQuestions } = await supabase
        .from("exam_questions")
        .select("question_id, position, points, section_name")
        .eq("exam_id", pub.exam_id)
        .order("position");

      if (!examQuestions?.length) return json({ error: "Nenhuma questão encontrada." }, 404);

      const questionIds = examQuestions.map((eq) => eq.question_id);
      const { data: bankQuestions } = await supabase
        .from("question_bank")
        .select("id, type, content_json")
        .in("id", questionIds);

      const storedMap: Record<string, string[]> = { ...((sess.shuffle_map as Record<string, string[]>) || {}) };
      let mapChanged = false;

      let questions = examQuestions.map((eq) => {
        const bq = bankQuestions?.find((b) => b.id === eq.question_id);
        const type = bq?.type || "open_ended";
        const raw = (bq?.content_json as Record<string, any>) || {};
        const content = publicContent(raw);

        if (type === "multiple_choice") {
          const alts = getAlternatives(raw);
          const upper = alts.length > 0 && /[A-Z]/.test(alts[0].letter);
          let order: Alt[] = alts;
          const stored = storedMap[eq.question_id];
          const byLetter = new Map(alts.map((a) => [norm(a.letter), a]));
          const storedIsValid = !!stored && stored.length === alts.length && stored.every((l) => byLetter.has(norm(l)));

          if (storedIsValid) {
            // a sessão já tem uma ordem gravada: respeita (a prova recarregada mostra o mesmo que o aluno viu)
            order = stored.map((l) => byLetter.get(norm(l))!);
          } else {
            if (stored) {
              // a questão mudou no banco depois que a ordem foi gravada: descarta a ordem velha
              delete storedMap[eq.question_id];
              mapChanged = true;
            }
            if (proctoringConfig.shuffleAlternatives && alts.length > 1) {
              order = seededShuffle(alts, sessionId + eq.question_id);
            }
            // A correção traduz a letra exibida para a original por este mapa; só precisa dele se a ordem ou as letras mudaram
            const identity = order.every((a, i) => norm(a.letter) === String.fromCharCode(97 + i));
            if (!identity) {
              storedMap[eq.question_id] = order.map((a) => norm(a.letter));
              mapChanged = true;
            }
          }

          // Letras exibidas sempre em sequência (A, B, C...)
          content.alternatives = order.map((a, i) => ({
            letter: String.fromCharCode((upper ? 65 : 97) + i),
            text: a.text,
            image: a.image,
          }));
        }

        return {
          id: eq.question_id,
          type,
          content_json: content,
          position: eq.position,
          points: eq.points != null ? Number(eq.points) : 1,
          section_name: eq.section_name || "Geral",
          stem_id: null as string | null,
        };
      });

      // Cada questão aponta para o enunciado-base dela (o último da mesma seção na ordem original),
      // para o vínculo sobreviver ao embaralhamento.
      {
        let lastStem: (typeof questions)[number] | null = null;
        for (const q of questions) {
          if (isCaseStem(q.type, q.points)) {
            lastStem = q;
          } else if (lastStem && lastStem.section_name === q.section_name) {
            q.stem_id = lastStem.id;
          }
        }
      }

      if (mapChanged) {
        const { error: mapErr } = await supabase.from("exam_sessions").update({ shuffle_map: storedMap }).eq("id", sessionId).eq("status", "in_progress");
        if (mapErr) {
          console.error("Erro ao gravar o mapa de embaralhamento:", mapErr);
          return json({ error: "Não foi possível iniciar a prova. Tente novamente." }, 500);
        }
      }

      // Embaralhamento de questões por GRUPO: o enunciado-base fica sempre colado às questões dele
      if (proctoringConfig.shuffleQuestions) {
        const kidsOf = new Map<string, typeof questions>();
        for (const q of questions) {
          if (q.stem_id) kidsOf.set(q.stem_id, [...(kidsOf.get(q.stem_id) || []), q]);
        }
        const units: (typeof questions)[] = [];
        for (const q of questions) {
          if (isCaseStem(q.type, q.points)) {
            units.push([q, ...seededShuffle(kidsOf.get(q.id) || [], sessionId + "|" + q.id)]);
          } else if (!q.stem_id) {
            units.push([q]);
          }
        }
        questions = seededShuffle(units, sessionId).flat();
      }

      const { data: existingAnswers } = await supabase
        .from("student_answers")
        .select("question_id, answer_text, answer_json")
        .eq("session_id", sessionId);

      return json({
        examTitle: exam?.title || "Prova",
        timeLeft: remaining,
        questions,
        existingAnswers: existingAnswers || [],
        proctoringConfig,
        violationCount: sess.violation_count || 0,
      });
    }

    // ─── SAVE-PROGRESS: periodically save answers without finishing ───
    if (action === "save-progress") {
      const { sessionId, email, answers } = body;
      if (!sessionId || !email) return json({ error: "Dados incompletos." }, 400);

      const normalizedEmail = String(email).trim().toLowerCase();
      const sess = await getSession(supabase, sessionId, normalizedEmail);

      if (!sess) return json({ error: "Sessão não encontrada." }, 404);
      if (sess.status === "blocked") {
        return json({ error: "Sua prova está bloqueada aguardando liberação do professor.", status: "blocked" }, 423);
      }
      if (sess.status !== "in_progress") return json({ error: "Prova já finalizada.", status: "finished" }, 400);

      const pub = sess.exam_publications as unknown as { exam_id: string; time_limit_minutes: number };
      const deadline = deadlineMs(sess, pub.time_limit_minutes);
      if (Date.now() > deadline + GRACE_MS) {
        const result = await finalizeSession(supabase, sess, pub.exam_id, null);
        if (result.ok && result.hasSubjective) triggerAiGrading(sessionId);
        return json({ error: "Tempo esgotado. Sua prova foi enviada automaticamente.", status: "finished", expired: true }, 200);
      }

      // Só aceita respostas de questões que pertencem a esta prova
      const { data: examQuestions } = await supabase
        .from("exam_questions")
        .select("question_id")
        .eq("exam_id", pub.exam_id);
      const valid = new Set((examQuestions || []).map((q: any) => q.question_id));

      const { data: existingRows } = await supabase
        .from("student_answers")
        .select("id, question_id")
        .eq("session_id", sessionId);
      const existing: Record<string, string> = {};
      for (const r of existingRows || []) if (!existing[r.question_id]) existing[r.question_id] = r.id;

      let failed = 0;
      for (const [questionId, ans] of Object.entries(answers || {})) {
        if (!valid.has(questionId)) continue;
        const clean = cleanAnswer(ans);
        const answerData = {
          session_id: sessionId,
          question_id: questionId,
          answer_text: clean.answer_text,
          answer_json: clean.answer_json,
          grading_status: "pending",
        };
        let error: any = null;
        if (existing[questionId]) {
          ({ error } = await supabase.from("student_answers").update(answerData).eq("id", existing[questionId]));
        } else {
          ({ error } = await supabase.from("student_answers").insert(answerData));
          if (error?.code === "23505") {
            ({ error } = await supabase.from("student_answers").update(answerData).eq("session_id", sessionId).eq("question_id", questionId));
          }
        }
        if (error) {
          console.error("save-progress error:", questionId, error);
          failed++;
        }
      }

      if (failed > 0) return json({ error: "Não foi possível salvar todas as respostas." }, 500);
      return json({ success: true, timeLeft: Math.max(0, Math.floor((deadline - Date.now()) / 1000)) });
    }

    // ─── SUBMIT: save answers and finish ───
    if (action === "submit") {
      const { sessionId, email, answers } = body;
      if (!sessionId || !email) return json({ error: "Dados incompletos." }, 400);

      const normalizedEmail = String(email).trim().toLowerCase();
      const sess = await getSession(supabase, sessionId, normalizedEmail);

      if (!sess) return json({ error: "Sessão não encontrada." }, 404);
      if (sess.status === "blocked") {
        return json({ error: "Sua prova está bloqueada aguardando liberação do professor.", status: "blocked" }, 423);
      }
      // Reenvio não altera nada: a prova já enviada fica como está
      if (sess.status !== "in_progress") {
        return json({ success: true, alreadySubmitted: true, status: "finished" });
      }

      const pub = sess.exam_publications as unknown as { exam_id: string; time_limit_minutes: number };
      const expired = Date.now() > deadlineMs(sess, pub.time_limit_minutes) + GRACE_MS;

      // Fora do prazo: vale só o que já estava salvo, não o que veio neste envio
      const result = await finalizeSession(supabase, sess, pub.exam_id, expired ? null : (answers || {}));

      if (!result.ok) {
        if ("already" in result) return json({ success: true, alreadySubmitted: true, status: "finished" });
        return json({ error: result.error }, 500);
      }

      if (result.hasSubjective) triggerAiGrading(sessionId);

      // Pesquisa: evento de envio (só se elegível). Nunca derruba a prova.
      try {
        const { data: exEnvio } = await supabase.from("exams").select("class_id").eq("id", pub.exam_id).maybeSingle();
        await registrarEvento(supabase, { modulo: "prova", classId: (exEnvio as any)?.class_id, email: normalizedEmail, evento: "enviar", refType: "exam_session", refId: String(sessionId), meta: { expirou: expired } });
      } catch { /* a pesquisa nunca atrapalha a prova */ }

      return json({ success: true, expired, totalScore: result.totalScore, maxScore: result.maxScore });
    }

    // ─── RESULTS: resultado de uma sessão já enviada, conforme o que o professor liberou ───
    if (action === "results") {
      const { sessionId, email } = body;
      if (!sessionId || !email) return json({ error: "Dados incompletos." }, 400);

      const normalizedEmail = String(email).trim().toLowerCase();
      const sess = await getSession(supabase, sessionId, normalizedEmail);

      if (!sess) return json({ error: "Sessão não encontrada." }, 404);
      if (sess.status !== "submitted" && sess.status !== "graded") {
        return json({ error: "O resultado só fica disponível depois do envio da prova.", status: sess.status }, 403);
      }

      const pub = sess.exam_publications as unknown as {
        exam_id: string;
        release_grade: boolean;
        release_key: boolean;
        release_comments: boolean;
      };
      const release = {
        grade: pub.release_grade !== false,
        key: pub.release_key === true,
        comments: pub.release_comments === true,
      };

      const { data: exam } = await supabase.from("exams").select("title").eq("id", pub.exam_id).single();

      const { data: rows } = await supabase
        .from("student_answers")
        .select("*, question_bank(type, content_json)")
        .eq("session_id", sessionId)
        .order("created_at");

      // Ajustes de gabarito (questão anulada, resposta aceita): o aluno só vê quando o gabarito foi liberado
      const overrideByQuestion: Record<string, string> = {};
      if (release.key) {
        const { data: ovRows } = await supabase
          .from("exam_question_overrides")
          .select("question_id, mode")
          .eq("publication_id", sess.publication_id);
        for (const o of ovRows || []) overrideByQuestion[o.question_id] = o.mode;
      }

      // Experimento de correção (pesquisa): enquanto o professor não revisou a resposta, o aluno não vê a nota da IA,
      // nem o comentário dela, nem o total da prova. A resposta aparece como "em correção".
      const aguardaDocente = new Set(["pending", "ai_blind", "ai_assist"]);
      const emExperimento = (rows || []).some((a: any) => a.grading_status === "ai_blind" || a.grading_status === "ai_assist");
      const mascarar = (a: any) => emExperimento && aguardaDocente.has(a.grading_status);
      const totalEmCorrecao = emExperimento && (rows || []).some((a: any) =>
        aguardaDocente.has(a.grading_status) && a.question_bank?.type === "open_ended" && String(a.answer_text || "").trim() !== "");

      let totalEarned = 0;
      let totalMax = 0;
      const answers = (rows || []).map((linha: any) => {
        const a = mascarar(linha)
          ? { ...linha, grading_status: "pending", ai_score: null, ai_feedback: null, points_earned: null, teacher_score: null, teacher_feedback: null }
          : linha;
        const earned = Number(a.teacher_score ?? a.ai_score ?? a.points_earned) || 0;
        totalEarned += earned;
        totalMax += Number(a.max_points) || 0;

        const raw = (a.question_bank?.content_json || {}) as Record<string, any>;
        const content = publicContent(raw);
        if (release.key) {
          if (typeof raw.answer_key === "string") content.answer_key = raw.answer_key;
          if (typeof raw.explanation === "string") content.explanation = raw.explanation;
        }

        return {
          id: a.id,
          question_id: a.question_id,
          answer_text: a.answer_text,
          answer_json: a.answer_json,
          max_points: release.key || release.grade ? a.max_points : null,
          grading_status: a.grading_status,
          is_correct: release.key ? a.is_correct : null,
          points_earned: release.key ? a.points_earned : null,
          ai_score: release.key ? a.ai_score : null,
          teacher_score: release.key ? a.teacher_score : null,
          ai_feedback: release.comments ? a.ai_feedback : null,
          teacher_feedback: release.comments ? a.teacher_feedback : null,
          override: release.key ? overrideByQuestion[a.question_id] || null : null,
          question_bank: a.question_bank ? { type: a.question_bank.type, content_json: content } : null,
        };
      });

      return json({
        examTitle: exam?.title || "Prova",
        session: {
          status: sess.status,
          total_score: release.grade && !totalEmCorrecao ? sess.total_score : null,
          max_score: release.grade && !totalEmCorrecao ? sess.max_score : null,
          started_at: sess.started_at,
          finished_at: sess.finished_at,
        },
        release,
        totals: release.grade && !totalEmCorrecao ? { earned: totalEarned, max: totalMax } : null,
        answers,
      });
    }

    // ─── CLEANUP-EXPIRED: o professor dono fecha as sessões vencidas da publicação ───
    if (action === "cleanup-expired") {
      const { publicationId } = body;
      if (!publicationId) return json({ error: "publicationId obrigatório." }, 400);

      const userId = await getUserIdFromRequest(req);
      if (!userId) return json({ error: "Não autenticado." }, 401);

      const { data: pub } = await supabase
        .from("exam_publications")
        .select("id, exam_id, user_id, time_limit_minutes")
        .eq("id", publicationId)
        .maybeSingle();

      if (!pub) return json({ error: "Publicação não encontrada." }, 404);
      if (pub.user_id !== userId) return json({ error: "Acesso negado." }, 403);

      const { data: sessions } = await supabase
        .from("exam_sessions")
        .select("*")
        .eq("publication_id", publicationId)
        .eq("status", "in_progress")
        .not("clock_started_at", "is", null);

      let closedCount = 0;
      for (const s of sessions || []) {
        if (deadlineMs(s, pub.time_limit_minutes) <= Date.now()) {
          const result = await finalizeSession(supabase, s, pub.exam_id, null);
          if (result.ok) {
            closedCount++;
            if (result.hasSubjective) triggerAiGrading(s.id);
          }
        }
      }

      return json({ success: true, closedCount });
    }

    return json({ error: "Ação inválida." }, 400);
  } catch (err) {
    console.error("Error:", err);
    return json({ error: "Erro interno." }, 500);
  }
});
