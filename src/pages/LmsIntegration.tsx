import { useState, useEffect } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsListLine, TabsTriggerLine } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Download, Upload, FileText, Loader2, CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { validateQuestion } from "@/lib/question-validation";
import { parseMoodleXml, parseQti, parseCsvQuestions, CSV_HELP, type ParsedImportQuestion } from "@/lib/lms-import";

/** Questão lida do arquivo, já conferida: pronta para importar ou ignorada com o motivo. */
interface PreviewItem extends ParsedImportQuestion {
  ready: boolean;
  reason?: string;
}

const TYPE_LABEL: Record<string, string> = { multiple_choice: "Múltipla escolha", true_false: "V ou F", open_ended: "Dissertativa" };

interface ExamOption { id: string; title: string; }
interface ClassOption { id: string; name: string; }

export default function LmsIntegration() {
  const [exams, setExams] = useState<ExamOption[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [selectedExam, setSelectedExam] = useState("");
  const [selectedClass, setSelectedClass] = useState("");
  const [exportFormat, setExportFormat] = useState("moodle-csv");
  const [exporting, setExporting] = useState(false);
  const [importText, setImportText] = useState("");
  const [importFormat, setImportFormat] = useState("moodle-xml");
  const [importing, setImporting] = useState(false);
  const [importPreview, setImportPreview] = useState<PreviewItem[]>([]);
  const [importReport, setImportReport] = useState<{ imported: number; failed: number; skipped: { name: string; reason: string }[] } | null>(null);

  useEffect(() => { loadOptions(); }, []);

  const loadOptions = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const [exRes, clRes] = await Promise.all([
      supabase.from("exams").select("id, title").eq("user_id", user.id).is("deleted_at", null).order("created_at", { ascending: false }),
      supabase.from("classes").select("id, name").eq("user_id", user.id).is("deleted_at", null),
    ]);
    setExams((exRes.data || []) as ExamOption[]);
    setClasses((clRes.data || []) as ClassOption[]);
  };

  const handleExport = async () => {
    if (!selectedExam) { toast.error("Selecione uma prova"); return; }
    setExporting(true);

    try {
      const { data: pub } = await supabase.from("exam_publications").select("id").eq("exam_id", selectedExam).limit(1).maybeSingle();
      if (!pub) { toast.error("Prova não publicada"); setExporting(false); return; }

      const { data: sessions } = await supabase.from("exam_sessions").select("student_email, student_name, total_score, max_score, status").eq("publication_id", pub.id);

      let content = "";
      let filename = "";
      const rows = sessions || [];

      if (exportFormat === "moodle-csv") {
        content = "Email,Nome,Nota,Nota Máxima,Status\n" + rows.map(r => `${r.student_email},${r.student_name},${r.total_score || 0},${r.max_score || 0},${r.status}`).join("\n");
        filename = "notas_moodle.csv";
      } else if (exportFormat === "canvas-csv") {
        content = "Student,ID,SIS User ID,SIS Login ID,Section,Assignment\n" + rows.map(r => `${r.student_name},${r.student_email},,${r.student_email},,${r.total_score || 0}`).join("\n");
        filename = "notas_canvas.csv";
      } else if (exportFormat === "google-csv") {
        content = "Email Address,Grade\n" + rows.map(r => `${r.student_email},${r.total_score || 0}`).join("\n");
        filename = "notas_classroom.csv";
      }

      const blob = new Blob([content], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
      toast.success("Exportação concluída!");
    } catch (e) { toast.error("Erro na exportação"); }
    setExporting(false);
  };

  const handleImportPreview = () => {
    if (!importText.trim()) { toast.error("Cole o conteúdo do arquivo"); return; }
    setImportReport(null);

    try {
      const parsed =
        importFormat === "moodle-xml" ? parseMoodleXml(importText)
        : importFormat === "qti" ? parseQti(importText)
        : parseCsvQuestions(importText);

      // Mesma validação do banco de questões: só entra o que está completo (enunciado, alternativas, gabarito)
      const items: PreviewItem[] = parsed.map((q) => {
        if (q.skipReason || !q.type) return { ...q, ready: false, reason: q.skipReason || "tipo não suportado" };
        const issues = validateQuestion(q.type, q.content).filter((i) => i.severity === "error");
        if (issues.length > 0) return { ...q, ready: false, reason: issues.map((i) => i.message).join(" ") };
        return { ...q, ready: true };
      });

      setImportPreview(items);
      const ready = items.filter((i) => i.ready).length;
      if (items.length === 0) toast.warning("Nenhuma questão encontrada no arquivo");
      else toast.success(`${items.length} questões lidas: ${ready} prontas, ${items.length - ready} serão ignoradas.`);
    } catch (e: any) {
      setImportPreview([]);
      toast.error(e?.message || "Erro ao processar arquivo");
    }
  };

  const handleImportConfirm = async () => {
    const ready = importPreview.filter((q) => q.ready);
    if (ready.length === 0) return;
    setImporting(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setImporting(false); return; }

    let imported = 0;
    let failed = 0;
    for (const q of ready) {
      const { error } = await supabase.from("question_bank").insert({
        user_id: user.id,
        type: q.type!,
        content_json: q.content,
        tags: ["importado-lms"],
      });
      // só conta como importada a questão que o banco aceitou
      if (error) failed++;
      else imported++;
    }
    setImportReport({
      imported,
      failed,
      skipped: importPreview.filter((q) => !q.ready).map((q) => ({ name: q.name, reason: q.reason || "não suportada" })),
    });
    if (imported > 0) toast.success(`${imported} questões importadas.`);
    if (failed > 0) toast.error(`${failed} questões não puderam ser gravadas.`);
    setImportPreview([]);
    setImportText("");
    setImporting(false);
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <PageHeader
        eyebrow="Gestão"
        title="Integração LMS"
        description="Exporte notas e importe questões de plataformas como Moodle, Canvas e Google Classroom."
      />

      <Tabs defaultValue="export">
        <TabsListLine>
          <TabsTriggerLine value="export"><Download className="h-4 w-4" /> Exportar</TabsTriggerLine>
          <TabsTriggerLine value="import"><Upload className="h-4 w-4" /> Importar</TabsTriggerLine>
        </TabsListLine>

        <TabsContent value="export" className="space-y-4 mt-6">
          <Card>
            <CardHeader><CardTitle className="font-heading text-lg font-medium">Exportar Notas</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="text-sm font-medium mb-1 block">Prova</label>
                  <Select value={selectedExam} onValueChange={setSelectedExam}>
                    <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                    <SelectContent>{exams.map(e => <SelectItem key={e.id} value={e.id}>{e.title}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="text-sm font-medium mb-1 block">Formato</label>
                  <Select value={exportFormat} onValueChange={setExportFormat}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="moodle-csv">Moodle (CSV)</SelectItem>
                      <SelectItem value="canvas-csv">Canvas (CSV)</SelectItem>
                      <SelectItem value="google-csv">Google Classroom (CSV)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-end">
                  <Button onClick={handleExport} disabled={exporting} className="w-full">
                    {exporting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Download className="h-4 w-4 mr-2" />}
                    Exportar
                  </Button>
                </div>
              </div>

              <div className="flex gap-2">
                <Badge variant="outline">Moodle</Badge>
                <Badge variant="outline">Canvas</Badge>
                <Badge variant="outline">Google Classroom</Badge>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="import" className="space-y-4 mt-6">
          <Card>
            <CardHeader><CardTitle className="font-heading text-lg font-medium">Importar Questões</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div>
                <label className="text-sm font-medium mb-1 block">Formato</label>
                <Select value={importFormat} onValueChange={setImportFormat}>
                  <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="moodle-xml">Moodle XML</SelectItem>
                    <SelectItem value="qti">QTI (IMS)</SelectItem>
                    <SelectItem value="csv">CSV Genérico</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {importFormat === "csv" && <p className="text-xs text-muted-foreground">{CSV_HELP}</p>}
              {importFormat === "moodle-xml" && (
                <p className="text-xs text-muted-foreground">
                  Lê múltipla escolha (uma resposta com 100%), verdadeiro ou falso e dissertativa. Na dissertativa, as "informações para o avaliador" viram a resposta esperada;
                  sem elas a questão é ignorada. Os demais tipos são ignorados e aparecem no relatório.
                </p>
              )}
              {importFormat === "qti" && <p className="text-xs text-muted-foreground">Lê questões de escolha única (QTI 1.2 e 2.x). Os demais tipos são ignorados e aparecem no relatório.</p>}
              <Textarea placeholder="Cole o conteúdo do arquivo aqui..." value={importText} onChange={e => setImportText(e.target.value)} rows={10} />
              <div className="flex gap-2">
                <Button variant="outline" onClick={handleImportPreview}>Preview</Button>
                {importPreview.some((q) => q.ready) && (
                  <Button onClick={handleImportConfirm} disabled={importing}>
                    {importing ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
                    Importar {importPreview.filter((q) => q.ready).length} questões
                  </Button>
                )}
              </div>

              {importPreview.length > 0 && (
                <div className="border rounded-lg p-4 space-y-2 max-h-60 overflow-auto">
                  {importPreview.map((q, i) => (
                    <div key={i} className="text-sm p-2 bg-muted/30 rounded flex items-start gap-2">
                      <span className="font-medium shrink-0">#{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate">{q.name}</p>
                        {q.ready ? (
                          <p className="text-xs text-success">{q.type ? TYPE_LABEL[q.type] : ""} · pronta para importar</p>
                        ) : (
                          <p className="text-xs text-destructive">Será ignorada: {q.reason}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {importReport && (
                <div className="border rounded-lg p-4 space-y-2 text-sm">
                  <p className="font-medium">Relatório da importação</p>
                  <p>{importReport.imported} questão(ões) importada(s).{importReport.failed > 0 && ` ${importReport.failed} falharam ao gravar.`}{importReport.skipped.length > 0 && ` ${importReport.skipped.length} ignorada(s):`}</p>
                  {importReport.skipped.length > 0 && (
                    <ul className="max-h-48 overflow-auto space-y-1 text-xs text-muted-foreground">
                      {importReport.skipped.map((s, i) => (<li key={i}><span className="font-medium text-foreground">{s.name}</span> — {s.reason}</li>))}
                    </ul>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
