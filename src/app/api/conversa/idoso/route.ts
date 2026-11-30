// Um passo da conversa diária com a própria pessoa cuidada. O aplicativo decide o assunto,
// conta o limite do dia e encerra (lib/roteiro-idoso); a IA só escreve a frase. Nada daqui
// vira registro: as propostas saem depois, na Conversa, e só entram com aceite.

import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { exigirMembro, respostaErro } from "@/lib/ai/acesso";
import { ErroIA } from "@/lib/ai/comum";
import { extrair } from "@/lib/ai/ia";
import { TurnoIdosoSchema } from "@/lib/ai/schemas";
import { hojeBR, MODELO_CHAT, montarContexto, REGRAS_CHAT } from "@/lib/ai/chat";
import { diaBR } from "@/lib/data-br";
import {
  falaDeUrgencia,
  montarFala,
  ordemDeConhecer,
  pedeParaParar,
  proximoPasso,
  sinalDeUrgencia,
  situacaoAoResponder,
  OPCOES,
  PERGUNTA,
  SOBRE,
  type Fala,
  type Marca,
  type Passo,
  type RespostaIA,
} from "@/lib/roteiro-idoso";

export const maxDuration = 60;

const MAX_TEXTO = 1000;

type Linha = { papel_emissor: "user" | "assistant"; conteudo: string | null; meta: Marca | null };

/** A conversa de hoje, aberta; cria se não houver. E tudo o que foi dito hoje, em ordem. */
async function conversaDeHoje(supabase: SupabaseClient, idosoId: string, usuarioId: string) {
  const hoje = hojeBR();
  const { data: doDia, error } = await supabase
    .from("conversa")
    .select("id, status")
    .eq("idoso_id", idosoId)
    .eq("iniciada_por", usuarioId)
    .eq("tipo", "checkin_diario")
    .eq("data_referencia", hoje)
    .order("created_at");
  if (error) throw new ErroIA("Não consegui abrir a conversa.", 500);

  let id = [...(doDia ?? [])].reverse().find((c) => c.status === "pendente")?.id as string | undefined;
  if (!id) {
    const { data, error: falha } = await supabase
      .from("conversa")
      .insert({ idoso_id: idosoId, iniciada_por: usuarioId, tipo: "checkin_diario", data_referencia: hoje, status: "pendente" })
      .select("id")
      .single();
    if (falha || !data) throw new ErroIA("Não consegui abrir a conversa.", 500);
    id = data.id as string;
  }

  const ids = [...new Set([...(doDia ?? []).map((c) => c.id as string), id])];
  const { data: msgs, error: falha } = await supabase
    .from("mensagem")
    .select("papel_emissor, conteudo, meta")
    .in("conversa_id", ids)
    .order("created_at")
    .limit(200);
  // sem ler o que já foi dito, não dá para contar o limite do dia
  if (falha) throw new ErroIA("Não consegui ler a conversa de hoje.", 500);
  return { id, linhas: (msgs ?? []) as Linha[] };
}

async function guardarDoGuardiao(supabase: SupabaseClient, conversaId: string, fala: Fala) {
  const { error } = await supabase
    .from("mensagem")
    .insert({ conversa_id: conversaId, papel_emissor: "assistant", conteudo: fala.texto, meta: fala.marca });
  if (error) throw new ErroIA("Não consegui guardar a resposta.", 500);
}

/** O que menos sabemos vem primeiro na etapa de conhecer. */
async function quantoSabemos(supabase: SupabaseClient, idosoId: string) {
  const [{ data: prefs }, { count: memorias }] = await Promise.all([
    supabase.from("preferencia").select("categoria").eq("idoso_id", idosoId).is("deleted_at", null).limit(200),
    supabase.from("memoria").select("id", { count: "exact", head: true }).eq("idoso_id", idosoId).is("deleted_at", null),
  ]);
  const de = (...categorias: string[]) => (prefs ?? []).filter((p) => categorias.includes(p.categoria as string)).length;
  return ordemDeConhecer({
    trato: de("comunicacao", "agrada", "incomoda"),
    gostos: de("alimentacao"),
    rotina: de("rotina"),
    historia: memorias ?? 0,
  });
}

function instrucaoDoPasso(passo: Passo) {
  if (passo.tipo === "perguntar") {
    return `Responda e faça a próxima pergunta. Assuntos que faltam, em ordem de prioridade:
${passo.candidatos.map((a) => `- ${a}: ${SOBRE[a]} (pergunta de exemplo: ${PERGUNTA[a]}${OPCOES[a].length ? ` | respostas de um toque: ${OPCOES[a].join(", ")}` : ""})`).join("\n")}
Em "assuntos_cobertos", liste os códigos que a última fala da pessoa JÁ respondeu. Em "assunto", o primeiro da lista que ela ainda não respondeu, e em "pergunta", a pergunta sobre ele.`;
  }
  if (passo.tipo === "esticar") {
    return `Os assuntos do dia já foram cobertos. Só se a pessoa estiver claramente engajada, contando coisas com vontade, marque "engajado" e faça UMA pergunta curta que continue o que ela está contando. Se não, marque "engajado" como falso e deixe "pergunta" nula. Deixe "assunto" nulo.`;
  }
  return `A conversa de hoje já foi encerrada e a pessoa falou de novo. Responda com carinho ao que ela disse, SEM nenhuma pergunta: "pergunta" e "assunto" nulos.`;
}

