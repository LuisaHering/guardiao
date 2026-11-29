// Qual consulta fica em destaque na tela Consultas da família. A ordem é a do painel: o que
// tem data vem antes do que falta marcar. Antes de tudo, a que já passou da data e ninguém
// disse se aconteceu.

import type { ConsultaMarcar } from "./consultas-marcar";
import type { ResumoConsulta } from "./ai/schemas";

/** Volta pedida pelo médico numa consulta anterior, já com data. */
export type Volta = { consultaId: string; quem: string; dia: string };

export type Proxima =
  | { tipo: "agendar"; consulta: ConsultaMarcar; situacao: "passou" | "marcada" | "falta_marcar" | "sem_dia" }
  | { tipo: "volta"; volta: Volta };

const PESO = { passou: 0, marcada: 1, falta_marcar: 2, sem_dia: 3 } as const;

const diaDe = (p: Proxima) => (p.tipo === "volta" ? p.volta.dia : (p.consulta.dia ?? ""));
const pesoDe = (p: Proxima) => (p.tipo === "volta" ? PESO.marcada : PESO[p.situacao]);
const desde = (p: Proxima) => (p.tipo === "volta" ? "" : p.consulta.falta_desde || p.consulta.created_at);

/** Tudo o que está esperando, o primeiro é o destaque. */
export function filaDeConsultas(agendar: ConsultaMarcar[], voltas: Volta[], hoje: string): Proxima[] {
  const daLista: Proxima[] = agendar
    .filter((c) => c.status === "falta_marcar" || c.status === "marcada")
    .map((consulta) => ({
      tipo: "agendar",
      consulta,
      situacao:
        consulta.status === "falta_marcar" ? "falta_marcar" : !consulta.dia ? "sem_dia" : consulta.dia < hoje ? "passou" : "marcada",
    }));
  const dasVoltas: Proxima[] = voltas.filter((v) => v.dia >= hoje).map((volta) => ({ tipo: "volta", volta }));
  return [...daLista, ...dasVoltas].sort(
    (a, b) => pesoDe(a) - pesoDe(b) || diaDe(a).localeCompare(diaDe(b)) || desde(a).localeCompare(desde(b)),
  );
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** "2 remédios, 1 mudou". null quando a consulta não falou de remédio. */
export function linhaDosRemedios(remedios: ResumoConsulta["remedios"]): string | null {
  if (!remedios.length) return null;
  const mudaram = remedios.filter((r) => r.mudanca === "iniciar" || r.mudanca === "suspender" || r.mudanca === "ajustar").length;
  const total = plural(remedios.length, "remédio", "remédios");
  return mudaram ? `${total}, ${plural(mudaram, "mudou", "mudaram")}` : `${total}, sem mudança`;
}

export const linhaDosExames = (exames: ResumoConsulta["exames"]): string | null =>
  exames.length ? plural(exames.length, "exame pedido", "exames pedidos") : null;
