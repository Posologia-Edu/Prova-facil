// Contrato entre a tela do gerador de questões e a função generate-questions (lote 3, D10).
// O servidor devolve questões PRONTAS para gravar (letras já distribuídas por código, associação já embaralhada);
// a tela confere de novo com validateQuestion e grava como rascunho.

export type Bloom = "remembering" | "understanding" | "applying" | "analyzing" | "evaluating" | "creating";

export const BLOOM_LABELS: Record<Bloom, string> = {
  remembering: "Lembrar",
  understanding: "Compreender",
  applying: "Aplicar",
  analyzing: "Analisar",
  evaluating: "Avaliar",
  creating: "Criar",
};

/** Pedido da fase 1 (gerar). */
export interface GenerateRequest {
  phase: "generate";
  topic: string;
  context?: string;
  difficulty: "easy" | "medium" | "hard";
  questionType: "multiple_choice" | "true_false" | "open_ended" | "matching";
  /** 1 a 8 */
  count: number;
  language: string;
  /** Nível cognitivo pedido (padrão: applying). */
  bloom?: Bloom;
  /** Número de alternativas da múltipla escolha: 3, 4 ou 5 (padrão 4). */
  optionsCount?: 3 | 4 | 5;
  /** Questão de múltipla escolha com vinheta (caso) antes da pergunta (padrão: true). */
  vignette?: boolean;
}

/** Pedido da fase 2 (auditar e consertar o que reprovar). */
export interface AuditRequest {
  phase: "audit";
  questions: DraftQuestion[];
  topic?: string;
  language: string;
  /** Mesmo valor usado na fase generate (múltipla escolha): liga o aviso de enunciado curto demais. */
  vignette?: boolean;
}

export interface AuditFlaw {
  /** Código curto da falha (ex.: "longest_correct", "absolute_term", "negative_stem", "not_homogeneous", "key_disagree"). */
  code: string;
  note: string;
}

export interface QuestionAudit {
  /** "agree": uma IA que não viu o gabarito resolveu a questão e chegou na mesma resposta; "disagree": chegou em outra; "na": não se aplica (dissertativa, associação). */
  key_check: "agree" | "disagree" | "na";
  flaws: AuditFlaw[];
  /** A questão foi reescrita pela auditoria. */
  repaired: boolean;
  /** Continua com problema depois do conserto: o professor precisa olhar com atenção. */
  needs_review: boolean;
}

export interface RubricCriterion {
  criterion: string;
  /** Peso em porcentagem; a soma dos critérios é 100. */
  weight: number;
  /** O que a resposta precisa mostrar para ganhar o peso cheio. */
  descriptor: string;
}

export interface DraftQuestion {
  question_text: string;
  type: GenerateRequest["questionType"];
  difficulty: string;
  bloom_level: Bloom;
  tags: string[];

  /** Múltipla escolha: letras a..e (3 a 5 alternativas). V/F: o servidor devolve options {a:"Verdadeiro", b:"Falso"}. */
  options?: Record<string, string>;
  /** Múltipla escolha: letra ("a".."e"). V/F: "true" | "false". */
  correct_answer?: string;
  /** Comentário para o professor (por que a correta é a correta). Pode ser mostrado ao aluno quando o professor libera o gabarito. */
  explanation?: string;
  /** SÓ para o professor: erro típico que cada distrator representa, por letra. Grava em generation_meta, nunca em content_json. */
  distractor_notes?: Record<string, string>;

  expected_answer?: string;
  /** Texto dos critérios (montado a partir da rubrica), é o que a correção por IA e o professor leem. */
  grading_criteria?: string;
  rubric?: RubricCriterion[];

  column_a?: string[];
  column_b?: string[];
  /** Índice (0-based) da coluna A -> índice da coluna B. */
  correct_matches?: Record<string, number>;

  /** Parecida com questão já existente no banco do professor (ou com outra do mesmo lote). */
  duplicate_of?: { id?: string; text: string } | null;
  audit?: QuestionAudit;
}

export interface GenerateResponse {
  questions: DraftQuestion[];
  metadata: { provider?: string; topic: string; count: number };
}