const REGRAS_DO_IDOSO = `Esta é a conversa diária com a PRÓPRIA pessoa cuidada. Fale diretamente com ela, na segunda pessoa, com respeito e paciência, em frases bem curtas e palavras simples.
Você não escolhe quando a conversa continua: siga a instrução do passo. Em "reacao", escreva uma frase curta e calorosa sobre o que ela acabou de dizer, sem perguntar nada e sem repetir tudo o que ela disse. Nunca pergunte mais de uma coisa.
Em "quer_parar", marque verdadeiro se ela der sinal de que quer parar ou está sem vontade de falar. Em "urgente", marque verdadeiro apenas se ela descrever algo que pode precisar de socorro agora, ou vontade de se machucar ou de morrer.`;

/** null quando a IA não responde: a conversa segue com as perguntas prontas. */
async function escrever(
  supabase: SupabaseClient,
  idosoId: string,
  conversaId: string,
  passo: Passo,
  linhas: Linha[],
): Promise<RespostaIA | null> {
  try {
    const contexto = await montarContexto(supabase, idosoId, conversaId);
    const genero =
      contexto.tratamento === "ele"
        ? "A pessoa é tratada no masculino."
        : contexto.tratamento === "ela"
          ? "A pessoa é tratada no feminino."
          : "O cadastro não diz o gênero: evite palavras que mudam com o gênero.";
    const pendentes = contexto.pendentes.length ? `\nRemédios que já passaram da hora, sem registro: ${contexto.pendentes.join(", ")}.` : "";
    return await extrair({
      system: `${REGRAS_CHAT}\n\n${REGRAS_DO_IDOSO}\n${genero}\n\n<contexto>\n${contexto.texto}${pendentes}\n</contexto>`,
      instrucao: instrucaoDoPasso(passo),
      entrada: {
        tipo: "texto",
        texto: linhas
          .slice(-20)
          .map((l) => `${l.papel_emissor === "user" ? "pessoa" : "Guardião"}: ${l.conteudo ?? ""}`)
          .join("\n"),
      },
      schema: TurnoIdosoSchema,
      maxTokens: 800,
      modelo: MODELO_CHAT,
    });
  } catch (e) {
    console.error("[conversa do idoso] a IA não respondeu:", e instanceof Error ? e.message : e);
    return null;
  }
}

export async function POST(req: NextRequest) {
  try {
    const corpo = await req.json().catch(() => null);
    const { supabase, user, idoso } = await exigirMembro(corpo?.idosoId);

    const { data: vinculo } = await supabase
      .from("vinculo")
      .select("papel")
      .eq("idoso_id", idoso.id)
      .eq("usuario_id", user.id)
      .is("deleted_at", null)
      .maybeSingle();
    if (vinculo?.papel !== "idoso") throw new ErroIA("Esta conversa é da própria pessoa cuidada.", 403);

    const acao = corpo?.acao === "continuar" || corpo?.acao === "parar" ? (corpo.acao as "continuar" | "parar") : "enviar";
    const digitado = typeof corpo?.texto === "string" ? corpo.texto.trim() : "";
    if (digitado.length > MAX_TEXTO) throw new ErroIA("A mensagem ficou grande demais. Conte em partes.", 413);
    const texto = acao === "parar" ? "Chega por hoje" : acao === "continuar" ? "Quero conversar" : digitado;

    const { id, linhas } = await conversaDeHoje(supabase, idoso.id, user.id);
    const doGuardiao = () => linhas.filter((l) => l.papel_emissor === "assistant" && l.meta);

    // A primeira pergunta do dia é pronta: aparece na hora, sem gastar a IA.
    if (!doGuardiao().length) {
      const abertura: Fala = { texto: PERGUNTA.estado, marca: { fase: "essencial", assunto: "estado", opcoes: OPCOES.estado } };
      await guardarDoGuardiao(supabase, id, abertura);
      linhas.push({ papel_emissor: "assistant", conteudo: abertura.texto, meta: abertura.marca });
    }
    if (!texto) {
      const ultima = doGuardiao().at(-1)!;
      return Response.json({ fala: { texto: ultima.conteudo ?? "", marca: ultima.meta } });
    }

    const marcas = doGuardiao().map((l) => l.meta as Marca);
    const { error } = await supabase
      .from("mensagem")
      .insert({ conversa_id: id, papel_emissor: "user", conteudo: texto, autor_id: user.id });
    if (error) throw new ErroIA("Não consegui guardar o que você disse. Tente de novo.", 500);
    linhas.push({ papel_emissor: "user", conteudo: texto, meta: null });

    const urgencia = async (tipo: "crise" | "saude") => {
      const { data, error: falha } = await supabase.rpc("avisar_urgencia_na_conversa", { p_conversa: id });
      return falaDeUrgencia(tipo, !falha && data === true);
    };

    let fala: Fala;
    const sinal = sinalDeUrgencia(texto);
    if (sinal) {
      fala = await urgencia(sinal);
    } else if (acao === "parar" || pedeParaParar(texto)) {
      fala = montarFala({ tipo: "despedida" }, null, texto);
    } else {
      const { agora, aceitando } = situacaoAoResponder(marcas);
      const [contexto, ordem] = await Promise.all([montarContexto(supabase, idoso.id, id), quantoSabemos(supabase, idoso.id)]);
      const passo = proximoPasso(agora, { temRemedio: contexto.pendentes.length > 0, ordemConhecer: ordem });
      const precisaDaIA = passo.tipo === "perguntar" || passo.tipo === "esticar" || passo.tipo === "solta";
      const ia = precisaDaIA ? await escrever(supabase, idoso.id, id, passo, linhas) : null;
      fala = ia?.urgente ? await urgencia("saude") : montarFala(passo, ia, texto);
      if (aceitando) fala.marca.aceitou = true;
    }

    await guardarDoGuardiao(supabase, id, fala);
    return Response.json({ fala, dia: diaBR(new Date().toISOString()) });
  } catch (e) {
    return respostaErro(e);
  }
}
