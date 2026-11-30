// Todos os valores de exame de uma pessoa, prontos para a regra de "fora da faixa"
// (lib/tendencia.ts). O painel e a Visão 360 leem daqui.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Medida } from "@/lib/tendencia";

/** Um valor de exame, com o laudo de onde veio. */
export type MedidaDeExame = Medida & { exameId: string; tipo: string | null; laboratorio: string | null };

type Linha = {
  id: string;
  tipo: string | null;
  laboratorio: string | null;
  data: string | null;
  created_at: string;
  exame_resultado: {
    valor: number | null;
    unidade: string | null;
    ref_min: number | null;
    ref_max: number | null;
    analito: { nome_canonico: string; fundido_em: string | null } | null;
  }[];
};

export async function carregarMedidas(supabase: SupabaseClient, idosoId: string): Promise<{ medidas: MedidaDeExame[]; falhou: boolean }> {
  const { data, error } = await supabase
    .from("exame")
    .select("id, tipo, laboratorio, data, created_at, exame_resultado(valor, unidade, ref_min, ref_max, analito:analito_id(nome_canonico, fundido_em))")
    .eq("idoso_id", idosoId)
    .is("deleted_at", null)
    .order("data", { ascending: false })
    .limit(300);

  const medidas: MedidaDeExame[] = [];
  for (const exame of (data ?? []) as unknown as Linha[]) {
    if (!exame.data) continue;
    for (const r of exame.exame_resultado) {
      if (!r.analito || r.analito.fundido_em || r.valor === null) continue;
      medidas.push({
        exameId: exame.id,
        tipo: exame.tipo,
        laboratorio: exame.laboratorio,
        nome: r.analito.nome_canonico,
        data: exame.data,
        criadoEm: exame.created_at,
        valor: Number(r.valor),
        unidade: r.unidade,
        refMin: r.ref_min,
        refMax: r.ref_max,
      });
    }
  }
  return { medidas, falhou: !!error };
}
