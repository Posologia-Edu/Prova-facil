import { useEffect, useRef, useCallback, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogAction } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Camera, Shield, AlertTriangle } from "lucide-react";

const FUNCTION_URL = `https://${import.meta.env.VITE_SUPABASE_PROJECT_ID}.supabase.co/functions/v1/exam-proctoring`;

export interface ProctoringConfig {
  fullscreen?: boolean;
  blockCopyPaste?: boolean;
  shuffleQuestions?: boolean;
  shuffleAlternatives?: boolean;
  requirePhoto?: boolean;
  periodicPhotos?: boolean;
  photoIntervalMinutes?: number;
  /** Dias até as fotos serem apagadas (padrão 30). */
  photoRetentionDays?: number;
  watermark?: boolean;
  maxViolations?: number;
  /** Pesquisa (N2): pede ao aluno a confiança em cada questão objetiva. */
  askConfidence?: boolean;
}

interface ExamProctoringProps {
  config: ProctoringConfig;
  sessionId: string;
  studentName?: string;
  studentEmail?: string;
  onBlocked?: () => void;
  /** Violações que o servidor já tinha contado quando a prova foi aberta (recarregar a página não zera). */
  initialViolationCount?: number;
  children: React.ReactNode;
}

export default function ExamProctoring({
  config,
  sessionId,
  studentName = "",
  studentEmail = "",
  onBlocked,
  initialViolationCount = 0,
  children,
}: ExamProctoringProps) {
  const [consentGiven, setConsentGiven] = useState(false);
  const [showConsent, setShowConsent] = useState(true);
  const [blocked, setBlocked] = useState(false);
  const [violationCount, setViolationCount] = useState(initialViolationCount);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const photoIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const hasLogged = useRef(false);
  const awayRef = useRef(false);
  const graceUntilRef = useRef(0);

  const hasAnyFeature = config.fullscreen || config.blockCopyPaste || config.requirePhoto || config.periodicPhotos || config.watermark;

  const logEvent = useCallback(async (eventType: string, eventData: Record<string, unknown> = {}): Promise<{ blocked?: boolean; violationCount?: number } | null> => {
    try {
      const res = await fetch(FUNCTION_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "log-event", sessionId, eventType, eventData }),
      });
      return await res.json();
    } catch {
      return null;
    }
  }, [sessionId]);

  // A contagem e o bloqueio são do servidor: o navegador só relata o evento e mostra o que o servidor devolve.
  const incrementViolation = useCallback(async (type: string, label?: string) => {
    if (blocked) return;

    const result = await logEvent(type);
    if (result && typeof result.violationCount === "number") {
      setViolationCount(result.violationCount);
      if (label) {
        toast.warning(`Violação registrada: ${label} (${result.violationCount}/${config.maxViolations || "∞"})`);
      }
      if (result.blocked) {
        setBlocked(true);
        onBlocked?.();
        toast.error("Prova bloqueada por excesso de violações.");
      }
    } else {
      // sem resposta do servidor (conexão): mostra a ocorrência, mas quem bloqueia é o servidor
      setViolationCount(prev => prev + 1);
      if (label) toast.warning(`Violação registrada: ${label}`);
    }
  }, [blocked, config.maxViolations, logEvent, onBlocked]);

  // Capture photo from webcam
  const capturePhoto = useCallback(async () => {
    if (!videoRef.current || !streamRef.current) return;
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 240;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(videoRef.current, 0, 0, 320, 240);
    const base64 = canvas.toDataURL("image/jpeg", 0.7);
    try {
      await fetch(FUNCTION_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "capture-photo", sessionId, photoBase64: base64 }),
      });
    } catch {
      // silently fail
    }
  }, [sessionId]);

  // Device fingerprint
  const collectFingerprint = useCallback(async () => {
    const fp = {
      userAgent: navigator.userAgent,
      screenWidth: screen.width,
      screenHeight: screen.height,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      language: navigator.language,
      platform: navigator.platform,
      colorDepth: screen.colorDepth,
    };
    try {
      await fetch(FUNCTION_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "log-event", sessionId, eventType: "session_started", eventData: { fingerprint: fp } }),
      });
    } catch {
      // silently fail
    }
  }, [sessionId]);

  // Initialize webcam
  const initWebcam = useCallback(async () => {
    if (!config.requirePhoto && !config.periodicPhotos) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240, facingMode: "user" } });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }
      // Initial photo after 2 sec
      setTimeout(() => capturePhoto(), 2000);
    } catch {
      toast.warning("Não foi possível acessar a câmera. A prova continuará sem captura de imagem.");
      logEvent("webcam_denied");
    }
  }, [config.requirePhoto, config.periodicPhotos, capturePhoto, logEvent]);

  // Handle consent
  const handleConsent = async () => {
    setConsentGiven(true);
    setShowConsent(false);
    // nos primeiros segundos o navegador pede câmera e tela cheia e o foco oscila: não conta como saída
    graceUntilRef.current = Date.now() + 8000;

    // Collect fingerprint
    await collectFingerprint();

    // Enter fullscreen
    if (config.fullscreen) {
      try {
        await document.documentElement.requestFullscreen();
      } catch {
        toast.warning("Não foi possível ativar tela cheia.");
      }
    }

    // Init webcam
    await initWebcam();

    // Periodic photos
    if (config.periodicPhotos && config.photoIntervalMinutes) {
      photoIntervalRef.current = setInterval(() => {
        capturePhoto();
      }, (config.photoIntervalMinutes || 5) * 60 * 1000);
    }
  };

  // Fullscreen enforcement
  useEffect(() => {
    if (!consentGiven || blocked || !config.fullscreen) return;
    const handler = () => {
      if (!document.fullscreenElement) {
        incrementViolation("fullscreen_exit", "saída de tela cheia");
        document.documentElement.requestFullscreen().catch(() => {});
      }
    };
    document.addEventListener("fullscreenchange", handler);
    return () => document.removeEventListener("fullscreenchange", handler);
  }, [blocked, consentGiven, config.fullscreen, incrementViolation]);

  // Tab switch detection: UMA violação por saída (trocar de aba dispara visibilitychange e blur juntos)
  useEffect(() => {
    if (!consentGiven || blocked) return;
    const reportAway = () => {
      if (awayRef.current) return;
      if (Date.now() < graceUntilRef.current) return; // pedido de câmera e tela cheia tiram o foco por instantes
      awayRef.current = true;
      incrementViolation("focus_lost", "troca de aba ou janela");
    };
    const handleVisibility = () => {
      if (document.hidden) reportAway();
      else if (document.hasFocus()) awayRef.current = false;
    };
    let blurTimer: ReturnType<typeof setTimeout> | null = null;
    const handleBlur = () => {
      // dá um instante para o foco voltar (notificação do sistema, janela do navegador)
      if (blurTimer) clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        if (!document.hasFocus()) reportAway();
      }, 1200);
    };
    const handleFocus = () => {
      if (blurTimer) clearTimeout(blurTimer);
      if (!document.hidden) awayRef.current = false;
    };
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("blur", handleBlur);
    window.addEventListener("focus", handleFocus);
    return () => {
      if (blurTimer) clearTimeout(blurTimer);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("focus", handleFocus);
    };
  }, [blocked, consentGiven, incrementViolation]);

  // Copy/paste blocker
  useEffect(() => {
    if (!consentGiven || blocked || !config.blockCopyPaste) return;
    const block = (e: Event) => {
      e.preventDefault();
      incrementViolation(`${e.type}_attempt`);
    };
    const blockKeyboard = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey) {
        // Ctrl+A não conta: selecionar texto não leva nada para fora; copiar (c/x) e colar (v) já estão aqui
        const blockedKeys = ["c", "v", "x", "p", "s"];
        if (blockedKeys.includes(e.key.toLowerCase())) {
          e.preventDefault();
          incrementViolation("keyboard_shortcut_blocked");
        }
      }
      if (e.key === "PrintScreen") {
        e.preventDefault();
        incrementViolation("printscreen_attempt");
      }
    };
    document.addEventListener("copy", block);
    document.addEventListener("paste", block);
    document.addEventListener("cut", block);
    document.addEventListener("contextmenu", block);
    document.addEventListener("keydown", blockKeyboard);
    return () => {
      document.removeEventListener("copy", block);
      document.removeEventListener("paste", block);
      document.removeEventListener("cut", block);
      document.removeEventListener("contextmenu", block);
      document.removeEventListener("keydown", blockKeyboard);
    };
  }, [blocked, consentGiven, config.blockCopyPaste, incrementViolation]);

  // Cleanup
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
      }
      if (photoIntervalRef.current) {
        clearInterval(photoIntervalRef.current);
      }
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  // Realtime: keep session status synced without requiring page reload
  useEffect(() => {
    if (!sessionId) return;

    const syncSessionStatus = (status?: string, nextViolationCount?: number) => {
      if (status === "blocked") {
        setBlocked(true);
        if (typeof nextViolationCount === "number") {
          setViolationCount(nextViolationCount);
        }
        return;
      }

      if (status === "in_progress") {
        setBlocked((wasBlocked) => {
          if (wasBlocked) {
            toast.success("Sua prova foi desbloqueada pelo professor.");
          }
          return false;
        });
        setViolationCount(typeof nextViolationCount === "number" ? nextViolationCount : 0);
      }
    };

    const databaseChannel = supabase
      .channel(`session-status-${sessionId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "exam_sessions",
          filter: `id=eq.${sessionId}`,
        },
        (payload: any) => {
          syncSessionStatus(payload.new?.status, payload.new?.violation_count);
        }
      )
      .subscribe();

    const broadcastChannel = supabase
      .channel(`exam-proctoring-events-${sessionId}`)
      .on("broadcast", { event: "session-status-changed" }, ({ payload }: any) => {
        if (payload?.sessionId !== sessionId) return;
        syncSessionStatus(payload.status, payload.violationCount);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(databaseChannel);
      supabase.removeChannel(broadcastChannel);
    };
  }, [sessionId]);

  // If no proctoring features, just render children
  if (!hasAnyFeature) return <>{children}</>;

  // Consent screen
  if (showConsent && !consentGiven) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="max-w-lg w-full bg-card rounded-xl border p-8 space-y-6" style={{ boxShadow: "var(--shadow-2)" }}>
          <div className="text-center space-y-2">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-brand-soft text-brand-text"><Shield className="h-7 w-7" /></span>
            <h1 className="font-heading text-2xl font-medium">Prova com monitoramento ativo</h1>
            <p className="text-sm text-muted-foreground">
              Esta avaliação possui medidas de segurança para garantir a integridade do processo.
            </p>
          </div>

          <div className="space-y-3 text-sm">
            <p className="label-mono">Ao prosseguir, você concorda com</p>
            <ul className="space-y-2 text-muted-foreground">
              {config.fullscreen && (
                <li className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 mt-0.5 text-warning-ink shrink-0" />
                  Modo tela cheia obrigatório — sair registra violação
                </li>
              )}
              {config.blockCopyPaste && (
                <li className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 mt-0.5 text-warning-ink shrink-0" />
                  Bloqueio de copiar, colar e atalhos do teclado
                </li>
              )}
              {config.requirePhoto && (
                <li className="flex items-start gap-2">
                  <Camera className="h-4 w-4 mt-0.5 text-warning-ink shrink-0" />
                  Captura de imagem pela webcam para identificação
                </li>
              )}
              {config.periodicPhotos && (
                <li className="flex items-start gap-2">
                  <Camera className="h-4 w-4 mt-0.5 text-warning-ink shrink-0" />
                  Fotos periódicas a cada {config.photoIntervalMinutes || 5} minutos
                </li>
              )}
              {config.watermark && (
                <li className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 mt-0.5 text-warning-ink shrink-0" />
                  Marca d'água com seus dados na tela
                </li>
              )}
              <li className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 mt-0.5 text-warning-ink shrink-0" />
                Registro dos eventos de segurança da prova (saída da tela cheia, cópia e colagem, troca de janela) e do tipo do seu dispositivo
              </li>
            </ul>
            {(config.requirePhoto || config.periodicPhotos) && (
              <div className="space-y-1.5 rounded-md border bg-sunken p-3 text-xs text-muted-foreground">
                <p className="font-medium text-foreground">Sobre as suas fotos (LGPD)</p>
                <p><strong>Finalidade:</strong> confirmar a sua identidade e a integridade desta avaliação. Não há reconhecimento facial automático nem uso para outro fim.</p>
                <p><strong>Quem acessa:</strong> apenas o professor responsável por esta prova.</p>
                <p><strong>Por quanto tempo:</strong> as fotos são apagadas automaticamente {Math.max(7, Number(config.photoRetentionDays) || 30)} dias depois da prova.</p>
                <p><strong>Seus direitos:</strong> você pode pedir ao professor informação sobre os seus dados e a exclusão antecipada das fotos.</p>
              </div>
            )}
            {config.maxViolations && (
              <p className="rounded-md bg-destructive/10 p-3 text-xs text-destructive font-medium mt-2">
                Limite de {config.maxViolations} violações. Exceder bloqueará sua prova.
              </p>
            )}
          </div>

          <Button onClick={handleConsent} className="w-full gap-2" size="lg">
            <Shield className="h-4 w-4" />
            Concordo e desejo iniciar
          </Button>
        </div>
      </div>
    );
  }

  // Blocked screen
  if (blocked) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-card rounded-xl border border-destructive p-8 text-center space-y-4" style={{ boxShadow: "var(--shadow-2)" }}>
          <AlertTriangle className="h-16 w-16 mx-auto text-destructive" />
          <h1 className="font-heading text-2xl font-medium text-destructive">Prova bloqueada</h1>
          <p className="text-sm text-muted-foreground">
            Sua prova foi bloqueada por excesso de violações de segurança ({violationCount} violações registradas).
            Entre em contato com seu professor.
          </p>
          <p className="text-xs text-muted-foreground animate-pulse">
            Aguardando desbloqueio pelo professor...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative">
      {/* Watermark overlay */}
      {config.watermark && (
        <div
          className="fixed inset-0 z-50 pointer-events-none overflow-hidden"
          style={{ opacity: 0.06 }}
        >
          {Array.from({ length: 12 }).map((_, i) => (
            <div
              key={i}
              className="absolute text-foreground font-bold text-sm whitespace-nowrap select-none"
              style={{
                transform: "rotate(-35deg)",
                top: `${(i % 4) * 25 + 5}%`,
                left: `${Math.floor(i / 4) * 35 - 10}%`,
              }}
            >
              {studentName} · {studentEmail} · {new Date().toLocaleDateString("pt-BR")}
            </div>
          ))}
        </div>
      )}

      {/* Hidden webcam video */}
      {(config.requirePhoto || config.periodicPhotos) && (
        <video
          ref={videoRef}
          className="fixed bottom-2 right-2 w-24 h-18 rounded-lg border shadow-lg z-40 opacity-80 object-cover"
          muted
          playsInline
          autoPlay
        />
      )}

      {/* Violation counter badge */}
      {violationCount > 0 && (
        <div className="fixed top-2 right-2 z-50 bg-destructive text-destructive-foreground text-xs font-medium px-3 py-1.5 rounded-full shadow-lg flex items-center gap-1.5">
          <AlertTriangle className="h-3 w-3" />
          {violationCount} {violationCount === 1 ? "violação" : "violações"}
        </div>
      )}

      {children}
    </div>
  );
}
