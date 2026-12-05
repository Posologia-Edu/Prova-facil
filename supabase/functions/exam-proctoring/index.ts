import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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

async function getAuthenticatedUserId(req: Request) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return null;

  const authClient = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } },
  );

  const { data, error } = await authClient.auth.getUser();
  if (error || !data.user) return null;
  return data.user.id;
}

async function assertPublicationOwner(req: Request, supabase: any, publicationId: string) {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) {
    return { errorResponse: json({ error: "Não autenticado." }, 401) };
  }

  const { data: publication, error } = await supabase
    .from("exam_publications")
    .select("id, user_id")
    .eq("id", publicationId)
    .maybeSingle();

  if (error || !publication) {
    return { errorResponse: json({ error: "Publicação não encontrada." }, 404) };
  }

  if (publication.user_id !== userId) {
    return { errorResponse: json({ error: "Acesso negado." }, 403) };
  }

  return { userId };
}

const DEFAULT_RETENTION_DAYS = 30;
const MIN_RETENTION_DAYS = 7;
const MAX_RETENTION_DAYS = 365;

function retentionDaysOf(cfg: any): number {
  const n = Math.round(Number(cfg?.photoRetentionDays));
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_RETENTION_DAYS;
  return Math.max(MIN_RETENTION_DAYS, Math.min(MAX_RETENTION_DAYS, n));
}

/** Apaga do storage todas as fotos de uma sessão e marca a sessão. Devolve quantos arquivos saíram. */
async function purgeSessionPhotos(supabase: any, sessionId: string, reason: string): Promise<number> {
  let removed = 0;
  // o storage lista no máximo 1000 por chamada; repete até esvaziar a pasta
  for (let round = 0; round < 20; round++) {
    const { data: files, error } = await supabase.storage.from("exam-proctoring").list(sessionId, { limit: 1000 });
    if (error) throw error;
    if (!files || files.length === 0) break;
    const paths = files.filter((f: any) => f.name).map((f: any) => `${sessionId}/${f.name}`);
    const { error: rmErr } = await supabase.storage.from("exam-proctoring").remove(paths);
    if (rmErr) throw rmErr;
    removed += paths.length;
    if (files.length < 1000) break;
  }
  await supabase
    .from("exam_sessions")
    .update({ photo_url: null, photos_purged_at: new Date().toISOString() })
    .eq("id", sessionId);
  await supabase.from("exam_audit_logs").insert({
    session_id: sessionId,
    event_type: "photos_purged",
    event_data: { reason, files: removed },
  });
  return removed;
}

/** Rotina de retenção: apaga as fotos das sessões cujo prazo venceu. Roda sob demanda (sem agendador). */
async function purgeExpiredPhotos(supabase: any, maxSessions = 25): Promise<{ sessions: number; files: number }> {
  const oldest = new Date(Date.now() - MIN_RETENTION_DAYS * 86400_000).toISOString();
  const { data: candidates } = await supabase
    .from("exam_sessions")
    .select("id, started_at, finished_at, status, exam_publications(exams(proctoring_config))")
    .not("photo_url", "is", null)
    .is("photos_purged_at", null)
    .lt("started_at", oldest)
    .order("started_at", { ascending: true })
    .limit(maxSessions * 4);
  let sessions = 0;
  let files = 0;
  for (const s of candidates || []) {
    if (sessions >= maxSessions) break;
    const days = retentionDaysOf((s as any).exam_publications?.exams?.proctoring_config);
    const base = new Date((s as any).finished_at || (s as any).started_at).getTime();
    if (!Number.isFinite(base) || Date.now() < base + days * 86400_000) continue;
    try {
      files += await purgeSessionPhotos(supabase, (s as any).id, "retention_expired");
      sessions++;
    } catch (e) {
      console.error("purge error", (s as any).id, e);
    }
  }
  return { sessions, files };
}

