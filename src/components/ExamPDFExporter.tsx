import { useState, useCallback } from "react";
import { jsPDF } from "jspdf";
import { useSubscription } from "@/hooks/use-subscription";
import { PremiumGate } from "@/components/PremiumGate";
import html2canvas from "html2canvas";
import QRCode from "qrcode";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { FileDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { mcAlternatives } from "@/lib/question-validation";
import {
  answerKeyText,
  bubbleCount,
  escapeHtml,
  escapeHtmlBr,
  openAnswerLines,
  seededRandom,
  shuffleKeepingStems,
} from "@/lib/exam-pdf-utils";

export interface ExamQuestion {
  id: string;
  questionId: string;
  title: string;
  type: string;
  points: number;
  contentJson?: Record<string, any>;
}

export interface Section {
  id: string;
  name: string;
  questions: ExamQuestion[];
  collapsed: boolean;
}

interface ExamPDFExporterProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  examTitle: string;
  sections: Section[];
  institutionName: string;
  teacherName: string;
  examDate: string;
  instructions: string;
}

const VERSION_LETTERS = ["A", "B", "C", "D"];

/** A versão A mantém a ordem da prova; as demais embaralham com semente fixa, então gerar de novo repete a mesma ordem. */
function sectionsForVersion(sections: Section[], letter: string, examTitle: string): Section[] {
  if (letter === "A") return sections;
  const seed = `${examTitle}|${letter}|${sections.flatMap((s) => s.questions.map((q) => q.questionId)).join(",")}`;
  const rand = seededRandom(seed);
  return sections.map((section) => ({ ...section, questions: shuffleKeepingStems(section.questions, rand) }));
}

const TYPE_LABELS: Record<string, string> = {
  multiple_choice: "Múlt. Escolha",
  true_false: "V ou F",
  open_ended: "Dissertativa",
  matching: "Associação",
};

