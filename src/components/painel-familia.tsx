"use client";

// O painel da família responde, nesta ordem: como a pessoa está hoje, o que precisa de mim
// e o que aconteceu. O resto fica recolhido em "Acompanhamento".

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useRole } from "@/lib/role-context";
import { PrecisaDeVoce } from "@/components/precisa-de-voce";
import { AdesaoSemana } from "@/components/adesao-semana";
import { AlertasNoPainel } from "@/components/alertas-no-painel";
import { ExamesForaDaFaixa } from "@/components/exames-fora-da-faixa";
import { ResumoTarefas } from "@/components/resumo-tarefas";
import { CompletudePerfil } from "@/components/completude-perfil";
import { IACarregando } from "@/components/ia-carregando";
import { FILTRO_RELATO, humorDaEntrada, linksDasFotos, queixaDaEntrada, type LigadosAEntrada } from "@/lib/diario";
import { COLUNAS_DOSE, COLUNAS_REMEDIO, hojeBR, resumoDoDia, somarDias, type RegistroDose, type Remedio } from "@/lib/medicacao";
import {
  diaDe,
  fotoEmDestaque,
  horaDe,
  humorDeHoje,
  montarNovidades,
  rotuloDoDia,
  type Entrada,
  type Novidade,
  type Registros,
} from "@/lib/novidades";
import { EVENTO_REMEDIOS } from "@/lib/revisoes";
import { EVENTO_PEDIDOS } from "@/lib/pedidos-exame";
import { EVENTO_CONSULTAS_MARCAR } from "@/lib/consultas-marcar";
import { cn } from "@/lib/cn";

const DIAS = 7;
const PRIMEIRAS = 8;

/** texto = null: o panorama é antigo e ainda não tem o resumo curto */
type Resumo = { texto: string | null; geradoEm: string };

type Dados = {
  novidades: Novidade[];
  destaque: Entrada | null;
  humor: string | null;
  links: Record<string, string>;
  nomes: Record<string, string>;
  eu: string;
  remedios: Remedio[];
  doses: RegistroDose[];
  diaContado: boolean;
  /** o próximo exame ou consulta com data */
  proximo: { dia: string; tipo: "Exame" | "Consulta" } | null;
  /** quantos esperam ser marcados */
  semMarcar: { consultas: number; exames: number };
  resumo: Resumo | null;
  automatica: boolean;
  pauta: number;
  falhou: boolean;
};

const diaMes = (iso: string) => iso.split("-").reverse().slice(0, 2).join("/");

const quandoFoi = (iso: string, hoje: string) => `${rotuloDoDia(diaDe(iso), hoje).toLowerCase()} às ${horaDe(iso)}`;

