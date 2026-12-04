// Matriz de competências da cadeia: o que cada módulo cobra de cada competência.
// "proprio" = critério próprio; "parte" = parte de outro critério; null = não avaliado. Os pesos entre parênteses são os da rubrica.
export type CelulaMatriz = { tipo: "proprio" | "parte"; texto: string } | null;
export const MATRIZ_COMPETENCIAS: { competencia: string; celulas: [CelulaMatriz, CelulaMatriz, CelulaMatriz, CelulaMatriz] }[] = [
  { competencia: "Fidelidade às fontes (não inventar)", celulas: [
    { tipo: "proprio", texto: "Registro: corresponde ao que o paciente disse (2,0)" },
    { tipo: "proprio", texto: "Relato fiel ao registro (1,0)" },
    { tipo: "proprio", texto: "Discrepâncias sem inventar (2,0) e BPMH fiel (1,0)" },
    { tipo: "proprio", texto: "Documentos fiéis ao caso e à conciliação (1,5)" }] },
  { competencia: "Farmacoterapia: uso prescrito × uso real", celulas: [
    { tipo: "proprio", texto: "Uso real na entrevista (1,0), no registro (1,5), na ficha (1,0)" },
    { tipo: "proprio", texto: "Dados objetivos e prescrito × real (1,5)" },
    { tipo: "proprio", texto: "BPMH completa (1,5) e fiel (1,0)" },
    { tipo: "parte", texto: "Cobertura da conciliação no cartão (1,5)" }] },
  { competencia: "Sinais de alerta e segurança", celulas: [
    { tipo: "proprio", texto: "Alertas na cena (1,5), no registro (1,0)" },
    { tipo: "proprio", texto: "Sinais de alerta e conduta (1,0)" },
    { tipo: "proprio", texto: "Segurança além da lista (1,0) e dano (1,0)" },
    { tipo: "parte", texto: "Alertas de dano e sinais de alerta no cartão" }] },
  { competencia: "Identificar e priorizar problemas", celulas: [
    { tipo: "proprio", texto: "Priorização na cena (1,0), PRM no registro (1,5)" },
    { tipo: "proprio", texto: "Problemas (1,5), classificação (0,5), evidência (1,5), prioridade (0,5)" },
    { tipo: "proprio", texto: "Discrepâncias (2,0), classificação (1,0)" },
    { tipo: "parte", texto: "Problemas priorizados dentro do encaminhamento" }] },
  { competencia: "Plano e condutas", celulas: [
    { tipo: "proprio", texto: "Plano coerente (1,0) e no registro (1,0)" },
    { tipo: "proprio", texto: "Plano com meta, responsável e prazo (1,5)" },
    { tipo: "proprio", texto: "Condutas específicas (1,0)" },
    { tipo: "proprio", texto: "Plano de cuidado (0,5) e intervenção (1,0)" }] },
  { competencia: "Comunicação com outro profissional (SBAR)", celulas: [
    null, null,
    { tipo: "proprio", texto: "SBAR (0,5) e prescritor virtual" },
    { tipo: "proprio", texto: "Encaminhamento acionável (1,5)" }] },
  { competencia: "Comunicação com o paciente em linguagem simples", celulas: [
    { tipo: "proprio", texto: "Acolhimento, tradução, compreensão" },
    { tipo: "parte", texto: "Orientação e seguimento (0,5)" },
    { tipo: "parte", texto: "Lista final e orientação (0,5)" },
    { tipo: "proprio", texto: "Cartão (1,5), linguagem (1,0), aconselhamento e teach-back (2,0)" }] },
  { competencia: "Redação técnica e coerência", celulas: [
    { tipo: "parte", texto: "Raciocínio escrito (1,0)" },
    { tipo: "proprio", texto: "Redação clara e sem contradições (0,5)" },
    { tipo: "parte", texto: "Texto claro na revisão" },
    { tipo: "proprio", texto: "Requisitos formais (0,5) e coerência entre peças (0,5)" }] },
  { competencia: "Calibração da própria confiança", celulas: [
    null,
    { tipo: "proprio", texto: "Confiança por problema, avaliada na devolutiva" },
    null, null] },
];
