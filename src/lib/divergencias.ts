// "Para conferir" da Visão 360: relatos de pessoas diferentes que não coincidem. A IA só
// aponta o código do registro; quem registrou e quando vêm do banco. O sistema não decide
// quem tem razão: alguém da família confere, ou o registro errado é removido.

export type Relato = {
  quem: string;
  papel: string;
  relato: string;
  data: string | null;
  /** "tipo:id" do registro citado; as visões antigas não têm */
  registro?: string;
  autor?: string;
};

export type Divergencia = { tema: string; relatos: Relato[]; observacao: string };

/** Um registro que a IA pode citar, com o que o banco sabe dele. */
export type Citavel = { registro: string; autor: string; quem: string; papel: string; data: string | null };

export const TIPOS_DE_REGISTRO = ["sintoma", "diario", "humor", "consulta"] as const;
export type TipoDeRegistro = (typeof TIPOS_DE_REGISTRO)[number];

export function lerRegistro(registro: string): { tipo: TipoDeRegistro; id: string } | null {
  const [tipo, id] = registro.split(":");
  return id && (TIPOS_DE_REGISTRO as readonly string[]).includes(tipo) ? { tipo: tipo as TipoDeRegistro, id } : null;
}

export const deDuasPessoas = (d: Divergencia) => new Set(d.relatos.map((r) => r.autor || r.quem)).size >= 2;

/**
 * O que a IA devolveu vira divergência só com o que se sustenta: códigos que existem, sem
 * repetir registro, e pelo menos duas pessoas diferentes.
 */
export function montarDivergencias(
  brutas: { tema: string; observacao: string; relatos: { registro: string; relato: string }[] }[],
  citaveis: Map<string, Citavel>,
): Divergencia[] {
  return brutas
    .map((d) => {
      const vistos = new Set<string>();
      const relatos = d.relatos.flatMap((r): Relato[] => {
        const c = citaveis.get(r.registro.replace(/[[\]\s]/g, "").toUpperCase());
        if (!c || vistos.has(c.registro)) return [];
        vistos.add(c.registro);
        return [{ ...c, relato: r.relato }];
      });
      return { tema: d.tema, observacao: d.observacao, relatos };
    })
    .filter((d) => d.relatos.length >= 2 && deDuasPessoas(d));
}

/** O que identifica a divergência: os registros envolvidos (ou o texto, nas visões antigas). */
export const registrosDa = (d: Divergencia): string[] =>
  d.relatos.map((r) => r.registro ?? `${r.quem}|${r.data ?? ""}|${r.relato}`).sort();

/** Já conferida: todos os registros dela já estavam numa conferência. Com um registro novo, volta. */
export function jaConferida<T extends { registros: string[] }>(d: Divergencia, conferencias: T[]): T | undefined {
  const meus = registrosDa(d);
  return conferencias.find((c) => meus.every((r) => c.registros.includes(r)));
}

/** Sai da lista: de uma pessoa só, já conferida, ou com um dos registros removido. */
export function paraConferir(
  divergencias: Divergencia[],
  conferencias: { registros: string[] }[],
  removidos: Set<string>,
): Divergencia[] {
  return divergencias.filter(
    (d) => deDuasPessoas(d) && !jaConferida(d, conferencias) && !d.relatos.some((r) => r.registro && removidos.has(r.registro)),
  );
}
