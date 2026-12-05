// Creates a mock-trial generation job and triggers the worker.
// Returns { jobId } immediately so the client can subscribe to progress.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  try {
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");

    // Authenticate user via the supplied token
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: "Não autenticado" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userId = userData.user.id;

    const body = await req.json();

    // ---- Controle de um job existente: cancelar, retomar ou dar por travado ----
    if (body?.action === "cancel" || body?.action === "resume" || body?.action === "expire") {
      const sbAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
      const { data: j } = await sbAdmin
        .from("mock_trial_generation_jobs")
        .select("id, user_id, status, mode, case_id, blueprint_json, sections_json, updated_at")
        .eq("id", body.jobId)
        .maybeSingle();
      const json = (o: unknown, status = 200) =>
        new Response(JSON.stringify(o), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (!j) return json({ error: "Geração não encontrada" }, 404);
      if (j.user_id !== userId) return json({ error: "Sem permissão" }, 403);
      const emAndamento = !["completed", "failed"].includes(j.status);
      const restauraCaso = async () => {
        if (j.mode === "regenerate" && j.case_id) {
          await sbAdmin.from("mock_trial_cases").update({ generation_status: "ready" }).eq("id", j.case_id);
        }
      };

      if (body.action === "cancel") {
        if (!emAndamento) return json({ ok: true, status: j.status });
        await sbAdmin.from("mock_trial_generation_jobs").update({
          status: "failed", last_error: "Cancelado pelo professor", current_step: "Cancelado", finished_at: new Date().toISOString(),
        }).eq("id", j.id);
        await restauraCaso();
        return json({ ok: true, status: "failed" });
      }

      if (body.action === "expire") {
        // só dá por travado quem não mexe há mais de 5 minutos
        const parado = Date.now() - new Date(j.updated_at).getTime();
        if (!emAndamento || parado < 5 * 60 * 1000) return json({ ok: true, status: j.status, expired: false });
        await sbAdmin.from("mock_trial_generation_jobs").update({
          status: "failed", last_error: "A geração parou de responder há mais de 5 minutos. Use Retomar para continuar de onde parou.",
          finished_at: new Date().toISOString(),
        }).eq("id", j.id);
        await restauraCaso();
        return json({ ok: true, status: "failed", expired: true });
      }

      // resume: só um job que falhou volta a rodar, continuando dos passos já salvos
      if (j.status !== "failed") return json({ error: "Só é possível retomar uma geração que falhou." }, 409);
      // zera a contagem de tentativas: o passo que falhou ganha duas tentativas novas
      const { _attempts: _zerar, ...secoesSalvas } = ((j as any).sections_json || {}) as Record<string, unknown>;
      await sbAdmin.from("mock_trial_generation_jobs").update({
        status: j.blueprint_json ? "generating_section" : "queued",
        last_error: null, finished_at: null, current_step: "Retomando", sections_json: secoesSalvas,
      }).eq("id", j.id);
      if (j.mode === "regenerate" && j.case_id) {
        await sbAdmin.from("mock_trial_cases").update({ generation_status: "generating" }).eq("id", j.case_id);
      }
      fetch(`${SUPABASE_URL}/functions/v1/mock-trial-worker`, {
        method: "POST",
        headers: { Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ jobId: j.id }),
      }).catch((e) => console.error("worker invoke failed:", (e as Error).message));
      return json({ ok: true, status: "resumed" });
    }

    const {
      mockTrialId,
      caseId, // optional: regenerating existing case
      mode, // "create" | "regenerate"
      learningObjectives,
      caseNumber,
      pdfContent,
    } = body;

    if (!mockTrialId) {
      return new Response(JSON.stringify({ error: "mockTrialId obrigatório" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // Verify ownership
    const { data: trial, error: trialErr } = await sb
      .from("mock_trials")
      .select("id, user_id")
      .eq("id", mockTrialId)
      .single();
    if (trialErr || !trial) {
      return new Response(JSON.stringify({ error: "Júri Simulado não encontrado" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (trial.user_id !== userId) {
      return new Response(JSON.stringify({ error: "Sem permissão" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // If regenerate: mark case as generating
    if (mode === "regenerate" && caseId) {
      await sb.from("mock_trial_cases").update({ generation_status: "generating" }).eq("id", caseId);
    }

    const { data: job, error: jobErr } = await sb
      .from("mock_trial_generation_jobs")
      .insert({
        mock_trial_id: mockTrialId,
        case_id: caseId || null,
        mode: mode || "create",
        status: "queued",
        current_step: "Aguardando início",
        progress: 0,
        learning_objectives: learningObjectives || null,
        case_number: caseNumber || null,
        pdf_content: pdfContent || null,
        user_id: userId,
      })
      .select()
      .single();
    if (jobErr) throw jobErr;

    // Fire worker (don't await — return to client immediately)
    fetch(`${SUPABASE_URL}/functions/v1/mock-trial-worker`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ jobId: job.id }),
    }).catch((e) => console.error("worker invoke failed:", (e as Error).message));

    return new Response(JSON.stringify({ jobId: job.id }), {
      status: 202,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("mock-trial-job error:", e);
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
