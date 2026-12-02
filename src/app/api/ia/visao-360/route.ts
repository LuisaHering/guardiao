import type { NextRequest } from "next/server";
import { exigirLeituraClinica, respostaErro } from "@/lib/ai/acesso";
import { REGRAS_BASE } from "@/lib/ai/comum";
import { extrair } from "@/lib/ai/ia";
import { Visao360Schema } from "@/lib/ai/schemas";
import { fmt, foraDaFaixaAgora, porItem, rotuloPosicao, type Medida } from "@/lib/tendencia";
import { carregarMedidas } from "@/lib/medidas";
import { descreverAgenda } from "@/lib/medicacao";
import { carregarFicha } from "@/lib/ficha-saude";
import { montarDivergencias, type Citavel, type TipoDeRegistro } from "@/lib/divergencias";
import { FILTRO_RELATO } from "@/lib/diario";
import { dataBR, diaBR } from "@/lib/data-br";
import { linhaDoLaudo } from "@/lib/laudo";

// A IA pode levar quase um minuto; sem isso a Vercel corta a funcao em 10 s.
export const maxDuration = 60;

// Com menos registros que isso, nao ha panorama a sintetizar: nem chamo a IA.
const MINIMO_REGISTROS = 3;

const dia = diaBR;
const desde = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();
const dataBr = dataBR;

const PAPEL: Record<string, string> = {
  idoso: "titular",
  familiar: "familiar",
  cuidador: "cuidador",
};

