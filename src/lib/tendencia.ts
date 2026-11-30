// Funções puras da tela de tendências, usadas pelo gráfico e pela página.
// Mantidas juntas para que os dois sempre digam a mesma coisa sobre um valor.

export function fmt(n: number | null | undefined) {
  if (n === null || n === undefined) return "-";
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

export function dataCurta(iso: string) {
  // uma data sem horário já é o dia certo: lida como horário, voltaria um dia no Brasil
  if (iso.length <= 10) return iso.split("-").reverse().join("/");
  return new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** "70 a 99", "até 190", "a partir de 12" ou "" quando o laudo não trouxe faixa. */
export function textoFaixa(min: number | null, max: number | null) {
  if (min !== null && max !== null) return `${fmt(min)} a ${fmt(max)}`;
  if (max !== null) return `até ${fmt(max)}`;
  if (min !== null) return `a partir de ${fmt(min)}`;
  return "";
}

type ComFaixa = { valor: number; refMin: number | null; refMax: number | null };

/** Compara o valor com a faixa IMPRESSA no próprio laudo. Não interpreta o resultado. */
export function posicaoNaFaixa(p: ComFaixa): "abaixo" | "acima" | "dentro" | "sem-faixa" {
  if (p.refMin === null && p.refMax === null) return "sem-faixa";
  if (p.refMin !== null && p.valor < p.refMin) return "abaixo";
  if (p.refMax !== null && p.valor > p.refMax) return "acima";
  return "dentro";
}

export function rotuloPosicao(p: ComFaixa): string {
  switch (posicaoNaFaixa(p)) {
    case "abaixo":
      return `abaixo da faixa do laudo (${textoFaixa(p.refMin, p.refMax)})`;
    case "acima":
      return `acima da faixa do laudo (${textoFaixa(p.refMin, p.refMax)})`;
    case "dentro":
      return `dentro da faixa do laudo (${textoFaixa(p.refMin, p.refMax)})`;
    default:
      return "o laudo não trouxe faixa de referência";
  }
}

export type Medida = {
  nome: string;
  data: string;
  criadoEm?: string | null;
  valor: number;
  unidade: string | null;
  refMin: number | null;
  refMax: number | null;
};

/** Os resultados de cada item, do mais novo para o mais antigo. */
export function porItem<T extends Medida>(medidas: T[]): Map<string, T[]> {
  const itens = new Map<string, T[]>();
  for (const m of medidas) itens.set(m.nome, [...(itens.get(m.nome) ?? []), m]);
  for (const lista of itens.values()) {
    lista.sort(
      (a, b) => new Date(b.data).getTime() - new Date(a.data).getTime() || (b.criadoEm ?? "").localeCompare(a.criadoEm ?? ""),
    );
  }
  return itens;
}

/**
 * O que está fora da faixa continua valendo até um resultado mais recente do mesmo item
 * mostrar que voltou. Um exame novo que não mediu o item não apaga o anterior, e um
 * resultado sem faixa no laudo não diz que voltou. A mesma regra vale para os avisos, no
 * banco (sincronizar_avisos_fora_da_faixa).
 */
export function foraDaFaixaAgora<T extends Medida>(medidas: T[]): T[] {
  const fora: T[] = [];
  for (const lista of porItem(medidas).values()) {
    const vigente = lista.find((m) => posicaoNaFaixa(m) !== "sem-faixa");
    if (vigente && posicaoNaFaixa(vigente) !== "dentro") fora.push(vigente);
  }
  return fora.sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime() || a.nome.localeCompare(b.nome, "pt-BR"));
}
