// O que a tela inicial e a tela da conversa da pessoa cuidada leem e guardam.

import type { SupabaseClient } from "@supabase/supabase-js";
import { hojeBR } from "@/lib/medicacao";
import type { Fala, Marca } from "@/lib/roteiro-idoso";

export type FalaDeHoje = { id: string; deQuem: "eu" | "guardiao"; texto: string; marca: Marca | null };

/** O que já foi dito hoje, sem abrir conversa nem chamar a IA. */
export async function conversaDeHoje(supabase: SupabaseClient, idosoId: string): Promise<{ falas: FalaDeHoje[]; falhou: boolean }> {
  const { data: auth } = await supabase.auth.getUser();
  const { data: conversas, error } = await supabase
    .from("conversa")
    .select("id")
    .eq("idoso_id", idosoId)
    .eq("iniciada_por", auth.user?.id ?? "")
    .eq("tipo", "checkin_diario")
    .eq("data_referencia", hojeBR());
  if (error) return { falas: [], falhou: true };
  if (!conversas?.length) return { falas: [], falhou: false };

  const { data, error: falha } = await supabase
    .from("mensagem")
    .select("id, papel_emissor, conteudo, meta")
    .in("conversa_id", conversas.map((c) => c.id as string))
    .order("created_at")
    .limit(200);
  return {
    falas: (data ?? []).map((m) => ({
      id: m.id as string,
      deQuem: m.papel_emissor === "user" ? ("eu" as const) : ("guardiao" as const),
      texto: (m.conteudo as string) ?? "",
      marca: (m.meta as Marca | null) ?? null,
    })),
    falhou: !!falha,
  };
}

/** A última fala do Guardião: é o que está na tela, esperando resposta. */
export const falaNaTela = (falas: FalaDeHoje[]): Fala | null => {
  const ultima = [...falas].reverse().find((f) => f.deQuem === "guardiao" && f.marca);
  return ultima ? { texto: ultima.texto, marca: ultima.marca as Marca } : null;
};

// A resposta dada na tela inicial segue para a conversa pela memória do navegador, nunca
// pelo endereço (que fica no histórico).
const CHAVE = "guardiao_resposta";

export function levarResposta(texto: string) {
  try {
    sessionStorage.setItem(CHAVE, texto);
  } catch {
    // sem memória no navegador: a pessoa responde na tela da conversa
  }
}

export function pegarResposta(): string {
  try {
    const t = sessionStorage.getItem(CHAVE) ?? "";
    sessionStorage.removeItem(CHAVE);
    return t;
  } catch {
    return "";
  }
}