function runInBackground(p: Promise<unknown>) {
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(p.catch((e) => console.error("background error", e)));
  else p.catch((e) => console.error("background error", e));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  try {
    const body = await req.json();
    const { action } = body;

    if (action === "log-event") {
      const { sessionId, eventType, eventData } = body;
      if (!sessionId || !eventType) return json({ error: "Missing sessionId or eventType" }, 400);

      // O navegador só pode relatar estes eventos. Bloqueio e desbloqueio são decididos aqui no servidor.
      const violationEvents = ["focus_lost", "fullscreen_exit", "copy_attempt", "paste_attempt", "cut_attempt", "contextmenu_attempt", "keyboard_shortcut_blocked", "printscreen_attempt"];
      const allowedEvents = [...violationEvents, "session_started", "webcam_denied"];
      if (!allowedEvents.includes(eventType)) return json({ success: true, ignored: true });

      let safeData: Record<string, unknown> = {};
      if (eventData && typeof eventData === "object" && !Array.isArray(eventData)) {
        try {
          if (JSON.stringify(eventData).length <= 4000) safeData = eventData;
        } catch { /* ignora */ }
      }

      const { data: session } = await supabase
        .from("exam_sessions")
        .select("id, status, violation_count, exam_publications(exams(proctoring_config))")
        .eq("id", sessionId)
        .maybeSingle();

      if (!session) return json({ error: "Sessão não encontrada." }, 404);

      // Só sessão em andamento registra evento (bloqueada, enviada ou corrigida ignoram)
      if (session.status !== "in_progress") {
        return json({ success: true, ignored: true, blocked: session.status === "blocked", violationCount: session.violation_count || 0 });
      }

      await supabase.from("exam_audit_logs").insert({
        session_id: sessionId,
        event_type: eventType,
        event_data: safeData,
      });

      let violationCount = session.violation_count || 0;
      let blocked = false;

      if (violationEvents.includes(eventType)) {
        // soma atômica no banco (sem perder evento quando chegam vários juntos)
        const { data: bumped } = await supabase.rpc("bump_exam_violation", { _session: sessionId });
        if (typeof bumped === "number") violationCount = bumped;

        const cfg = ((session as any).exam_publications?.exams?.proctoring_config || {}) as { maxViolations?: number };
        const max = Number(cfg.maxViolations) || 0;
        if (max > 0 && violationCount >= max) {
          const { data: locked } = await supabase
            .from("exam_sessions")
            .update({ status: "blocked", blocked_at: new Date().toISOString() })
            .eq("id", sessionId)
            .eq("status", "in_progress")
            .select("id");
          if (locked && locked.length > 0) {
            blocked = true;
            await supabase.from("exam_audit_logs").insert({
              session_id: sessionId,
              event_type: "session_blocked",
              event_data: { reason: "max_violations_reached", count: violationCount },
            });
          }
        }
      }

      // Aproveita o início de uma sessão para varrer as fotos vencidas (não há agendador no projeto)
      if (eventType === "session_started") runInBackground(purgeExpiredPhotos(supabase, 10));

      if (eventType === "session_started" && safeData.fingerprint) {
        await supabase
          .from("exam_sessions")
          .update({ device_fingerprint: safeData.fingerprint })
          .eq("id", sessionId)
          .eq("status", "in_progress");
      }

      return json({ success: true, blocked, violationCount });
    }

    if (action === "capture-photo") {
      const { sessionId, photoBase64 } = body;
      if (!sessionId || !photoBase64) return json({ error: "Missing data" }, 400);

      const { data: session } = await supabase
        .from("exam_sessions")
        .select("id, status")
        .eq("id", sessionId)
        .maybeSingle();

      if (!session) return json({ error: "Sessão não encontrada." }, 404);
      if (session.status !== "in_progress") return json({ success: true, ignored: true });

      // foto de 320x240 em JPEG tem poucas dezenas de KB; recusa o que passar muito disso
      if (typeof photoBase64 !== "string" || photoBase64.length > 700_000) return json({ error: "Imagem inválida." }, 400);
      const base64Data = photoBase64.replace(/^data:image\/\w+;base64,/, "");
      let binaryData: Uint8Array;
      try {
        binaryData = Uint8Array.from(atob(base64Data), c => c.charCodeAt(0));
      } catch {
        return json({ error: "Imagem inválida." }, 400);
      }

      const timestamp = Date.now();
      const filePath = `${sessionId}/${timestamp}.jpg`;

      const { error: uploadErr } = await supabase.storage
        .from("exam-proctoring")
        .upload(filePath, binaryData, {
          contentType: "image/jpeg",
          upsert: false,
        });

      if (uploadErr) {
        console.error("Upload error:", uploadErr);
        return json({ error: "Failed to upload photo" }, 500);
      }

      const { data: sess } = await supabase
        .from("exam_sessions")
        .select("photo_url")
        .eq("id", sessionId)
        .single();

      if (sess && !sess.photo_url) {
        await supabase
          .from("exam_sessions")
          .update({ photo_url: filePath, photos_purged_at: null })
          .eq("id", sessionId);
      }

      await supabase.from("exam_audit_logs").insert({
        session_id: sessionId,
        event_type: "photo_captured",
        event_data: { path: filePath },
      });

      return json({ success: true, path: filePath });
    }

    if (action === "get-violations") {
      const { publicationId } = body;
      if (!publicationId) return json({ error: "Missing publicationId" }, 400);

      const auth = await assertPublicationOwner(req, supabase, publicationId);
      if (auth.errorResponse) return auth.errorResponse;

      const { data: sessions } = await supabase
        .from("exam_sessions")
        .select("id, student_name, student_email, status, violation_count, device_fingerprint, photo_url, photos_purged_at")
        .eq("publication_id", publicationId)
        .order("violation_count", { ascending: false });

      if (!sessions) return json({ sessions: [], logs: [], photoPaths: {}, retentionDays: DEFAULT_RETENTION_DAYS });

      // A visita do professor também varre as fotos vencidas (deste e de outros exames)
      try { await purgeExpiredPhotos(supabase, 10); } catch (e) { console.error("purge on view", e); }

      const { data: pubCfg } = await supabase
        .from("exam_publications")
        .select("exams(proctoring_config)")
        .eq("id", publicationId)
        .maybeSingle();
      const retentionDays = retentionDaysOf((pubCfg as any)?.exams?.proctoring_config);

      const sessionIds = sessions.map(s => s.id);

      // Todos os logs, em páginas (o limite do banco é 1000 linhas por consulta); teto de 20 mil para não estourar a resposta
      const MAX_LOGS = 20000;
      const logs: any[] = [];
      for (let i = 0; i < sessionIds.length && logs.length < MAX_LOGS; i += 50) {
        const batch = sessionIds.slice(i, i + 50);
        for (let from = 0; logs.length < MAX_LOGS; from += 1000) {
          const { data } = await supabase
            .from("exam_audit_logs")
            .select("*")
            .in("session_id", batch)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, from + 999);
          if (!data || data.length === 0) break;
          logs.push(...data);
          if (data.length < 1000) break;
        }
      }

      const photoPaths: Record<string, string[]> = {};
      for (const sess of sessions) {
        if (sess.photo_url || sess.violation_count > 0) {
          const { data: files } = await supabase.storage
            .from("exam-proctoring")
            .list(sess.id, { limit: 100, sortBy: { column: "created_at", order: "asc" } });
          if (files && files.length > 0) {
            photoPaths[sess.id] = files.map(f => `${sess.id}/${f.name}`);
          }
        }
      }

      return json({ sessions, logs, photoPaths, retentionDays, logsTruncated: logs.length >= MAX_LOGS });
    }

    if (action === "purge-photos") {
      // O professor apaga agora as fotos de uma sessão ou de toda a aplicação, sem esperar o prazo
      const { publicationId, sessionId } = body;
      if (!publicationId) return json({ error: "Missing publicationId" }, 400);

      const auth = await assertPublicationOwner(req, supabase, publicationId);
      if (auth.errorResponse) return auth.errorResponse;

      let query = supabase.from("exam_sessions").select("id").eq("publication_id", publicationId);
      if (sessionId) query = query.eq("id", sessionId);
      const { data: targets } = await query;

      let files = 0;
      let sessionsDone = 0;
      for (const t of targets || []) {
        try {
          files += await purgeSessionPhotos(supabase, (t as any).id, "teacher_request");
          sessionsDone++;
        } catch (e) {
          console.error("manual purge error", e);
        }
      }
      return json({ success: true, sessions: sessionsDone, files });
    }

    if (action === "unlock-session") {
      const { sessionId } = body;
      if (!sessionId) return json({ error: "Missing sessionId" }, 400);

      const { data: session, error: sessionError } = await supabase
        .from("exam_sessions")
        .select("id, publication_id, status, blocked_at, paused_seconds")
        .eq("id", sessionId)
        .maybeSingle();

      if (sessionError || !session) {
        return json({ error: "Sessão não encontrada." }, 404);
      }

      const auth = await assertPublicationOwner(req, supabase, session.publication_id);
      if (auth.errorResponse) return auth.errorResponse;

      // Só se desbloqueia sessão bloqueada (não reabre prova enviada ou corrigida)
      if (session.status !== "blocked") return json({ error: "Esta sessão não está bloqueada." }, 409);

      // O tempo em que o aluno ficou bloqueado não conta no cronômetro dele
      const blockedMs = session.blocked_at ? Math.max(0, Date.now() - new Date(session.blocked_at).getTime()) : 0;
      const { error: unlockErr } = await supabase
        .from("exam_sessions")
        .update({
          status: "in_progress",
          finished_at: null,
          violation_count: 0,
          blocked_at: null,
          paused_seconds: (Number(session.paused_seconds) || 0) + Math.round(blockedMs / 1000),
        })
        .eq("id", sessionId)
        .eq("status", "blocked");
      if (unlockErr) {
        console.error("unlock error:", unlockErr);
        return json({ error: "Não foi possível desbloquear." }, 500);
      }

      await supabase.from("exam_audit_logs").insert({
        session_id: sessionId,
        event_type: "session_unblocked",
        event_data: { teacher_user_id: auth.userId },
      });

      return json({ success: true });
    }

    return json({ error: "Invalid action" }, 400);
  } catch (err) {
    console.error("Error:", err);
    return json({ error: "Internal error" }, 500);
  }
});