export default function ExamPDFExporter({
  open,
  onOpenChange,
  examTitle,
  sections,
  institutionName,
  teacherName,
  examDate,
  instructions,
}: ExamPDFExporterProps) {
  const { isPremium } = useSubscription();
  const [watermarkEnabled, setWatermarkEnabled] = useState(false);
  const [watermarkText, setWatermarkText] = useState("CONFIDENCIAL");
  const [includeAnswerKey, setIncludeAnswerKey] = useState(true);
  const [includeAnswerSheet, setIncludeAnswerSheet] = useState(false);
  const [versionCount, setVersionCount] = useState("1");
  const [isGenerating, setIsGenerating] = useState(false);

  const formattedDate = (() => {
    try {
      return new Date(examDate).toLocaleDateString("pt-BR");
    } catch {
      return examDate;
    }
  })();

  const addWatermark = useCallback((pdf: jsPDF, text: string) => {
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    pdf.saveGraphicsState();
    pdf.setGState(new (pdf as any).GState({ opacity: 0.08 }));
    pdf.setFontSize(60);
    pdf.setTextColor(100, 100, 100);
    const textWidth = pdf.getTextWidth(text);
    const cx = pageWidth / 2;
    const cy = pageHeight / 2;
    pdf.text(text, cx - textWidth / 2 * Math.cos(Math.PI / 4), cy, { angle: 45 });
    pdf.restoreGraphicsState();
    pdf.setTextColor(0, 0, 0);
  }, []);

  /** Página nova (ou a primeira, já existente) com a marca d'água, se ligada. */
  const startPage = useCallback(
    (pdf: jsPDF, isFirst: boolean) => {
      if (!isFirst) pdf.addPage();
      if (watermarkEnabled && watermarkText) addWatermark(pdf, watermarkText);
    },
    [watermarkEnabled, watermarkText, addWatermark]
  );

  // ---------- Gabarito (arquivo separado do da prova do aluno) ----------
  const addAnswerKeyPages = useCallback(
    (pdf: jsPDF, versionSections: Section[], versionLetter: string, isFirstPage: boolean, showVersion: boolean) => {
      const pageWidth = pdf.internal.pageSize.getWidth();
      const col = { num: 15, section: 28, type: 62, pts: 86, answer: 100 };
      const answerWidth = 96;
      const lineH = 3.8;
      let y = 20;

      const drawHeader = (first: boolean) => {
        startPage(pdf, first);
        y = 20;
        pdf.setFontSize(14);
        pdf.setFont("helvetica", "bold");
        pdf.text("GABARITO — CHAVE DE CORREÇÃO", pageWidth / 2, y, { align: "center" });
        y += 8;
        pdf.setFontSize(10);
        pdf.setFont("helvetica", "normal");
        pdf.text(`${examTitle}${showVersion ? ` — Versão ${versionLetter}` : ""}`, pageWidth / 2, y, { align: "center" });
        y += 6;
        pdf.text(`${institutionName} | Prof. ${teacherName} | ${formattedDate}`, pageWidth / 2, y, { align: "center" });
        y += 10;
        pdf.setDrawColor(180, 180, 180);
        pdf.setLineWidth(0.3);
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(8);
        pdf.setFillColor(240, 240, 240);
        pdf.rect(col.num - 2, y - 4, 185, 8, "F");
        pdf.text("Nº", col.num, y);
        pdf.text("Seção", col.section, y);
        pdf.text("Tipo", col.type, y);
        pdf.text("Pts", col.pts, y);
        pdf.text("Resposta correta", col.answer, y);
        y += 2;
        pdf.line(col.num - 2, y, 198, y);
        y += 5;
      };

      drawHeader(isFirstPage);
      let questionNum = 1;
      for (const section of versionSections) {
        for (const q of section.questions) {
          if (q.type === "case_stem") continue;
          pdf.setFont("helvetica", "bold");
          pdf.setFontSize(8);
          const answerLines: string[] = pdf.splitTextToSize(answerKeyText(q), answerWidth);
          const rowH = Math.max(8, answerLines.length * lineH + 4);

          if (y + rowH > 280) drawHeader(false);

          if (questionNum % 2 === 0) {
            pdf.setFillColor(248, 248, 248);
            pdf.rect(col.num - 2, y - 4, 185, rowH, "F");
          }
          pdf.setFont("helvetica", "bold");
          pdf.text(String(questionNum).padStart(2, "0"), col.num, y);
          pdf.setFont("helvetica", "normal");
          pdf.text(String(section.name).substring(0, 18), col.section, y);
          pdf.text(TYPE_LABELS[q.type] || q.type, col.type, y);
          pdf.text(`${q.points}`, col.pts, y);
          pdf.setFont("helvetica", "bold");
          pdf.text(answerLines, col.answer, y);
          pdf.setFont("helvetica", "normal");
          y += rowH;
          questionNum++;
        }
      }

      y += 3;
      if (y > 275) drawHeader(false);
      pdf.setLineWidth(0.5);
      pdf.line(col.num - 2, y, 198, y);
      y += 7;
      const answerable = versionSections.flatMap((s) => s.questions).filter((q) => q.type !== "case_stem");
      const totalPts = answerable.reduce((s, q) => s + q.points, 0);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(9);
      pdf.text(`Total: ${answerable.length} questões — ${Math.round(totalPts * 100) / 100} pontos`, col.num, y);
    },
    [examTitle, institutionName, teacherName, formattedDate, startPage]
  );

  // ---------- Cartão-resposta ----------
  const addAnswerSheetPages = useCallback(
    (pdf: jsPDF, versionSections: Section[], versionLetter: string, isFirstPage: boolean, showVersion: boolean) => {
      const pageWidth = pdf.internal.pageSize.getWidth();
      const letters = ["A", "B", "C", "D", "E"];
      const colStart = 20;
      const bubbleR = 3;
      const colSpacing = 12;
      const rowSpacing = 9;
      const optStart = colStart + 15;
      const col2Offset = 105;
      const perColumn = 25;
      const perPage = perColumn * 2;

      const all: { num: number; q: ExamQuestion }[] = [];
      let n = 1;
      for (const section of versionSections) {
        for (const q of section.questions) {
          if (q.type === "case_stem") continue;
          all.push({ num: n++, q });
        }
      }
      const pageCount = Math.max(1, Math.ceil(all.length / perPage));

      for (let page = 0; page < pageCount; page++) {
        startPage(pdf, isFirstPage && page === 0);
        let y = 20;
        pdf.setFontSize(14);
        pdf.setFont("helvetica", "bold");
        pdf.text("CARTÃO-RESPOSTA", pageWidth / 2, y, { align: "center" });
        y += 7;
        pdf.setFontSize(10);
        pdf.setFont("helvetica", "normal");
        pdf.text(`${examTitle}${showVersion ? ` — Versão ${versionLetter}` : ""}${pageCount > 1 ? ` — folha ${page + 1} de ${pageCount}` : ""}`, pageWidth / 2, y, { align: "center" });
        y += 6;
        pdf.text(`${institutionName} | ${formattedDate}`, pageWidth / 2, y, { align: "center" });
        y += 10;
        pdf.text("Nome: ______________________________________________", 15, y);
        pdf.text("RA: ________________", 145, y);
        y += 10;
        pdf.setDrawColor(150, 150, 150);
        pdf.setLineWidth(0.3);
        pdf.line(15, y, 195, y);
        y += 8;

        const items = all.slice(page * perPage, (page + 1) * perPage);
        const hasCol2 = items.length > perColumn;
        pdf.setFontSize(8);
        pdf.setFont("helvetica", "bold");
        const drawColHeader = (offset: number) => {
          pdf.text("Nº", colStart + offset, y);
          letters.forEach((l, i) => pdf.text(l, optStart + offset + i * colSpacing, y));
        };
        drawColHeader(0);
        if (hasCol2) drawColHeader(col2Offset);
        y += 6;
        pdf.setFont("helvetica", "normal");

        const startY = y;
        items.forEach((item, idx) => {
          const inCol2 = idx >= perColumn;
          const row = inCol2 ? idx - perColumn : idx;
          const xOffset = inCol2 ? col2Offset : 0;
          const currentY = startY + row * rowSpacing;

          pdf.setFontSize(8);
          pdf.setFont("helvetica", "bold");
          pdf.text(String(item.num).padStart(2, "0"), colStart + xOffset, currentY + 1);
          pdf.setFont("helvetica", "normal");

          if (item.q.type === "multiple_choice") {
            const count = bubbleCount(item.q);
            for (let i = 0; i < count; i++) pdf.circle(optStart + xOffset + i * colSpacing, currentY - 0.5, bubbleR);
          } else if (item.q.type === "true_false") {
            pdf.setFontSize(7);
            pdf.text("V", optStart + xOffset - 1, currentY + 1);
            pdf.circle(optStart + xOffset + 5, currentY - 0.5, bubbleR);
            pdf.text("F", optStart + xOffset + colSpacing + 4, currentY + 1);
            pdf.circle(optStart + xOffset + colSpacing + 9, currentY - 0.5, bubbleR);
            pdf.setFontSize(8);
          } else {
            pdf.setFontSize(7);
            pdf.setTextColor(150, 150, 150);
            pdf.text("(responder na prova)", optStart + xOffset, currentY + 1);
            pdf.setTextColor(0, 0, 0);
            pdf.setFontSize(8);
          }
        });

        pdf.setFontSize(7);
        pdf.setTextColor(120, 120, 120);
        pdf.text("Preencha completamente o círculo correspondente à alternativa escolhida. Use caneta preta ou azul.", 15, 285);
        pdf.text("Não rasure nem amasse este cartão.", 15, 289);
        pdf.setTextColor(0, 0, 0);
      }
    },
    [examTitle, institutionName, formattedDate, startPage]
  );

  // ---------- Prova do aluno (blocos HTML rasterizados) ----------
  const renderBlock = useCallback(async (html: string, width = 794): Promise<HTMLCanvasElement> => {
    const el = document.createElement("div");
    el.style.width = `${width}px`;
    el.style.backgroundColor = "#ffffff";
    el.style.fontFamily = "'Georgia', 'Times New Roman', serif";
    el.style.fontSize = "12px";
    el.style.lineHeight = "1.55";
    el.style.color = "#1a1a1a";
    el.style.position = "fixed";
    el.style.left = "-9999px";
    el.style.top = "0";
    el.style.zIndex = "-1";
    el.style.padding = "0 60px";
    el.innerHTML = html;
    document.body.appendChild(el);
    try {
      return await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: "#ffffff", logging: false });
    } finally {
      document.body.removeChild(el);
    }
  }, []);

  const buildHeaderHTML = useCallback(async (versionLetter: string, examUniqueId: string) => {
    const numVersions = parseInt(versionCount);
    const versionTag = numVersions > 1 ? ` — Versão ${versionLetter}` : "";

    let qrImgTag = `<div style="width:70px;height:70px;border:1px dashed #ccc;text-align:center;line-height:70px;font-size:7px;color:#999;display:inline-block;">QR</div>`;
    try {
      const qrDataUrl = await QRCode.toDataURL(examUniqueId, { width: 70, margin: 1, errorCorrectionLevel: "M" });
      qrImgTag = `<img src="${qrDataUrl}" style="width:70px;height:70px;" />`;
    } catch {
      // sem QR: segue com o quadro tracejado
    }

    return `
      <div style="padding-top:40px;padding-bottom:12px">
        <table style="width:100%;margin-bottom:6px;border-collapse:collapse"><tr>
          <td style="text-align:left;vertical-align:middle;padding:0">
            <span style="font-size:13px;font-weight:bold;color:#1a1a2e;letter-spacing:0.5px">🎓 ProvaFácil</span>
          </td>
          <td style="text-align:right;vertical-align:middle;padding:0">
            ${qrImgTag}
          </td>
        </tr></table>

        <div style="border-top:2px solid #1a1a2e;border-bottom:2px solid #1a1a2e;padding:10px 0;margin:8px 0;text-align:center">
          <p style="font-size:13px;font-weight:bold;text-transform:uppercase;letter-spacing:3px;margin:0 0 2px 0">${escapeHtml(institutionName)}</p>
          <p style="font-size:15px;font-weight:bold;margin:4px 0 0 0">${escapeHtml(examTitle)}${escapeHtml(versionTag)}</p>
        </div>

        <table style="width:100%;font-size:10px;color:#444;margin:6px 0;border-collapse:collapse"><tr>
          <td style="text-align:left;padding:0">Professor(a): <strong>${escapeHtml(teacherName)}</strong></td>
          <td style="text-align:right;padding:0">Data: <strong>${escapeHtml(formattedDate)}</strong></td>
        </tr></table>

        <div style="margin:10px 0;padding:8px 0;border-top:1px solid #ddd;border-bottom:1px solid #ddd">
          <table style="width:100%;font-size:10px;border-collapse:collapse"><tr>
            <td style="padding:0;width:70%">Nome: _________________________________________________</td>
            <td style="padding:0;width:30%;text-align:right">RA: ___________________</td>
          </tr></table>
        </div>

        ${instructions ? `
        <div style="margin:8px 0;padding:8px 10px;background:#f8f8f8;border-left:3px solid #1a1a2e;font-size:10px;color:#444">
          <p style="margin:0 0 4px 0;font-weight:bold;text-transform:uppercase;font-size:9px;letter-spacing:1px;color:#1a1a2e">Instruções</p>
          <p style="margin:0;line-height:1.5">${escapeHtmlBr(instructions)}</p>
        </div>` : ""}

        <p style="font-size:7px;color:#bbb;margin:4px 0 0 0;text-align:right">ID: ${escapeHtml(examUniqueId)}</p>
      </div>
    `;
  }, [versionCount, institutionName, examTitle, teacherName, formattedDate, instructions]);

  const buildSectionTitleHTML = useCallback((sectionName: string, totalPts: number) => {
    return `
      <div style="padding:12px 0 6px 0;border-bottom:1.5px solid #1a1a2e;margin-bottom:4px">
        <table style="width:100%;border-collapse:collapse"><tr>
          <td style="padding:0;text-align:left">
            <span style="font-size:11px;font-weight:bold;text-transform:uppercase;letter-spacing:2px;color:#1a1a2e">${escapeHtml(sectionName)}</span>
          </td>
          <td style="padding:0;text-align:right">
            <span style="font-size:9px;color:#888">${escapeHtml(totalPts)} pts</span>
          </td>
        </tr></table>
      </div>
    `;
  }, []);

  const buildQuestionHTML = useCallback((q: ExamQuestion, questionNum: number | null) => {
    if (q.type === "case_stem") {
      return `
        <div style="padding:10px 12px;margin:6px 0 8px 0;background:#f5f1e8;border-left:4px solid #1a1a2e;border-radius:2px">
          <p style="margin:0 0 4px 0;font-size:8px;font-weight:bold;text-transform:uppercase;letter-spacing:1.5px;color:#1a1a2e">Enunciado base</p>
          <p style="margin:0;font-size:11px;line-height:1.55">${escapeHtmlBr(q.title)}</p>
        </div>
      `;
    }
    let html = `
      <div style="padding:8px 0 10px 0;border-bottom:1px dotted #e0e0e0;margin-bottom:2px">
        <p style="margin:0 0 4px 0">
          <span style="font-weight:bold;font-size:11px;color:#1a1a2e;margin-right:6px">${String(questionNum).padStart(2, "0")}.</span>
          <span style="font-size:11px">${escapeHtmlBr(q.title)}</span>
          <span style="font-size:8px;color:#999;margin-left:6px">[${escapeHtml(q.points)} pts]</span>
        </p>`;

    if (q.type === "multiple_choice") {
      const alts = mcAlternatives(q.contentJson);
      if (alts.length > 0) {
        html += `<div style="margin:4px 0 0 22px;font-size:10px;color:#333">`;
        alts.forEach((a) => {
          html += `<p style="margin:2px 0"><span style="font-weight:bold;margin-right:4px">${escapeHtml(a.letter.toUpperCase())})</span> ${escapeHtml(a.text)}</p>`;
        });
        html += `</div>`;
      } else {
        html += `<div style="margin:4px 0 0 22px;font-size:10px;color:#666">
          <p style="margin:2px 0">A) ________________________</p>
          <p style="margin:2px 0">B) ________________________</p>
          <p style="margin:2px 0">C) ________________________</p>
          <p style="margin:2px 0">D) ________________________</p>
        </div>`;
      }
    } else if (q.type === "true_false") {
      html += `<p style="margin:4px 0 0 22px;font-size:10px;color:#444">(  ) Verdadeiro &nbsp;&nbsp;&nbsp;&nbsp; (  ) Falso</p>`;
    } else if (q.type === "open_ended") {
      const lines = openAnswerLines(q.points);
      html += `<div style="margin:6px 0 0 22px">${Array.from({ length: lines }, () => `<div style="height:22px;border-bottom:1px solid #ccc"></div>`).join("")}</div>`;
    } else if (q.type === "matching") {
      const colA = q.contentJson?.column_a as string[] | undefined;
      const colB = q.contentJson?.column_b as string[] | undefined;
      if (colA && colB && colA.length > 0) {
        html += `<table style="margin:4px 0 0 22px;font-size:10px;color:#333;width:calc(100% - 22px);border-collapse:collapse"><tr>
          <td style="vertical-align:top;width:48%;padding:0">
            <p style="font-weight:bold;margin:0 0 4px 0;font-size:9px;text-transform:uppercase;letter-spacing:1px">Coluna A</p>`;
        colA.forEach((item, i) => { html += `<p style="margin:2px 0">${i + 1}. ${escapeHtml(item)}</p>`; });
        html += `</td><td style="vertical-align:top;width:48%;padding:0 0 0 16px">
            <p style="font-weight:bold;margin:0 0 4px 0;font-size:9px;text-transform:uppercase;letter-spacing:1px">Coluna B</p>`;
        colB.forEach((item, i) => { html += `<p style="margin:2px 0">${String.fromCharCode(65 + i)}) ${escapeHtml(item)}</p>`; });
        html += `</td></tr></table>
          <p style="margin:6px 0 0 22px;font-size:10px;color:#444">Respostas: ${colA.map((_, i) => `${i + 1} → ____`).join(" &nbsp; ")}</p>`;
      } else {
        const pairs = q.contentJson?.pairs as { left: string }[] | undefined;
        if (pairs && pairs.length > 0) {
          html += `<div style="margin:4px 0 0 22px;font-size:10px;color:#333">`;
          pairs.forEach((p) => { html += `<p style="margin:2px 0">(  ) ${escapeHtml(p.left)} — ________________________</p>`; });
          html += `</div>`;
        }
      }
    }

    html += `</div>`;
    return html;
  }, []);

  const buildFooterHTML = useCallback((pageNum: number, totalPages: number) => {
    return `
      <div style="padding:6px 0;text-align:center;border-top:1px solid #ddd;margin-top:4px">
        <table style="width:100%;border-collapse:collapse"><tr>
          <td style="text-align:left;padding:0;font-size:8px;color:#aaa">Gerado por <strong>ProvaFácil</strong></td>
          <td style="text-align:right;padding:0;font-size:8px;color:#aaa">Página ${pageNum} de ${totalPages}</td>
        </tr></table>
      </div>
    `;
  }, []);

  const generatePDF = useCallback(async () => {
    if (sections.length === 0 || sections.every((s) => s.questions.length === 0)) {
      toast.error("Adicione questões à prova antes de exportar.");
      return;
    }

    setIsGenerating(true);
    try {
      const numVersions = parseInt(versionCount);
      const multi = numVersions > 1;
      const studentPdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const keyPdf = includeAnswerKey ? new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" }) : null;
      let firstStudentPage = true;
      let firstKeyPage = true;

      const A4_WIDTH_MM = 210;
      const A4_HEIGHT_MM = 297;
      const PAGE_MARGIN_BOTTOM_MM = 15;
      const CONTENT_WIDTH_PX = 794;
      const pxToMM = (canvas: HTMLCanvasElement) => (canvas.height * A4_WIDTH_MM) / canvas.width;
      const batchId = Date.now().toString(36).toUpperCase();

      for (let v = 0; v < numVersions; v++) {
        const versionLetter = VERSION_LETTERS[v];
        const versionSections = sectionsForVersion(sections, versionLetter, examTitle);
        const examUniqueId = `PF-${batchId}-${versionLetter}`;

        type Block = { canvas: HTMLCanvasElement; heightMM: number };
        const blocks: Block[] = [];

        const headerCanvas = await renderBlock(await buildHeaderHTML(versionLetter, examUniqueId), CONTENT_WIDTH_PX);
        blocks.push({ canvas: headerCanvas, heightMM: pxToMM(headerCanvas) });

        let questionNum = 1;
        for (const section of versionSections) {
          const totalPts = section.questions.filter((q) => q.type !== "case_stem").reduce((s, q) => s + q.points, 0);
          const secCanvas = await renderBlock(buildSectionTitleHTML(section.name, Math.round(totalPts * 100) / 100), CONTENT_WIDTH_PX);
          blocks.push({ canvas: secCanvas, heightMM: pxToMM(secCanvas) });

          for (const q of section.questions) {
            const isStem = q.type === "case_stem";
            const qCanvas = await renderBlock(buildQuestionHTML(q, isStem ? null : questionNum), CONTENT_WIDTH_PX);
            blocks.push({ canvas: qCanvas, heightMM: pxToMM(qCanvas) });
            if (!isStem) questionNum++;
          }
        }

        // Paginação sem cortar blocos
        const FOOTER_HEIGHT_MM = 12;
        const usableHeight = A4_HEIGHT_MM - PAGE_MARGIN_BOTTOM_MM - FOOTER_HEIGHT_MM;
        const pages: Block[][] = [[]];
        const pageYs: number[] = [0];
        for (const block of blocks) {
          const currentPage = pages.length - 1;
          const currentY = pageYs[currentPage];
          if (currentY + block.heightMM > usableHeight && pages[currentPage].length > 0) {
            pages.push([block]);
            pageYs.push(block.heightMM);
          } else {
            pages[currentPage].push(block);
            pageYs[currentPage] = currentY + block.heightMM;
          }
        }
        const totalPages = pages.length;

        const footerCanvases: HTMLCanvasElement[] = [];
        for (let p = 0; p < totalPages; p++) {
          footerCanvases.push(await renderBlock(buildFooterHTML(p + 1, totalPages), CONTENT_WIDTH_PX));
        }

        for (let p = 0; p < totalPages; p++) {
          if (!firstStudentPage) studentPdf.addPage();
          firstStudentPage = false;

          let yMM = 0;
          for (const block of pages[p]) {
            studentPdf.addImage(block.canvas.toDataURL("image/jpeg", 0.95), "JPEG", 0, yMM, A4_WIDTH_MM, block.heightMM);
            yMM += block.heightMM;
          }
          const footerH = pxToMM(footerCanvases[p]);
          studentPdf.addImage(footerCanvases[p].toDataURL("image/jpeg", 0.95), "JPEG", 0, A4_HEIGHT_MM - PAGE_MARGIN_BOTTOM_MM - footerH, A4_WIDTH_MM, footerH);
          if (watermarkEnabled && watermarkText) addWatermark(studentPdf, watermarkText);
        }

        if (includeAnswerSheet) {
          addAnswerSheetPages(studentPdf, versionSections, versionLetter, false, multi);
        }
        if (keyPdf) {
          addAnswerKeyPages(keyPdf, versionSections, versionLetter, firstKeyPage, multi);
          firstKeyPage = false;
        }
      }

      const safeName = examTitle.replace(/[^a-zA-Z0-9À-ÿ\s-]/g, "").replace(/\s+/g, "-").toLowerCase() || "prova";
      studentPdf.save(`${safeName}.pdf`);
      if (keyPdf) {
        // Segundo download um instante depois, para o navegador não bloquear
        await new Promise((r) => setTimeout(r, 400));
        keyPdf.save(`${safeName}-gabarito.pdf`);
      }
      toast.success(keyPdf ? "PDFs exportados: a prova do aluno e o gabarito, em arquivos separados." : "PDF exportado com sucesso!");
      onOpenChange(false);
    } catch (error) {
      console.error("Erro ao gerar PDF:", error);
      toast.error("Erro ao gerar o PDF. Tente novamente.");
    } finally {
      setIsGenerating(false);
    }
  }, [sections, versionCount, renderBlock, buildHeaderHTML, buildSectionTitleHTML, buildQuestionHTML, buildFooterHTML, watermarkEnabled, watermarkText, addWatermark, includeAnswerKey, includeAnswerSheet, addAnswerKeyPages, addAnswerSheetPages, examTitle, onOpenChange]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileDown className="h-5 w-5" />
            Exportar Prova em PDF
          </DialogTitle>
        </DialogHeader>

        {!isPremium ? (
          <div className="py-4">
            <PremiumGate feature="Exportação em PDF">
              <span />
            </PremiumGate>
          </div>
        ) : (
        <div className="space-y-5 py-2">
          {/* Marca d'água */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label htmlFor="watermark-toggle" className="text-sm font-medium">
                Marca d'água
              </Label>
              <Switch
                id="watermark-toggle"
                checked={watermarkEnabled}
                onCheckedChange={setWatermarkEnabled}
              />
            </div>
            {watermarkEnabled && (
              <Input
                placeholder="Ex: CONFIDENCIAL, RASCUNHO"
                value={watermarkText}
                onChange={(e) => setWatermarkText(e.target.value)}
              />
            )}
          </div>

          <Separator />

          {/* Gabarito */}
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <Checkbox
                id="answer-key"
                checked={includeAnswerKey}
                onCheckedChange={(checked) => setIncludeAnswerKey(checked === true)}
              />
              <div>
                <Label htmlFor="answer-key" className="text-sm font-medium">
                  Gabarito em arquivo separado
                </Label>
                <p className="text-xs text-muted-foreground">
                  Baixa um segundo PDF, só para o professor, com a resposta correta (e os critérios das dissertativas). Não vai junto com a prova do aluno.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <Checkbox
                id="answer-sheet"
                checked={includeAnswerSheet}
                onCheckedChange={(checked) => setIncludeAnswerSheet(checked === true)}
              />
              <div>
                <Label htmlFor="answer-sheet" className="text-sm font-medium">
                  Cartão-resposta (folha de respostas)
                </Label>
                <p className="text-xs text-muted-foreground">
                  Folhas com bolhas para o aluno marcar as respostas (até 50 questões por folha)
                </p>
              </div>
            </div>
          </div>

          <Separator />

          {/* Versões embaralhadas */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">Versões embaralhadas (anti-cola)</Label>
            <Select value={versionCount} onValueChange={setVersionCount}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1">1 versão (sem embaralhamento)</SelectItem>
                <SelectItem value="2">2 versões (A e B)</SelectItem>
                <SelectItem value="3">3 versões (A, B e C)</SelectItem>
                <SelectItem value="4">4 versões (A, B, C e D)</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              A versão A mantém a ordem da prova; as outras trocam a ordem das questões dentro de cada seção, sem separar o enunciado-base das questões que dependem dele. Gerar de novo repete a mesma ordem. O gabarito de cada versão sai no PDF do gabarito.
            </p>
          </div>
        </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isGenerating}>
            Cancelar
          </Button>
          {isPremium && (
            <Button onClick={generatePDF} disabled={isGenerating}>
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Gerando...
                </>
              ) : (
                <>
                  <FileDown className="h-4 w-4 mr-2" />
                  Gerar PDF
                </>
              )}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
