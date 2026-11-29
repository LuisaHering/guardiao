// O resumo do topo do painel. Quando a Visão 360 não trouxe o resumo curto (as geradas
// antes de ele existir), vale o começo do resumo completo.

/** Onde uma frase acaba: pontuação, espaço e maiúscula, sem cortar em "Dr." e parecidos. */
const FIM_DE_FRASE = /(?<=[.!?])(?<!\b(?:Dr|Dra|Sr|Sra|Srta|Prof|Profa)\.)\s+(?=\p{Lu})/u;

export function comecoDoTexto(texto: string, frases = 2): string {
  const partes = texto.trim().split(FIM_DE_FRASE);
  return partes.slice(0, frases).join(" ");
}

export function resumoDoPainel(visao: { destaque?: string; resumo?: string }): { texto: string | null; soOComeco: boolean } {
  if (visao.destaque?.trim()) return { texto: visao.destaque.trim(), soOComeco: false };
  const completo = visao.resumo?.trim();
  if (!completo) return { texto: null, soOComeco: false };
  const comeco = comecoDoTexto(completo);
  return { texto: comeco, soOComeco: comeco !== completo };
}
