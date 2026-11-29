// Consultas para marcar: quando o que falta é marcar um médico. Quem pode o quê é regra do
// banco; aqui é só o que a tela precisa.

import type { SupabaseClient } from "@supabase/supabase-js";
import { textoFaltaMarcar, type Tom } from "@/lib/pedidos-exame";

export type ConsultaMarcar = {
  id: string;
  quem: string;
  status: "falta_marcar" | "marcada" | "feita" | "cancelada";
  dia: string | null;
  hora: string | null;
  local: string | null;
  falta_desde: string;
  criado_por: string | null;
  created_at: string;
};

export const COLUNAS_CONSULTA_MARCAR = "id, quem, status, dia, hora, local, falta_desde, criado_por, created_at";

/** Disparado quando uma consulta muda, para as telas abertas se atualizarem. */
export const EVENTO_CONSULTAS_MARCAR = "guardiao:consultas-marcar";

const diaMes = (iso: string) => iso.split("-").reverse().slice(0, 2).join("/");

export function situacaoDaConsulta(c: ConsultaMarcar): { texto: string; tom: Tom } {
  if (c.status === "falta_marcar") return textoFaltaMarcar(c);
  if (c.status === "marcada") {
    return c.dia
      ? { texto: `Marcada para ${diaMes(c.dia)}${c.hora ? ` às ${c.hora}` : ""}`, tom: "normal" }
      : { texto: "Já está marcada, sem o dia", tom: "alerta" };
  }
  return { texto: c.status === "feita" ? "Feita" : "Apagada", tom: c.status === "feita" ? "feito" : "normal" };
}

/** O que está parado e precisa de alguém. null = nada para resolver agora. */
export function pendenciaDaConsulta(c: ConsultaMarcar): { titulo: string; detalhe: string; tom: Tom } | null {
  if (c.status === "falta_marcar") {
    const f = textoFaltaMarcar(c);
    return { titulo: `Marcar médico: ${c.quem}`, detalhe: f.texto, tom: f.tom };
  }
  if (c.status === "marcada" && !c.dia) {
    return { titulo: `Dizer o dia: ${c.quem}`, detalhe: "Está marcada, falta o dia", tom: "alerta" };
  }
  return null;
}

const ORDEM = { falta_marcar: 0, marcada: 1, feita: 2, cancelada: 3 } as const;

export const ordenarConsultas = (l: ConsultaMarcar[]) =>
  [...l].sort(
    (a, b) =>
      ORDEM[a.status] - ORDEM[b.status] ||
      (a.dia ?? "9999").localeCompare(b.dia ?? "9999") ||
      a.created_at.localeCompare(b.created_at),
  );

async function chamar(supabase: SupabaseClient, funcao: string, args: Record<string, unknown>, mensagem: string) {
  const { error } = await supabase.rpc(funcao, args);
  if (error) return mensagem;
  window.dispatchEvent(new Event(EVENTO_CONSULTAS_MARCAR));
  return null;
}

export const anotarConsulta = (supabase: SupabaseClient, idosoId: string, quem: string) =>
  chamar(supabase, "anotar_consulta", { p_idoso: idosoId, p_quem: quem }, "Não consegui anotar. Confira a internet.");

export const marcarConsulta = (supabase: SupabaseClient, id: string, dia: string | null, hora = "", local = "") =>
  chamar(
    supabase,
    "marcar_consulta",
    { p_id: id, p_dia: dia, p_hora: hora || null, p_local: local || null },
    "Não consegui marcar. Confira a internet e tente de novo.",
  );

export const consultaFeita = (supabase: SupabaseClient, id: string) =>
  chamar(supabase, "consulta_feita", { p_id: id }, "Não consegui guardar. Tente de novo.");

export const apagarConsulta = (supabase: SupabaseClient, id: string) =>
  chamar(supabase, "apagar_consulta_agendar", { p_id: id }, "Não consegui apagar. Tente de novo.");