async function carregar(idosoId: string, clinico: boolean): Promise<Dados> {
  const supabase = createClient();
  const hoje = hojeBR();
  const primeiroDia = somarDias(hoje, 1 - DIAS);
  const desde = `${primeiroDia}T00:00:00-03:00`;
  const { data: auth } = await supabase.auth.getUser();
  const eu = auth.user?.id ?? "";

  const [diario, sintomas, meds, tarefas, consultas, exames, pedidos, humores, checkins, visao, idoso, pauta, voltas, paraMarcar] =
    await Promise.all([
      supabase
        .from("entrada_diario")
        .select("id, data, autor_id, alimentacao, sono, ocorrencias, foto_url, legenda, humor(humor, deleted_at), sintoma(descricao, deleted_at)")
        .eq("idoso_id", idosoId)
        .is("deleted_at", null)
        .gte("data", desde)
        .order("data", { ascending: false })
        .limit(100),
      supabase
        .from("sintoma")
        .select("id, data, autor_id, descricao, gravidade")
        .eq("idoso_id", idosoId)
        .is("entrada_id", null)
        .is("deleted_at", null)
        .gte("data", desde)
        .limit(50),
      supabase.from("medicacao").select(COLUNAS_REMEDIO).eq("idoso_id", idosoId).is("deleted_at", null).order("nome"),
      supabase.from("tarefa").select("id, titulo").eq("idoso_id", idosoId),
      supabase.from("consulta").select("id, created_at, autor_id, medico, especialidade").eq("idoso_id", idosoId).is("deleted_at", null).gte("created_at", desde),
      supabase.from("exame").select("id, created_at, autor_id, tipo").eq("idoso_id", idosoId).is("deleted_at", null).gte("created_at", desde),
      supabase
        .from("pedido_exame")
        .select("id, created_at, criado_por, exames, status, dia, avulso")
        .eq("idoso_id", idosoId)
        .neq("status", "cancelado")
        .limit(100),
      supabase.from("humor").select("id").eq("idoso_id", idosoId).is("deleted_at", null).gte("data", `${hoje}T00:00:00-03:00`).limit(1),
      supabase.from("conversa").select("id").eq("idoso_id", idosoId).eq("tipo", "checkin_diario").eq("data_referencia", hoje).eq("status", "concluida").limit(1),
      clinico
        ? supabase.from("visao_360").select("conteudo, gerado_em").eq("idoso_id", idosoId).order("gerado_em", { ascending: false }).limit(1)
        : Promise.resolve({ data: [], error: null }),
      supabase.from("idoso").select("visao_auto").eq("id", idosoId).maybeSingle(),
      supabase.from("item_pauta").select("id", { count: "exact", head: true }).eq("idoso_id", idosoId).is("resolvido_em", null).is("deleted_at", null),
      supabase.from("consulta").select("retorno_em").eq("idoso_id", idosoId).is("deleted_at", null).gte("retorno_em", hoje).order("retorno_em").limit(1),
      supabase.from("consulta_agendar").select("status, dia").eq("idoso_id", idosoId).in("status", ["falta_marcar", "marcada"]),
    ]);

  const remedios = (meds.data ?? []) as unknown as Remedio[];
  const titulos = new Map((tarefas.data ?? []).map((t) => [t.id as string, t.titulo as string]));
  const [doses, respostas] = await Promise.all([
    remedios.length
      ? supabase.from("registro_medicacao").select(COLUNAS_DOSE).in("medicacao_id", remedios.map((m) => m.id)).is("deleted_at", null).gte("data", primeiroDia).limit(500)
      : Promise.resolve({ data: [], error: null }),
    titulos.size
      ? supabase.from("tarefa_registro").select("id, tarefa_id, status, nota, registrado_por, registrado_em").in("tarefa_id", [...titulos.keys()]).is("deleted_at", null).gte("registrado_em", desde).limit(200)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const registros = (doses.data ?? []) as unknown as RegistroDose[];
  const nomeDoRemedio = new Map(remedios.map((m) => [m.id, m.nome]));

  type LinhaDiario = Omit<Entrada, "humor" | "queixa"> & LigadosAEntrada;
  const entradas: Entrada[] = ((diario.data ?? []) as unknown as LinhaDiario[]).map((e) => ({
    ...e,
    humor: humorDaEntrada(e),
    queixa: queixaDaEntrada(e),
  }));

  type LinhaPedido = { id: string; created_at: string; criado_por: string | null; exames: string[]; status: string; dia: string | null; avulso: boolean };
  const todosPedidos = (pedidos.data ?? []) as unknown as LinhaPedido[];

  const r: Registros = {
    entradas,
    sintomas: (sintomas.data ?? []) as unknown as Registros["sintomas"],
    doses: registros
      .filter((d) => d.registrado_em)
      .map((d) => ({
        remedio: nomeDoRemedio.get(d.medicacao_id) ?? "Remédio",
        data: d.data,
        horario: d.horario,
        status: d.status,
        motivo: d.motivo,
        registrado_por: d.registrado_por ?? null,
        registrado_em: d.registrado_em as string,
      })),
    tarefas: ((respostas.data ?? []) as unknown as { id: string; tarefa_id: string; status: "feito" | "nao_consegui"; nota: string | null; registrado_por: string | null; registrado_em: string }[]).map(
      (t) => ({ ...t, titulo: titulos.get(t.tarefa_id) ?? "tarefa" }),
    ),
    consultas: (consultas.data ?? []) as unknown as Registros["consultas"],
    exames: (exames.data ?? []) as unknown as Registros["exames"],
    // O que ainda espera alguém está em "Precisa de você"; resultado sem pedido não é pedido novo.
    pedidos: todosPedidos.filter(
      (p) => !p.avulso && p.created_at >= new Date(desde).toISOString() && !["falta_marcar", "resultado_enviado"].includes(p.status),
    ),
  };

  const ids = [
    ...new Set(
      [
        ...entradas.map((e) => e.autor_id),
        ...r.sintomas.map((s) => s.autor_id),
        ...r.doses.map((d) => d.registrado_por),
        ...r.tarefas.map((t) => t.registrado_por),
        ...r.consultas.map((c) => c.autor_id),
        ...r.exames.map((x) => x.autor_id),
        ...r.pedidos.map((p) => p.criado_por),
      ].filter(Boolean),
    ),
  ] as string[];
  const { data: us } = ids.length ? await supabase.from("usuario").select("id, nome").in("id", ids) : { data: [] };
  const nomes = Object.fromEntries((us ?? []).map((u) => [u.id as string, ((u.nome as string) || "").trim().split(/\s+/)[0]]));
  const nome = (id: string | null) => (id === eu ? "Você" : (id && nomes[id]) || "Alguém");

  const destaque = fotoEmDestaque(entradas);
  const comHumor = humorDeHoje(entradas, hoje);
  const novidades = montarNovidades(r, { nome, fotoNoTopo: destaque?.id, humorNoTopo: comHumor?.id });
  const caminhos = [destaque?.foto_url, ...novidades.map((n) => n.foto)].filter(Boolean) as string[];
  const links = await linksDasFotos(supabase, caminhos);

  // "Dia contado" segue a mesma regra da tela de quem cuida: foto sozinha não conta.
  const { data: relato } = await supabase
    .from("entrada_diario")
    .select("id")
    .eq("idoso_id", idosoId)
    .is("deleted_at", null)
    .or(FILTRO_RELATO)
    .gte("data", `${hoje}T00:00:00-03:00`)
    .limit(1);

  let resumo: Resumo | null = null;
  const ultima = visao.data?.[0];
  if (ultima?.conteudo) {
    try {
      const c = JSON.parse(ultima.conteudo as string) as { destaque?: string };
      resumo = { texto: c.destaque || null, geradoEm: ultima.gerado_em as string };
    } catch {
      resumo = null;
    }
  }

  const marcados = [
    ...todosPedidos
      .filter((p) => p.status === "marcado" && p.dia && p.dia >= hoje)
      .map((p) => ({ dia: p.dia as string, tipo: "Exame" as const })),
    ...(voltas.data ?? []).map((c) => ({ dia: c.retorno_em as string, tipo: "Consulta" as const })),
    ...(paraMarcar.data ?? [])
      .filter((c) => c.status === "marcada" && c.dia && (c.dia as string) >= hoje)
      .map((c) => ({ dia: c.dia as string, tipo: "Consulta" as const })),
  ].sort((a, b) => a.dia.localeCompare(b.dia));

  return {
    novidades,
    destaque,
    humor: comHumor?.humor ?? null,
    links,
    nomes,
    eu,
    remedios: remedios.filter((m) => m.ativo),
    doses: registros,
    diaContado: !!(relato?.length || humores.data?.length || checkins.data?.length),
    proximo: marcados[0] ?? null,
    semMarcar: {
      consultas: (paraMarcar.data ?? []).filter((c) => c.status === "falta_marcar").length,
      exames: todosPedidos.filter((p) => p.status === "falta_marcar").length,
    },
    resumo,
    automatica: !!idoso.data?.visao_auto,
    pauta: pauta.count ?? 0,
    falhou: !!(diario.error || meds.error),
  };
}

export function PainelFamilia() {
  const membership = useRole();
  const idosoId = membership?.idosoId;
  const admin = !!membership?.admin;
  const clinico = membership?.role === "familiar";
  const [dados, setDados] = useState<Dados | null>(null);
  const [versao, setVersao] = useState(0);
  const [atualizando, setAtualizando] = useState(false);
  const tentou = useRef(false);

  useEffect(() => {
    const atualizar = () => setVersao((v) => v + 1);
    const eventos = ["focus", EVENTO_REMEDIOS, EVENTO_PEDIDOS, EVENTO_CONSULTAS_MARCAR];
    for (const e of eventos) window.addEventListener(e, atualizar);
    return () => {
      for (const e of eventos) window.removeEventListener(e, atualizar);
    };
  }, []);

  useEffect(() => {
    if (!idosoId) return;
    let cancelado = false;
    (async () => {
      const r = await carregar(idosoId, clinico);
      if (!cancelado) setDados(r);
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId, clinico, versao]);

  // Visão 360 sozinha: o banco diz se é a vez desta abertura (no máximo uma por dia).
  useEffect(() => {
    if (!idosoId || !clinico || tentou.current) return;
    tentou.current = true;
    (async () => {
      const { data: minhaVez } = await createClient().rpc("reservar_visao_automatica", { p_idoso: idosoId });
      if (!minhaVez) return;
      setAtualizando(true);
      try {
        await fetch("/api/ia/visao-360", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idosoId }),
        });
      } catch {
        // sem conexão: fica o resumo anterior, com a data dele
      }
      setAtualizando(false);
      setVersao((v) => v + 1);
    })();
  }, [idosoId, clinico]);

  if (!idosoId) return null;
  if (!dados) return <p className="text-sm text-subtle">Carregando o resumo...</p>;

  return (
    <div className="flex flex-col gap-6 lg:grid lg:grid-cols-5 lg:items-start">
      {/* No celular as duas colunas se desfazem e vale a ordem abaixo (order-1 a 5). */}
      <div className="contents lg:col-span-3 lg:flex lg:flex-col lg:gap-6">
        <div className="order-1">
          <ComoEsta dados={dados} nome={membership?.idosoNome ?? "a pessoa"} />
        </div>
        {clinico && (
          <div className="order-3">
            <ResumoDaIA resumo={dados.resumo} automatica={dados.automatica} admin={admin} atualizando={atualizando} />
          </div>
        )}
        <div className="order-4">
          <OQueAconteceu dados={dados} />
        </div>
      </div>
      <div className="contents lg:col-span-2 lg:flex lg:flex-col lg:gap-6">
        <div className="order-2 empty:hidden">
          <PrecisaDeVoce idosoId={idosoId} admin={admin} />
        </div>
        {/* No celular os alertas ficam só no sino e na tela Alertas. */}
        <div className="order-2 hidden md:block">
          <AlertasNoPainel idosoId={idosoId} />
        </div>
        <div className="order-5">
          <Acompanhamento idosoId={idosoId} dados={dados} clinico={clinico} />
        </div>
      </div>
    </div>
  );
}

function ComoEsta({ dados, nome }: { dados: Dados; nome: string }) {
  const hoje = hojeBR();
  const foto = dados.destaque;
  const url = foto?.foto_url ? dados.links[foto.foto_url] : null;
  const autor = foto?.autor_id === dados.eu ? "Você" : (foto?.autor_id && dados.nomes[foto.autor_id]) || "";
  const doses = dados.remedios.reduce(
    (s, m) => {
      const d = resumoDoDia(m, dados.doses, hoje);
      return { previstas: s.previstas + d.previstas, registradas: s.registradas + Math.min(d.registradas, d.previstas) };
    },
    { previstas: 0, registradas: 0 },
  );
  const { consultas: consultasSem, exames: examesSem } = dados.semMarcar;
  const semData = consultasSem + examesSem;
  const proximo = dados.proximo
    ? { valor: diaMes(dados.proximo.dia), abaixo: dados.proximo.tipo, href: dados.proximo.tipo === "Consulta" ? "/consultas" : "/pedidos" }
    : semData
      ? {
          valor: "Falta marcar",
          abaixo: consultasSem && examesSem ? `${semData} itens` : consultasSem ? "Consulta" : "Exame",
          href: consultasSem ? "/consultas" : "/pedidos",
        }
      : { valor: "Nenhum", abaixo: undefined, href: "/pedidos" };
  const numero = (rotulo: string, valor: string, href: string, abaixo?: string) => (
    <Link href={href} className="px-3 py-3 hover:bg-panel">
      <p className="text-xs text-subtle">{rotulo}</p>
      <p className="text-lg font-semibold leading-tight text-ink">{valor}</p>
      {abaixo && <p className="text-sm text-subtle">{abaixo}</p>}
    </Link>
  );
  const moldura = "aspect-[4/5] w-[36%] max-w-52 shrink-0 overflow-hidden rounded-xl bg-panel";

  return (
    <section className="flex flex-col gap-2" aria-label="Como está hoje">
      <div className="overflow-hidden rounded-2xl border border-line bg-card">
        <div className="flex gap-4 p-3">
          {url ? (
            // A foto aparece recortada na moldura; tocar abre inteira.
            <a href={url} target="_blank" rel="noopener" className={moldura} aria-label="Abrir a foto inteira">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={foto?.legenda || "Foto mais recente"} className="h-full w-full object-cover" />
            </a>
          ) : (
            <div className={cn(moldura, "flex items-center justify-center px-2 text-center text-sm text-subtle")}>
              Sem foto nos últimos {DIAS} dias
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-3">
            <h2 className="text-xl font-semibold leading-tight text-ink">Como {nome} está</h2>
            {dados.humor ? (
              <span className="w-fit rounded-full bg-primary-soft px-3 py-1 text-base font-medium text-primary">{dados.humor}</span>
            ) : (
              <p className="text-sm text-subtle">Hoje ainda não contaram como está.</p>
            )}
            {foto && (
              <div className="text-sm text-subtle">
                {foto.legenda && <p className="text-base text-ink">&quot;{foto.legenda}&quot;</p>}
                <p>
                  Foto de {quandoFoi(foto.data, hoje)}
                  {autor ? ` · ${autor}` : ""}
                </p>
              </div>
            )}
          </div>
        </div>
        <div className="grid grid-cols-3 divide-x divide-line border-t border-line">
          {numero("Remédios hoje", doses.previstas ? `${doses.registradas} de ${doses.previstas}` : "Sem dose", "/medicacao")}
          {numero("Dia contado", dados.diaContado ? "Sim" : "Ainda não", "/diario")}
          {numero("Próximo exame ou consulta", proximo.valor, proximo.href, proximo.abaixo)}
        </div>
      </div>
      {dados.falhou && <p className="text-sm text-danger" role="alert">Parte das informações não carregou. Confira a internet.</p>}
    </section>
  );
}

function ResumoDaIA({
  resumo,
  automatica,
  admin,
  atualizando,
}: {
  resumo: Resumo | null;
  automatica: boolean;
  admin: boolean;
  atualizando: boolean;
}) {
  const hoje = hojeBR();
  const link = "text-primary underline";
  return (
    <section className="flex flex-col gap-2 rounded-2xl border border-line bg-card p-4" aria-label="Resumo da IA">
      <h2 className="text-lg font-semibold text-ink">Resumo da IA</h2>
      {atualizando && <IACarregando rotulo="Atualizando o resumo..." />}
      {resumo?.texto ? (
        <p className="text-base text-ink">{resumo.texto}</p>
      ) : (
        !atualizando && (
          <p className="text-sm text-subtle">
            {resumo ? "O resumo curto aparece na próxima atualização." : "Ainda não há resumo."}
          </p>
        )
      )}
      <p className="text-xs text-subtle">
        {resumo ? `Feito ${quandoFoi(resumo.geradoEm, hoje)} · ` : ""}
        <Link href="/visao-360" className={link}>{resumo ? "ver visão 360" : "Gerar na visão 360"}</Link>
      </p>
      {admin && !automatica && (
        <p className="text-xs text-subtle">
          Não se atualiza sozinho. <Link href="/visao-360" className={link}>Mudar</Link>
        </p>
      )}
    </section>
  );
}

function OQueAconteceu({ dados }: { dados: Dados }) {
  const [tudo, setTudo] = useState(false);
  const hoje = hojeBR();
  const visiveis = tudo ? dados.novidades : dados.novidades.slice(0, PRIMEIRAS);

  return (
    <section className="flex flex-col" aria-label="O que aconteceu">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-ink">O que aconteceu</h2>
        <Link href="/timeline" className="text-sm text-primary hover:underline">Linha do tempo completa</Link>
      </div>
      {dados.novidades.length === 0 && <p className="mt-2 text-sm text-subtle">Nada novo nos últimos {DIAS} dias.</p>}
      {visiveis.map((n, i) => {
        const dia = rotuloDoDia(diaDe(n.quando), hoje);
        const novoDia = i === 0 || rotuloDoDia(diaDe(visiveis[i - 1].quando), hoje) !== dia;
        return (
          <div key={n.id}>
            {novoDia && <h3 className="mb-1 mt-3 text-sm font-semibold text-subtle">{dia}</h3>}
            <article className="flex gap-3 border-t border-line py-3">
              <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xl", n.atencao ? "bg-warn/15" : "bg-panel")} aria-hidden>
                {n.icone}
              </span>
              <div className="min-w-0 flex-1">
                <p className={cn("text-base leading-snug", n.atencao ? "font-semibold text-warn" : "text-ink")}>{n.titulo}</p>
                {n.detalhe && <p className="text-sm text-ink/80">{n.detalhe}</p>}
                <p className="text-xs text-subtle">{horaDe(n.quando)}</p>
                {n.foto && dados.links[n.foto] && (
                  <a href={dados.links[n.foto]} target="_blank" rel="noopener" className="mt-2 block w-fit">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={dados.links[n.foto]} alt={n.detalhe || "Foto"} className="max-h-56 rounded-xl border border-line object-cover" />
                  </a>
                )}
              </div>
            </article>
          </div>
        );
      })}
      {dados.novidades.length > PRIMEIRAS && (
        <button type="button" onClick={() => setTudo((t) => !t)} className="mt-1 min-h-11 rounded-lg border border-line bg-card text-sm font-medium text-ink hover:bg-panel">
          {tudo ? "Mostrar menos" : `Ver mais ${dados.novidades.length - PRIMEIRAS}`}
        </button>
      )}
    </section>
  );
}

function Acompanhamento({ idosoId, dados, clinico }: { idosoId: string; dados: Dados; clinico: boolean }) {
  const [aberto, setAberto] = useState(false);
  return (
    <section className="flex flex-col gap-3" aria-label="Acompanhamento">
      <button
        type="button"
        aria-expanded={aberto}
        onClick={() => setAberto((a) => !a)}
        className="flex min-h-14 items-center justify-between gap-2 rounded-xl border border-line bg-card px-4 text-left hover:bg-panel"
      >
        <span>
          <span className="block text-base font-medium text-ink">Acompanhamento</span>
          <span className="block text-sm text-subtle">
            Remédios da semana{clinico ? ", exames fora da faixa" : ""}, tarefas e perfil
          </span>
        </span>
        <span className={cn("text-xl text-subtle transition-transform", aberto && "rotate-90")} aria-hidden>›</span>
      </button>
      {aberto && (
        <>
          <AdesaoSemana remedios={dados.remedios} registros={dados.doses} />
          {clinico && <ExamesForaDaFaixa idosoId={idosoId} />}
          {clinico && <ResumoTarefas idosoId={idosoId} />}
          {dados.pauta > 0 && (
            <Link href="/pauta" className="rounded-xl border border-line bg-card px-4 py-3 text-sm text-ink hover:bg-panel">
              Pauta médica: {dados.pauta} {dados.pauta === 1 ? "item em aberto" : "itens em aberto"}
            </Link>
          )}
          <CompletudePerfil />
        </>
      )}
    </section>
  );
}
