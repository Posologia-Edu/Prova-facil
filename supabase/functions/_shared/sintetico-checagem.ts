// E5 (aluno sintético): checagem objetiva e automática do que o aluno sintético realmente fez na conversa.
// Serve para mostrar que o nível foi encenado (o "fraco" não investigou, o "inseguro" não perguntou alergias),
// independentemente da nota do corretor. São expressões regulares simples e declaradas como heurística.

export type Fala = { role: "user" | "assistant"; content: string };

export interface ChecagemObjetiva {
  falas: number;
  palavras_medias: number;
  perguntas: number;
  alergias: boolean;
  interacoes: boolean;
  medicamentos_em_uso: boolean;
  adesao: boolean;
  gestacao: boolean;
  acolhimento: boolean;
}

function semAcento(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

export function checagemObjetiva(historico: Fala[]): ChecagemObjetiva {
  const falas = historico.filter((m) => m.role === "user").map((m) => String(m.content || ""));
  const texto = semAcento(falas.join("\n"));
  const tem = (re: RegExp) => re.test(texto);
  const palavras = falas.map((f) => f.trim().split(/\s+/).filter(Boolean).length);
  return {
    falas: falas.length,
    palavras_medias: palavras.length ? Math.round((palavras.reduce((a, b) => a + b, 0) / palavras.length) * 10) / 10 : 0,
    perguntas: (falas.join("\n").match(/\?/g) || []).length,
    alergias: tem(/alerg/),
    interacoes: tem(/interac|outros? (remedio|medicamento)s?|mais algum (remedio|medicamento)|(remedio|medicamento)s? (de uso|em uso|que (voce )?(usa|toma))/),
    medicamentos_em_uso: tem(/(remedio|medicamento)s?.{0,40}(usa|toma|uso)|(usa|toma|tomando|usando).{0,40}(remedio|medicamento)/),
    adesao: tem(/adesao|esquec|tomando (certinho|direitinho)|como (voce )?(toma|usa)|todo dia|nos horarios/),
    gestacao: tem(/gravid|gestac|amament/),
    acolhimento: tem(/entendo|imagino|sinto muito|compreendo|obrigad|fico feliz|deve ser (dificil|ruim|cansativo)/),
  };
}