export async function POST(req: NextRequest) {
  try {
    const corpo = await req.json().catch(() => null);
    const { supabase, idoso } = await exigirLeituraClinica(corpo?.idosoId);
    const id = idoso.id;

    const [
      { data: ficha },
      saude,
      { data: sintomas },
      { data: diario },
      { data: humores },
      { data: consultas },
      exame,
      { data: vinculos },
      { data: alertas },
      { data: pauta },
      { data: laudos },
    ] = await Promise.all([
      supabase
        .from("idoso")
        .select("nome, como_chamar, data_nascimento, tipo_sanguineo, observacoes")
        .eq("id", id)
        .single(),
      carregarFicha(supabase, id),
      supabase
        .from("sintoma")
        .select("id, data, descricao, gravidade, duracao_declarada, autor_id, origem, resolvido_em")
        .eq("idoso_id", id)
        .is("deleted_at", null)
        .gte("data", desde(30))
        .order("data")
        .limit(100),
      supabase
        .from("entrada_diario")
        .select("id, data, alimentacao, ocorrencias, sono, autor_id")
        .eq("idoso_id", id)
        .is("deleted_at", null)
        .or(FILTRO_RELATO)
        .gte("data", desde(14))
        .order("data")
        .limit(100),
      supabase
        .from("humor")
        .select("id, data, humor, autor_id")
        .eq("idoso_id", id)
        .is("deleted_at", null)
        .gte("data", desde(30))
        .order("data")
        .limit(100),
      supabase
        .from("consulta")
        .select("id, data, medico, especialidade, resumo, autor_id")
        .eq("idoso_id", id)
        .is("deleted_at", null)
        .gte("data", desde(90))
        .order("data")
        .limit(10),
      carregarMedidas(supabase, id),
      supabase.from("vinculo").select("usuario_id, papel").eq("idoso_id", id).is("deleted_at", null),
      supabase
        .from("alerta")
        .select("tipo, severidade, natureza, gerado_em")
        .eq("idoso_id", id)
        .gte("gerado_em", desde(30))
        .order("gerado_em", { ascending: false })
        .limit(20),
      supabase.from("item_pauta").select("id").eq("idoso_id", id).is("resolvido_em", null).is("deleted_at", null),
      // laudos escritos já resumidos e conferidos pela família (lib/laudo)
      supabase
        .from("exame")
        .select("tipo, data, laboratorio, achados, conclusao")
        .eq("idoso_id", id)
        .eq("laudo", true)
        .is("deleted_at", null)
        .order("data", { ascending: false })
        .limit(10),
    ]);

    // sem a ficha, o panorama diria que não há alergia ou remédio: melhor não gerar
    if (saude.falhou || exame.falhou) {
      return Response.json({ erro: "Não consegui carregar os dados de saúde. Tente de novo." }, { status: 500 });
    }
    const { condicoes, alergias, remedios: meds } = saude;

    // Quem registrou o que: sem isso a IA nao consegue mostrar relatos de pessoas diferentes.
    const ids = [...new Set((vinculos ?? []).map((v) => v.usuario_id as string))];
    const { data: usuarios } = ids.length
      ? await supabase.from("usuario").select("id, nome").in("id", ids)
      : { data: [] };
    const nomePorId = new Map((usuarios ?? []).map((u) => [u.id as string, (u.nome as string) || "Sem nome"]));
    const papelPorNome = new Map<string, string>();
    for (const v of vinculos ?? []) {
      const nome = nomePorId.get(v.usuario_id as string);
      if (nome) papelPorNome.set(nome, PAPEL[v.papel as string] ?? (v.papel as string));
    }
    const quem = (autor: string | null) => {
      const nome = autor ? nomePorId.get(autor) : undefined;
      return nome ? `${nome} (${papelPorNome.get(nome)})` : "autor desconhecido";
    };

    // Adesao: contagem por remedio, sem tratar ausencia de registro como dose perdida.
    const medIds = meds.map((m) => m.id);
    let registros: { data: string; medicacao_id: string; status: string; motivo: string | null }[] = [];
    if (medIds.length) {
      const { data } = await supabase
        .from("registro_medicacao")
        .select("data, medicacao_id, status, motivo")
        .in("medicacao_id", medIds)
        .is("deleted_at", null)
        .gte("data", dia(desde(14)))
        .order("data")
        .limit(300);
      registros = (data ?? []) as typeof registros;
    }

    const linhas: string[] = [];

    // Cada registro que a IA pode citar numa divergência vai com um código. Quem registrou e
    // quando vêm daqui, e não do que a IA disser.
    const citaveis = new Map<string, Citavel>();
    const contagem: Record<string, number> = {};
    const codigo = (letra: string, tipo: TipoDeRegistro, id: string, autor: string | null, data: string | null) => {
      const nome = autor ? nomePorId.get(autor) : undefined;
      if (!autor || !nome) return "";
      contagem[letra] = (contagem[letra] ?? 0) + 1;
      const c = `${letra}${contagem[letra]}`;
      citaveis.set(c, { registro: `${tipo}:${id}`, autor, quem: nome, papel: papelPorNome.get(nome) ?? "", data: data ? dia(data) : null });
      return `[${c}] `;
    };

    linhas.push("## Perfil");
    linhas.push(
      `Nome: ${ficha?.nome ?? idoso.nome}${ficha?.como_chamar ? ` (prefere ser chamado de ${ficha.como_chamar})` : ""}`,
    );
    if (ficha?.data_nascimento) linhas.push(`Nascimento: ${dataBr(ficha.data_nascimento)}`);
    if (ficha?.tipo_sanguineo) linhas.push(`Tipo sanguíneo: ${ficha.tipo_sanguineo}`);
    if (ficha?.observacoes) linhas.push(`Observacoes do perfil: ${ficha.observacoes}`);
    linhas.push(`Condicoes ativas: ${condicoes.map((c) => c.nome).join("; ") || "nenhuma registrada"}`);
    linhas.push(
      `Alergias: ${
        alergias
          .map((a) => `${a.substancia}${a.gravidade ? ` (${a.gravidade})` : ""}${a.reacao ? `, ${a.reacao}` : ""}`)
          .join("; ") || "nenhuma registrada"
      }`,
    );

    linhas.push("", "## Medicacao ativa");
    for (const m of meds) {
      const regs = registros.filter((r) => r.medicacao_id === m.id);
      const dadas = regs.filter((r) => r.status === "dada").length;
      const nao = regs.filter((r) => r.status === "nao_dada");
      const ultimo = regs.length ? regs[regs.length - 1].data : null;
      linhas.push(
        `- ${m.nome}${m.dosagem ? ` ${m.dosagem}` : ""}${m.instrucoes ? ` | ${m.instrucoes}` : ""} | agenda: ${descreverAgenda(m)} | ultimos 14 dias: ${regs.length} registro(s), ${dadas} dada(s), ${nao.length} nao dada(s)${
          nao.length ? ` (motivos: ${nao.map((r) => `${r.data} ${r.motivo ?? "sem motivo"}`).join("; ")})` : ""
        }${ultimo ? ` | ultimo registro em ${ultimo}` : " | nenhum registro nos ultimos 14 dias"}`,
      );
    }
    if (!meds.length) linhas.push("(nenhum remedio ativo)");

    linhas.push("", "## Sintomas (ultimos 30 dias, com quem registrou)");
    for (const s of sintomas ?? []) {
      linhas.push(
        `${codigo("S", "sintoma", s.id, s.autor_id, s.data)}${dia(s.data)} | registrado por ${quem(s.autor_id)} | gravidade ${s.gravidade ?? "?"}/5 | ${s.duracao_declarada ?? "duracao nao informada"} | ${s.descricao}${s.resolvido_em ? ` | RESOLVIDO em ${dia(s.resolvido_em)}` : ""}`,
      );
    }
    if (!(sintomas ?? []).length) linhas.push("(nenhum)");

    linhas.push("", "## Diario do cuidador (ultimos 14 dias, com quem registrou)");
    for (const d of diario ?? []) {
      linhas.push(
        `${codigo("D", "diario", d.id, d.autor_id, d.data)}${dia(d.data)} | registrado por ${quem(d.autor_id)} | alimentacao: ${d.alimentacao ?? "-"} | sono: ${d.sono ?? "-"} | ocorrencias: ${d.ocorrencias ?? "-"}`,
      );
    }
    if (!(diario ?? []).length) linhas.push("(nenhuma entrada)");

    linhas.push("", "## Humor (ultimos 30 dias)");
    for (const h of humores ?? []) {
      linhas.push(`${codigo("H", "humor", h.id, h.autor_id, h.data)}${dia(h.data)} | registrado por ${quem(h.autor_id)} | ${h.humor}`);
    }
    if (!(humores ?? []).length) linhas.push("(nenhum registro de humor)");

    linhas.push("", "## Consultas (ultimos 90 dias)");
    for (const c of consultas ?? []) {
      linhas.push(
        `${codigo("C", "consulta", c.id, c.autor_id, c.data)}${c.data ? dia(c.data) : "sem data"} | ${[c.medico, c.especialidade].filter(Boolean).join(", ") || "consulta"} | ${c.resumo ?? "sem resumo"}`,
      );
    }
    if (!(consultas ?? []).length) linhas.push("(nenhuma)");

    // Exames: a comparacao com a faixa e a escolha do que vale sao feitas aqui, por regra.
    const exames = porItem(exame.medidas);
    const texto = (m: Medida) => `${m.nome} | ${dia(m.data)} | ${fmt(m.valor)} ${m.unidade ?? ""} | ${rotuloPosicao(m)}`;
    linhas.push("", "## Exames (resultado mais recente de cada um; a comparacao com a faixa do laudo ja esta feita)");
    for (const [ult, ant] of exames.values()) {
      linhas.push(`${texto(ult)}${ant ? ` | anterior: ${fmt(ant.valor)} em ${dia(ant.data)}` : ""}`);
    }
    if (!exames.size) linhas.push("(nenhum exame confirmado)");

    const foraAgora = foraDaFaixaAgora(exame.medidas);
    linhas.push("", "## Fora da faixa agora (continua valendo ate um resultado mais recente do mesmo item mostrar que voltou)");
    for (const m of foraAgora) linhas.push(texto(m));
    if (!foraAgora.length) linhas.push("(nenhum item)");

    linhas.push("", "## Laudos escritos (exames de imagem; resumo conferido pela familia, com a conclusao copiada do laudo)");
    for (const l of laudos ?? []) linhas.push(linhaDoLaudo({ ...l, achados: l.achados ?? [] }, dia));
    if (!(laudos ?? []).length) linhas.push("(nenhum)");

    linhas.push("", "## Alertas dos ultimos 30 dias");
    for (const a of alertas ?? []) {
      linhas.push(`${dia(a.gerado_em)} | ${a.severidade ?? "-"} | ${a.natureza ?? "-"} | ${a.tipo ?? "alerta"}`);
    }
    if (!(alertas ?? []).length) linhas.push("(nenhum)");

    const base = {
      sintomas: sintomas?.length ?? 0,
      diario: diario?.length ?? 0,
      humor: humores?.length ?? 0,
      registros_medicacao: registros.length,
      consultas: consultas?.length ?? 0,
      exames: exames.size,
      laudos: laudos?.length ?? 0,
    };
    const total = Object.values(base).reduce((s, n) => s + n, 0);
    const abertasPauta = pauta?.length ?? 0;

    const gerado_em = new Date().toISOString();
    if (total < MINIMO_REGISTROS) {
      return Response.json({ suficiente: false, base, pautaAbertas: abertasPauta, geradoEm: gerado_em });
    }

    const visao = await extrair({
      system: `${REGRAS_BASE}
Voce monta a "visao 360" de uma pessoa idosa: um panorama atual, em linguagem simples, para a familia, a partir dos registros fornecidos.

Regras de honestidade:
- Descreva o que os registros mostram. Nao diagnostique, nao sugira mudar tratamento e nao diga se algo e "grave".
- RELATOS DE PESSOAS DIFERENTES COEXISTEM. Quando dois registros sobre o mesmo assunto nao coincidem (por exemplo, o titular relata um sintoma e outra pessoa nao registra nada parecido no mesmo periodo, ou duas pessoas descrevem o mesmo dia de formas diferentes), coloque isso em "divergencias", com um relato de cada lado, atribuido pelo nome de quem registrou. NAO decida quem tem razao, NAO escolha uma versao e NAO use palavras como "porem" ou "na verdade" para desmentir um dos lados.
- "Nao registrou" nao e "nao aconteceu": so afirme que algo nao ocorreu se um registro disser isso expressamente. Caso contrario, diga apenas que nao ha registro.
- Falta de registro de medicacao nao significa dose nao dada.
- Divergencia so existe entre registros de PESSOAS DIFERENTES. Duas anotacoes da mesma pessoa nao sao divergencia.
- Em cada relato de uma divergencia, informe em "registro" o codigo que aparece entre colchetes na linha citada (sem os colchetes). Use apenas codigos que existem. Nao escreva esses codigos no texto corrido.
- No texto corrido (resumo, observações) escreva as datas como dd/mm/aaaa, do jeito que uma pessoa lê.
- Nao afirme ausencia ("nao possui", "nao tem"): diga "nao ha registro de ..." ou "nenhum registro de ...", porque falta de registro nao e falta do fato.
- Se faltar informacao para algum tema, nao preencha com suposicoes e nao liste o que falta.
- O valor de exame ja vem comparado com a faixa do proprio laudo: repita essa comparacao, sem reinterpretar.
- Laudo escrito: cite a conclusao como esta, entre aspas, com a data do exame. Nao diga se e grave nem o que significa.
- O "resumo" cita TODOS os itens da secao "Fora da faixa agora", cada um com a data do seu exame, mesmo que venha de um exame antigo. Um exame mais novo que nao mediu um item nao apaga o resultado anterior dele.`,
      instrucao: `Registros atuais:\n\n${linhas.join("\n")}\n\nMonte a visao 360.`,
      schema: Visao360Schema,
    });

    // So fica o que se sustenta: registros que existem, de pessoas diferentes (lib/divergencias).
    const divergencias = montarDivergencias(visao.divergencias, citaveis);

    const conteudo = { ...visao, divergencias, base };
    await supabase.from("visao_360").insert({
      idoso_id: id,
      conteudo: JSON.stringify(conteudo),
      gerado_em,
    });

    return Response.json({ suficiente: true, visao: conteudo, pautaAbertas: abertasPauta, geradoEm: gerado_em });
  } catch (e) {
    return respostaErro(e);
  }
}
