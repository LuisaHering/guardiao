// Resumo de um laudo escrito (ultrassom, raio-X): regras puras, sem banco, para a tela,
// a Visão 360 e os testes. O banco repete os limites (função guardar_laudo).

/** No máximo três achados, sem linhas vazias nem espaços sobrando. */
export const MAX_ACHADOS = 3;

export function limparAchados(lista: readonly (string | null | undefined)[] | null | undefined): string[] {
  return (lista ?? [])
    .map((a) => (a ?? "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, MAX_ACHADOS);
}

export type ResumoDeLaudo = {
  tipo: string | null;
  data: string | null;
  laboratorio: string | null;
  achados: string[];
  conclusao: string | null;
};

/** Sem conclusão e sem achados não há o que guardar. */
export const resumoVazio = (r: Pick<ResumoDeLaudo, "achados" | "conclusao">) =>
  !r.conclusao?.trim() && limparAchados(r.achados).length === 0;

/** O que falta para guardar, em palavras; null quando dá para guardar. */
export function faltaNoResumo(r: ResumoDeLaudo): string | null {
  if (!r.tipo?.trim()) return "Diga que exame é.";
  if (!r.data) return "Informe a data do exame.";
  if (resumoVazio(r)) return "Escreva a conclusão ou pelo menos um achado.";
  return null;
}

/**
 * Uma linha por laudo, para a Visão 360 (a conclusão vai entre aspas: é do laudo). Os rótulos
 * têm acento porque a IA às vezes os repete no resumo que a família lê.
 */
export function linhaDoLaudo(r: ResumoDeLaudo, dia: (iso: string) => string): string {
  const partes = [
    r.data ? dia(r.data) : "sem data",
    r.tipo || "laudo",
    r.conclusao ? `conclusão do laudo: "${r.conclusao}"` : "sem conclusão escrita",
  ];
  const achados = limparAchados(r.achados);
  if (achados.length) partes.push(`achados: ${achados.join("; ")}`);
  return partes.join(" | ");
}
