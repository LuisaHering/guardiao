// A pauta médica ("O que perguntar"): como se grava, num lugar só. A família vê a lista
// completa em Pauta médica; quem cuida vê o que está em aberto em "O que perguntar".
// (O que vem de uma conversa entra por lib/ingestao, que guarda a fala de origem.)

import type { SupabaseClient } from "@supabase/supabase-js";

export const adicionarNaPauta = (supabase: SupabaseClient, idosoId: string, titulo: string, detalhe: string | null = null) =>
  supabase
    .from("item_pauta")
    .insert({ idoso_id: idosoId, titulo: titulo.trim(), detalhe: detalhe?.trim() || null })
    .select("id, titulo, detalhe, resolvido_em")
    .single();

/** Perguntado ou resolvido (com a consulta, quando se sabe qual), ou de volta para a lista. */
export async function marcarNaPauta(supabase: SupabaseClient, id: string, resolvido: boolean, consultaId: string | null = null) {
  const { data: auth } = await supabase.auth.getUser();
  return supabase
    .from("item_pauta")
    .update({
      resolvido_em: resolvido ? new Date().toISOString() : null,
      resolvido_por: resolvido ? (auth.user?.id ?? null) : null,
      consulta_id: resolvido ? consultaId : null,
    })
    .eq("id", id);
}

export const removerDaPauta = (supabase: SupabaseClient, id: string) =>
  supabase.from("item_pauta").update({ deleted_at: new Date().toISOString() }).eq("id", id);
