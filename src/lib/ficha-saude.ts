// A ficha de saúde (alergias, doenças e remédios em uso), montada num lugar só: emergência de
// quem cuida, "Mostrar ao médico", folha de cuidado, Visão 360 e conversa com a IA. A página
// pública do QR é uma função do banco e repete a regra de "remédio em uso" lá
// (migração 20261129170000_qr_so_remedio_em_uso.sql): mudou aqui, mude lá.

import type { SupabaseClient } from "@supabase/supabase-js";
import { COLUNAS_REMEDIO, emUso, hojeBR, type Remedio } from "@/lib/medicacao";

export type Alergia = { substancia: string; reacao: string | null; gravidade: string | null };
export type Condicao = { nome: string; desde: string | null };

export type FichaDeSaude = {
  alergias: Alergia[];
  condicoes: Condicao[];
  /** só os que estão em uso no dia: ativos, já começados e não encerrados */
  remedios: Remedio[];
  /** alguma consulta falhou: lista vazia não pode ser lida como "não tem" */
  falhou: boolean;
};

export const textoDaAlergia = (a: Pick<Alergia, "substancia" | "reacao">) =>
  `${a.substancia}${a.reacao ? ` (${a.reacao})` : ""}`;

export async function carregarFicha(supabase: SupabaseClient, idosoId: string, dia = hojeBR()): Promise<FichaDeSaude> {
  const [alergias, condicoes, remedios] = await Promise.all([
    supabase.from("alergia").select("substancia, reacao, gravidade").eq("idoso_id", idosoId).is("deleted_at", null),
    supabase.from("condicao").select("nome, desde").eq("idoso_id", idosoId).eq("ativa", true).is("deleted_at", null),
    supabase.from("medicacao").select(COLUNAS_REMEDIO).eq("idoso_id", idosoId).eq("ativo", true).is("deleted_at", null).order("nome"),
  ]);
  return {
    alergias: (alergias.data ?? []) as Alergia[],
    condicoes: (condicoes.data ?? []) as Condicao[],
    remedios: ((remedios.data ?? []) as unknown as Remedio[]).filter((r) => emUso(r, dia)),
    falhou: !!(alergias.error || condicoes.error || remedios.error),
  };
}
