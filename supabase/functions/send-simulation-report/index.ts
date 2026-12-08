import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { Resend } from "https://esm.sh/resend@4.0.0";
import { adminClient, forbidden, getUserId, ownsRoom, unauthorized } from "../_shared/auth-guard.ts";
import { experimentoDaAtividade } from "../_shared/experimento-correcao.ts";

// Tipo de sala -> tabelas. Só estas salas podem enviar relatório, e só para participantes delas.
const SALAS: Record<string, { sala: string; participantes: string }> = {
  simulation: { sala: "simulation_rooms", participantes: "simulation_participants" },
  soap: { sala: "soap_rooms", participantes: "soap_participants" },
  reconciliation: { sala: "reconciliation_rooms", participantes: "reconciliation_participants" },
  documentation: { sala: "documentation_rooms", participantes: "documentation_participants" },
  biomedicine: { sala: "biomedicine_rooms", participantes: "biomedicine_participants" },
  dentistry: { sala: "dentistry_rooms", participantes: "dentistry_participants" },
  medicine: { sala: "medicine_rooms", participantes: "medicine_participants" },
  nursing: { sala: "nursing_rooms", participantes: "nursing_participants" },
  nutrition: { sala: "nutrition_rooms", participantes: "nutrition_participants" },
  physiotherapy: { sala: "physiotherapy_rooms", participantes: "physiotherapy_participants" },
};
const MAX_PDF_BASE64 = 8_000_000; // ~6 MB de PDF

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const FROM_EMAIL = "ProvaFácil <noreply@tbl.posologia.app>";

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const userId = await getUserId(req);
    if (!userId) return unauthorized(corsHeaders);

    const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
    if (!RESEND_API_KEY) {
      throw new Error("Serviço de email não configurado");
    }
    const resend = new Resend(RESEND_API_KEY);

    const { emails, pdfBase64, fileName, roomTitle, stageName, studentNames, roomId, roomKind, siteUrl } = await req.json();

    // A sala tem que ser do usuário que chama, e os e-mails só podem ser de participantes dela (sem isso a função seria um relé de e-mail).
    const tabelas = typeof roomKind === "string" ? SALAS[roomKind] : undefined;
    if (!tabelas || typeof roomId !== "string" || !(await ownsRoom(tabelas.sala, roomId, userId))) return forbidden(corsHeaders);

    if (!emails || !Array.isArray(emails) || emails.length === 0) {
      return new Response(JSON.stringify({ error: "No emails provided" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!pdfBase64) {
      return new Response(JSON.stringify({ error: "No PDF provided" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (typeof pdfBase64 !== "string" || pdfBase64.length > MAX_PDF_BASE64) {
      return new Response(JSON.stringify({ error: "PDF grande demais" }), { status: 413, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const { data: partes } = await adminClient().from(tabelas.participantes).select("student_email").eq("room_id", roomId);
    const validos = new Set((partes || []).map((p: any) => String(p.student_email || "").trim().toLowerCase()).filter(Boolean));

    const namesText = Array.isArray(studentNames) && studentNames.length > 0 ? studentNames.join(" e ") : "Aluno(a)";
    // Pesquisa (E6): se a sala da anamnese está num projeto com experimento de feedback, o e-mail convida o aluno a opinar.
    let convitePesquisa = "";
    if (roomKind === "simulation" && typeof siteUrl === "string" && /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(siteUrl)) {
      try {
        const db = adminClient();
        const { data: links } = await db.from("class_activity_links").select("class_id").eq("activity_type", "simulation_anamnese").eq("activity_id", roomId);
        const classId = links?.[0]?.class_id;
        const exp = classId ? await experimentoDaAtividade(db, { classId, modulo: "anamnese", kind: "feedback", atividadeEm: new Date().toISOString() }) : null;
        if (exp) {
          convitePesquisa = `<p>Se você participa da pesquisa, conte em 1 minuto o que achou do feedback: <a href="${escapeHtml(siteUrl)}/percepcao-feedback">responder</a>. Você vai precisar do PIN da sala e do seu e-mail. Responder não muda a sua nota.</p>`;
        }
      } catch (e) { console.warn("convite de pesquisa:", e); }
    }
    const safeStageName = escapeHtml(stageName || "Simulação");
    const safeRoomTitle = escapeHtml(roomTitle || "Sala");
    const subject = `Relatório ${stageName || "Simulação"} — ${roomTitle || "Sala"}`;
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background-color: #2563eb; padding: 20px; border-radius: 8px 8px 0 0;">
          <h1 style="color: white; margin: 0; font-size: 20px;">Relatório de Simulação</h1>
          <p style="color: rgba(255,255,255,0.8); margin: 5px 0 0;">ProvaFácil</p>
        </div>
        <div style="border: 1px solid #e5e7eb; border-top: none; padding: 20px; border-radius: 0 0 8px 8px;">
          <p>Olá, <strong>${escapeHtml(namesText)}</strong>,</p>
          <p>Segue em anexo o relatório detalhado da etapa <strong>${safeStageName}</strong> da sala <strong>${safeRoomTitle}</strong>.</p>
          <p>O relatório traz suas notas, o parecer do professor e, quando houver, a correção item a item feita com apoio de inteligência artificial.</p>
          ${convitePesquisa}
          <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;" />
          <p style="font-size: 12px; color: #6b7280;">Este email foi enviado automaticamente pelo ProvaFácil.</p>
        </div>
      </div>
    `;

    const results = [];
    for (const email of emails) {
      if (!validos.has(String(email || "").trim().toLowerCase())) {
        results.push({ email, success: false, error: "e-mail não é de participante da sala" });
        continue;
      }
      try {
        const { data, error } = await resend.emails.send({
          from: FROM_EMAIL,
          to: [email],
          subject,
          html,
          attachments: [
            {
              filename: fileName || `relatorio-${String(stageName || "simulacao").toLowerCase()}.pdf`,
              content: pdfBase64,
            },
          ],
        });
        if (error) {
          console.error("Email send error for", email, error);
        }
        const errorMsg = error ? (error.message || JSON.stringify(error)) : undefined;
        results.push({ email, success: !error, data, error: errorMsg });
      } catch (err) {
        console.error("Fetch error for", email, err);
        results.push({ email, success: false, error: String(err) });
      }
    }

    return new Response(JSON.stringify({ results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("send-simulation-report error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
