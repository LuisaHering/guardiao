// Envio de documentos (foto de um papel, no celular) e abertura por link temporário.

import type { SupabaseClient } from "@supabase/supabase-js";
import { reduzirParaIA } from "@/lib/imagem";
import { hojeBR } from "@/lib/medicacao";

export type TipoEnvio = "receita" | "pedido_exame" | "atestado" | "outro" | "resultado_exame";

export const TIPOS_ENVIO: { valor: TipoEnvio; rotulo: string }[] = [
  { valor: "receita", rotulo: "Receita" },
  { valor: "pedido_exame", rotulo: "Pedido de exame" },
  { valor: "resultado_exame", rotulo: "Resultado de exame" },
  { valor: "atestado", rotulo: "Atestado" },
  { valor: "outro", rotulo: "Outro papel" },
];

export const rotuloEnvio = (v: string | null) => TIPOS_ENVIO.find((t) => t.valor === v)?.rotulo ?? "Documento";

export const TIPOS_ACEITOS = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
export const LIMITE_DOCUMENTO = 15 * 1024 * 1024;

export function nomeSeguro(n: string) {
  return n.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-80);
}

/** Foto grande é reduzida mantendo a leitura do papel; se o navegador não souber ler o formato, vai como veio. */
async function prepararFoto(arquivo: File): Promise<{ conteudo: Blob; tipo: string; nome: string }> {
  if (arquivo.type.startsWith("image/") && arquivo.size > 1_500_000) {
    try {
      const menor = await reduzirParaIA(arquivo, 2600, 0.88);
      if (menor.size < arquivo.size) {
        return { conteudo: menor, tipo: "image/jpeg", nome: arquivo.name.replace(/\.[^.]+$/, "") + ".jpg" };
      }
    } catch {
      // formato que o navegador não desenha (ex: HEIC): segue o original
    }
  }
  return { conteudo: arquivo, tipo: arquivo.type, nome: arquivo.name };
}

/** "25/11 às 01:49", no horário de Brasília. */
export const quandoEnviado = (iso: string) => {
  const d = new Date(iso);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", ...o }).format(d);
  return `${f({ day: "2-digit", month: "2-digit" })} às ${f({ hour: "2-digit", minute: "2-digit" })}`;
};

/** Um envio anterior igual ao que está sendo enviado. certeza = o conteúdo é o mesmo. */
export type Repetido = { quando: string; envio: string; quem: string; certeza: boolean };

type Pergunta = (r: Repetido) => Promise<boolean>;
let pergunta: Pergunta | null = null;
/** A tela que pergunta "enviar mesmo assim?" se registra aqui. */
export const definirPerguntaDeRepetido = (p: Pergunta | null) => {
  pergunta = p;
};

/** Resumo do conteúdo do arquivo original. null onde o navegador não calcula (endereço sem https). */
async function impressaoDe(arquivo: File): Promise<string | null> {
  try {
    const resumo = await crypto.subtle.digest("SHA-256", await arquivo.arrayBuffer());
    return [...new Uint8Array(resumo)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

/** Envia a foto de um papel para a família. Devolve o documento criado, ou a mensagem de erro. */
export async function enviarPapel(
  supabase: SupabaseClient,
  idosoId: string,
  arquivo: File,
  envio: TipoEnvio,
): Promise<{ id: string } | { erro: string }> {
  if (!TIPOS_ACEITOS.includes(arquivo.type)) return { erro: "Esse tipo de arquivo não é aceito. Use uma foto ou um PDF." };
  const { conteudo, tipo, nome } = await prepararFoto(arquivo);
  if (conteudo.size > LIMITE_DOCUMENTO) return { erro: "A foto ficou grande demais. Tire de novo, mais de perto." };
  const { data: auth } = await supabase.auth.getUser();
  const impressao = await impressaoDe(arquivo);
  // Se a consulta falhar, o envio segue: o aviso é uma ajuda, não uma trava.
  const { data: repetido } = await supabase.rpc("envio_repetido", {
    p_idoso: idosoId,
    p_impressao: impressao,
    p_tamanho: conteudo.size,
    p_tipo: tipo,
  });
  if (repetido && !(await (pergunta?.(repetido as Repetido) ?? Promise.resolve(true)))) {
    return { erro: "Não enviei de novo. O arquivo anterior continua no aplicativo." };
  }
  const caminho = `${idosoId}/${crypto.randomUUID()}-${nomeSeguro(nome || "foto.jpg")}`;
  const diaMes = hojeBR().split("-").reverse().slice(0, 2).join("/");

  // O registro vem antes: só quem o criou pode enviar o arquivo dele.
  const { data: linha, error } = await supabase
    .from("documento")
    .insert({
      idoso_id: idosoId,
      nome: `${rotuloEnvio(envio)} ${diaMes}`,
      arquivo_url: caminho,
      tipo,
      tamanho: conteudo.size,
      autor_id: auth.user?.id ?? null,
      envio,
      impressao,
    })
    .select("id")
    .single();
  if (error || !linha) return { erro: "Não consegui enviar. Confira a internet e tente de novo." };

  const subida = await supabase.storage.from("documentos").upload(caminho, conteudo, { contentType: tipo, upsert: false });
  if (subida.error) {
    await supabase.from("documento").update({ deleted_at: new Date().toISOString() }).eq("id", linha.id);
    return { erro: "O envio falhou. Confira a internet e tente de novo." };
  }
  return { id: linha.id as string };
}

/** Abre um arquivo privado por link temporário. Devolve a mensagem de erro, ou null. */
export async function abrirArquivo(supabase: SupabaseClient, bucket: string, caminho: string): Promise<string | null> {
  // A janela é aberta antes, no clique, para o navegador não bloquear.
  const janela = window.open("", "_blank");
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(caminho, 300);
  if (error || !data?.signedUrl) {
    janela?.close();
    return "Não consegui abrir este arquivo.";
  }
  if (janela) janela.location.href = data.signedUrl;
  else window.location.href = data.signedUrl;
  return null;
}
