import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Key, Eye, EyeOff, Trash2, Loader2, ExternalLink, CheckCircle2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";

interface ApiKeyEntry {
  id: string;
  provider: string;
  api_key: string;
  is_active: boolean;
}

// Provedores de IA do sistema: Claude (Anthropic) e Gemini (Google). Outros provedores não são usados.
const PROVIDER_INFO: Record<string, { label: string; link: string }> = {
  anthropic: { label: "Anthropic (Claude)", link: "https://console.anthropic.com/settings/keys" },
  google: { label: "Google AI (Gemini)", link: "https://aistudio.google.com/apikey" },
};
const PROVIDER_ORDER = ["anthropic", "google"];

function maskKey(key: string): string {
  if (!key || key.length < 8) return "••••••••";
  return key.substring(0, 4) + "•".repeat(Math.min(key.length - 8, 8)) + key.substring(key.length - 4);
}

export default function AdminApiKeys() {
  const [keys, setKeys] = useState<ApiKeyEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingProvider, setEditingProvider] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [savingProvider, setSavingProvider] = useState<string | null>(null);
  const [visibleKeys, setVisibleKeys] = useState<Set<string>>(new Set());
  const [primary, setPrimary] = useState<"anthropic" | "google">("google");
  const [stateReady, setStateReady] = useState(false);
  const [pausedUntil, setPausedUntil] = useState<string | null>(null);
  const [savingPrimary, setSavingPrimary] = useState(false);
  const { toast } = useToast();

  const loadKeys = async () => {
    setLoading(true);
    const { data, error } = await supabase.from("ai_api_keys").select("*").in("provider", PROVIDER_ORDER);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      const rows = ((data as any[]) || []).sort((a, b) => PROVIDER_ORDER.indexOf(a.provider) - PROVIDER_ORDER.indexOf(b.provider));
      setKeys(rows);
    }
    // Tabela ai_provider_state (criada pelo SQL do Claude primário). Sem ela, o seletor fica oculto.
    const { data: st, error: stErr } = await (supabase as any).from("ai_provider_state").select("key, value, until");
    if (!stErr && st) {
      setStateReady(true);
      setPrimary(st.find((r: any) => r.key === "primary")?.value === "anthropic" ? "anthropic" : "google");
      const cd = st.find((r: any) => r.key === "anthropic_cooldown");
      setPausedUntil(cd?.until && new Date(cd.until).getTime() > Date.now() ? cd.until : null);
    }
    setLoading(false);
  };

  const savePrimary = async (value: "anthropic" | "google") => {
    setSavingPrimary(true);
    const { error } = await (supabase as any)
      .from("ai_provider_state")
      .upsert({ key: "primary", value, updated_at: new Date().toISOString() });
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      setPrimary(value);
      toast({ title: "Salvo", description: `IA primária: ${PROVIDER_INFO[value].label}. Vale em até 30 segundos.` });
    }
    setSavingPrimary(false);
  };

  useEffect(() => { loadKeys(); }, []);

  const handleSave = async (entry: ApiKeyEntry) => {
    setSavingProvider(entry.provider);
    const newKey = editValue.trim();
    const { error } = await supabase
      .from("ai_api_keys")
      .update({ api_key: newKey, is_active: newKey.length > 0 } as any)
      .eq("id", entry.id);

    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Salvo", description: `Chave ${PROVIDER_INFO[entry.provider]?.label} atualizada.` });
      setEditingProvider(null);
      setEditValue("");
      loadKeys();
    }
    setSavingProvider(null);
  };

  const handleDelete = async (entry: ApiKeyEntry) => {
    setSavingProvider(entry.provider);
    const { error } = await supabase
      .from("ai_api_keys")
      .update({ api_key: "", is_active: false } as any)
      .eq("id", entry.id);

    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Removida", description: `Chave ${PROVIDER_INFO[entry.provider]?.label} removida.` });
      loadKeys();
    }
    setSavingProvider(null);
  };

  const toggleVisible = (provider: string) => {
    setVisibleKeys((prev) => {
      const next = new Set(prev);
      if (next.has(provider)) next.delete(provider);
      else next.add(provider);
      return next;
    });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Key className="h-5 w-5" />
          Chaves de IA (Claude e Gemini)
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          O provedor primário responde primeiro. Se ele ficar sem crédito, der erro ou devolver uma resposta inutilizável, o Gemini responde no lugar.
        </p>
        <p className="text-xs text-muted-foreground/70">
          Geração de imagem e leitura de áudio sempre usam o Gemini. Mantenha a chave do Gemini ativa mesmo com o Claude como primário.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {stateReady && (
          <div className="rounded-md border p-4 space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-semibold">IA primária</span>
              <Button
                size="sm"
                variant={primary === "anthropic" ? "default" : "outline"}
                disabled={savingPrimary}
                onClick={() => savePrimary("anthropic")}
              >
                Claude
              </Button>
              <Button
                size="sm"
                variant={primary === "google" ? "default" : "outline"}
                disabled={savingPrimary}
                onClick={() => savePrimary("google")}
              >
                Gemini
              </Button>
              {savingPrimary && <Loader2 className="h-4 w-4 animate-spin" />}
            </div>
            {primary === "anthropic" && pausedUntil && (
              <p className="text-xs text-destructive">
                Claude em pausa por erro de crédito ou chave até {new Date(pausedUntil).toLocaleTimeString("pt-BR")}. O Gemini está respondendo.
              </p>
            )}
          </div>
        )}
        {keys.length === 0 && (
          <p className="text-sm text-muted-foreground">Nenhum registro de chave encontrado no banco.</p>
        )}
        {keys.map((entry) => {
          const info = PROVIDER_INFO[entry.provider] || { label: entry.provider, link: "#" };
          const hasKey = entry.api_key && entry.api_key.length > 0;
          const isEditing = editingProvider === entry.provider;
          const isVisible = visibleKeys.has(entry.provider);
          const isSaving = savingProvider === entry.provider;

          return (
            <Card key={entry.id} className={`border ${hasKey ? "border-primary/30" : "border-border"}`}>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Key className="h-4 w-4 text-muted-foreground" />
                    <span className="font-semibold">{info.label}</span>
                    {hasKey ? (
                      <Badge variant="default" className="bg-primary hover:bg-primary text-primary-foreground gap-1 text-xs">
                        <CheckCircle2 className="h-3 w-3" />
                        Configurada
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-muted-foreground gap-1 text-xs">
                        <XCircle className="h-3 w-3" />
                        Não configurada
                      </Badge>
                    )}
                  </div>
                  <a
                    href={info.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm text-primary hover:underline flex items-center gap-1"
                  >
                    Adquira sua chave de API <ExternalLink className="h-3 w-3" />
                  </a>
                </div>

                {isEditing ? (
                  <div className="flex gap-2">
                    <Input
                      type="text"
                      placeholder="Cole aqui sua API Key"
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      className="flex-1"
                      autoFocus
                    />
                    <Button
                      size="sm"
                      onClick={() => handleSave(entry)}
                      disabled={isSaving}
                    >
                      {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Salvar"}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => { setEditingProvider(null); setEditValue(""); }}
                    >
                      Cancelar
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <Input
                      type="text"
                      readOnly
                      value={hasKey ? (isVisible ? entry.api_key : maskKey(entry.api_key)) : ""}
                      placeholder="Cole aqui sua API Key"
                      className="flex-1 cursor-default"
                    />
                    {hasKey && (
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => toggleVisible(entry.provider)}
                        title={isVisible ? "Ocultar" : "Mostrar"}
                      >
                        {isVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditingProvider(entry.provider);
                        setEditValue(entry.api_key || "");
                      }}
                    >
                      Editar
                    </Button>
                    {hasKey && (
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        onClick={() => handleDelete(entry)}
                        disabled={isSaving}
                        title="Remover chave"
                      >
                        {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                      </Button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </CardContent>
    </Card>
  );
}
