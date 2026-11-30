// A leitura automática da conversa da pessoa cuidada: monta as propostas e deixa
// esperando o aceite do administrador. Nada vira registro aqui.

import type { SupabaseClient } from "@supabase/supabase-js";
import { proporRegistros } from "@/lib/ai/extrair-conversa";

/** Quantas propostas ficaram esperando. O banco junta com as que já esperavam. */
export async function guardarPropostas(supabase: SupabaseClient, idosoId: string, conversaId: string): Promise<number> {
  const { data } = await supabase
    .from("mensagem")
    .select("created_at")
    .eq("conversa_id", conversaId)
    .eq("papel_emissor", "user")
    .order("created_at", { ascending: false })
    .limit(1);
  const ate = data?.[0]?.created_at as string | undefined;
  if (!ate) return 0;

  const { propostas } = await proporRegistros(supabase, idosoId, conversaId);
  const { data: esperando, error } = await supabase.rpc("guardar_propostas", {
    p_conversa: conversaId,
    p_propostas: propostas,
    p_ate: ate,
  });
  if (error) throw new Error(error.message);
  return (esperando as number | null) ?? 0;
}
