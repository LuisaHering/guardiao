// Diário e foto do dia. Uma entrada só com foto não é um relato: não conta como
// "contar como foi o dia" e não é enviada à IA.

import type { SupabaseClient } from "@supabase/supabase-js";
import { reduzirParaIA } from "@/lib/imagem";

/** Filtro para `.or()`: só entradas com algum texto sobre o dia. A legenda não conta. */
export const FILTRO_RELATO = "alimentacao.not.is.null,sono.not.is.null,ocorrencias.not.is.null";

/** Quem contou o dia e quando, ou null se ainda não contaram. */
export type DiaContado = { quando: string; quemId: string | null } | null;

/**
 * A regra de "dia contado", para quem cuida e para a família: um relato no diário, o registro
 * de como a pessoa estava, ou o check-in concluído. Foto sozinha não conta.
 */
export async function diaContadoEm(supabase: SupabaseClient, idosoId: string, dia: string): Promise<DiaContado> {
  const desde = `${dia}T00:00:00-03:00`;
  const [{ data: relato }, { data: humor }, { data: checkins }] = await Promise.all([
    supabase.from("entrada_diario").select("autor_id, data").eq("idoso_id", idosoId).is("deleted_at", null).or(FILTRO_RELATO).gte("data", desde).order("data").limit(1),
    supabase.from("humor").select("autor_id, data").eq("idoso_id", idosoId).is("deleted_at", null).gte("data", desde).order("data").limit(1),
    supabase.from("conversa").select("iniciada_por, updated_at").eq("idoso_id", idosoId).eq("tipo", "checkin_diario").eq("data_referencia", dia).eq("status", "concluida").limit(1),
  ]);
  const registro = relato?.[0] ?? humor?.[0];
  if (registro) return { quando: registro.data as string, quemId: registro.autor_id as string | null };
  const checkin = checkins?.[0];
  return checkin ? { quando: checkin.updated_at as string, quemId: checkin.iniciada_por as string | null } : null;
}

/** O que a pessoa cuidada não gosta que envolva foto: aparece antes de fotografar. */
export async function lembretesDeFoto(supabase: SupabaseClient, idosoId: string): Promise<string[]> {
  const { data } = await supabase
    .from("preferencia")
    .select("chave, valor")
    .eq("idoso_id", idosoId)
    .eq("categoria", "incomoda")
    .is("deleted_at", null)
    .or("chave.ilike.*foto*,valor.ilike.*foto*");
  return (data ?? []).map((p) => [p.chave, p.valor].filter(Boolean).join(": "));
}

export const LIMITE_LEGENDA = 200;

/** Como a pessoa estava. Os nomes precisam ser os mesmos aceitos no banco (registrar_dia). */
export const HUMORES = [
  { nome: "Feliz", emoji: "😊" },
  { nome: "Bem", emoji: "🙂" },
  { nome: "Triste", emoji: "😢" },
  { nome: "Com raiva", emoji: "😠" },
  { nome: "Com ansiedade", emoji: "😟" },
  { nome: "Sem energia", emoji: "😴" },
  { nome: "Doente", emoji: "🤒" },
  { nome: "Com dor", emoji: "😣" },
];

export const estaMal = (humores: string[]) => humores.includes("Doente") || humores.includes("Com dor");

/** "Triste, Com dor" com os emojis. Texto livre (vindo da conversa) fica como está. */
export const textoDoHumor = (guardado: string) =>
  guardado
    .split(", ")
    .filter(Boolean)
    .map((nome) => {
      const h = HUMORES.find((x) => x.nome === nome);
      return h ? `${h.emoji} ${nome}` : nome;
    })
    .join(", ");

/** O que nasceu junto com uma entrada do diário, como o banco devolve. */
export type LigadosAEntrada = {
  humor?: { humor: string; deleted_at: string | null }[] | null;
  sintoma?: { descricao: string; deleted_at: string | null }[] | null;
};

export const humorDaEntrada = (e: LigadosAEntrada) => {
  const texto = (e.humor ?? []).filter((h) => !h.deleted_at).map((h) => h.humor).join(", ");
  return texto ? textoDoHumor(texto) : null;
};

export const queixaDaEntrada = (e: LigadosAEntrada) =>
  (e.sintoma ?? []).filter((s) => !s.deleted_at).map((s) => s.descricao).join("; ") || null;

/**
 * Redesenha a foto em um JPEG menor. Além de economizar espaço, isso descarta os
 * metadados do arquivo da câmera, como o local onde a foto foi tirada.
 * Devolve null se o navegador não conseguir ler a imagem.
 */
export async function prepararFotoDoDia(arquivo: File): Promise<Blob | null> {
  if (!arquivo.type.startsWith("image/")) return null;
  try {
    const pronta = await reduzirParaIA(arquivo, 1600, 0.85);
    return pronta === arquivo ? null : pronta;
  } catch {
    return null;
  }
}

/** Sobe a foto para o armazenamento privado do diário. Devolve o caminho, ou null se falhar. */
export async function subirFotoDoDia(supabase: SupabaseClient, idosoId: string, foto: Blob): Promise<string | null> {
  const caminho = `${idosoId}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from("diario").upload(caminho, foto, { contentType: "image/jpeg", upsert: false });
  return error ? null : caminho;
}

/** Links temporários das fotos, na ordem pedida (o bucket é privado). */
export async function linksDasFotos(supabase: SupabaseClient, caminhos: string[]): Promise<Record<string, string>> {
  if (caminhos.length === 0) return {};
  const { data } = await supabase.storage.from("diario").createSignedUrls(caminhos, 3600);
  const mapa: Record<string, string> = {};
  for (const item of data ?? []) {
    if (item.path && item.signedUrl) mapa[item.path] = item.signedUrl;
  }
  return mapa;
}
