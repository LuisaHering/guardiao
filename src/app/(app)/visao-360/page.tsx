"use client";

import { SemAcesso } from "@/components/sem-acesso";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useRole } from "@/lib/role-context";
import { Badge, Button, Card } from "@/components/ui";
import { IACarregando } from "@/components/ia-carregando";
import { Recolhido } from "@/components/recolhido";
import { JaConferidas, ParaConferir, useDivergencias } from "@/components/divergencias-visao";
import { AVISO_PLANO_GRATIS, NOME_PROVEDOR } from "@/lib/ai/nome-provedor";
import type { Divergencia } from "@/lib/divergencias";
import { resumoDoPainel } from "@/lib/resumo-curto";
import { quandoFoi } from "@/lib/novidades";
import { hojeBR } from "@/lib/medicacao";

type Visao = {
  destaque?: string;
  resumo: string;
  saude: { titulo: string; detalhe: string; fonte: string; data: string | null }[];
  medicacao: { situacao: string; pontos: string[] };
  humor: string | null;
  divergencias: Divergencia[];
  lacunas: string[];
  base?: Record<string, number>;
};

const FONTE: Record<string, string> = {
  condicao: "Condição",
  alergia: "Alergia",
  sintoma: "Sintoma",
  exame: "Exame",
  consulta: "Consulta",
  diario: "Diário",
  medicacao: "Medicação",
  humor: "Humor",
};

function dataBr(iso: string | null) {
  return iso ? iso.split("-").reverse().join("/") : "";
}

/** Desligada de início: ligada, os registros vão para a IA sem ninguém tocar em nada. */
function AtualizarSozinha({ idosoId }: { idosoId: string }) {
  const [ligada, setLigada] = useState<boolean | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const { data } = await createClient().from("idoso").select("visao_auto").eq("id", idosoId).maybeSingle();
      if (!cancelado) setLigada(!!data?.visao_auto);
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId]);

  async function mudar(valor: boolean) {
    setSalvando(true);
    setErro(null);
    const { error } = await createClient().from("idoso").update({ visao_auto: valor }).eq("id", idosoId);
    setSalvando(false);
    if (error) setErro("Não consegui salvar. Confira a internet e tente de novo.");
    else setLigada(valor);
  }

  if (ligada === null) return null;

  return (
    <div className="flex flex-col gap-2">
      <label className="flex cursor-pointer items-center gap-3">
        <input
          type="checkbox"
          checked={ligada}
          disabled={salvando}
          onChange={(e) => mudar(e.target.checked)}
          className="h-5 w-5 accent-[var(--color-primary)]"
        />
        <span className="text-sm font-medium text-ink">Atualizar sozinha, uma vez por dia</span>
      </label>
      <p className="text-xs text-subtle">
        Ligada: na primeira vez do dia em que alguém da família abrir o painel, e só se houver registro novo, os
        registros são enviados à {NOME_PROVEDOR} sem ninguém tocar em nada.{AVISO_PLANO_GRATIS}
      </p>
      {erro && <p className="text-sm text-danger" role="alert">{erro}</p>}
    </div>
  );
}

export default function Visao360Page() {
  const supabase = createClient();
  const membership = useRole();
  const idosoId = membership?.idosoId;

  const [carregando, setCarregando] = useState(true);
  const [visao, setVisao] = useState<Visao | null>(null);
  const [geradoEm, setGeradoEm] = useState<string | null>(null);
  const [suficiente, setSuficiente] = useState(true);
  const [abertas, setAbertas] = useState(0);
  const [completo, setCompleto] = useState(false);
  const abrirComo = !!useSearchParams().get("como");
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    if (!idosoId) {
      setCarregando(false);
      return;
    }
    const [{ data: v }, { count }] = await Promise.all([
      supabase
        .from("visao_360")
        .select("conteudo, gerado_em")
        .eq("idoso_id", idosoId)
        .order("gerado_em", { ascending: false })
        .limit(1),
      // A pauta médica não é copiada para o texto da IA: aqui só se conta o que está em aberto.
      supabase
        .from("item_pauta")
        .select("id", { count: "exact", head: true })
        .eq("idoso_id", idosoId)
        .is("resolvido_em", null)
        .is("deleted_at", null),
    ]);
    const ultima = v?.[0];
    if (ultima?.conteudo) {
      try {
        setVisao(JSON.parse(ultima.conteudo as string) as Visao);
        setGeradoEm(ultima.gerado_em as string);
      } catch {
        // conteúdo ilegível: trata como se não houvesse visão gerada
      }
    }
    setAbertas(count ?? 0);
    setCarregando(false);
  }, [supabase, idosoId]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function gerar() {
    if (!idosoId) return;
    setErro(null);
    setGerando(true);
    try {
      const resp = await fetch("/api/ia/visao-360", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idosoId }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setErro(json.erro ?? "Não consegui gerar a visão 360.");
      } else {
        setSuficiente(json.suficiente);
        if (json.suficiente) {
          setVisao(json.visao as Visao);
          setGeradoEm(json.geradoEm as string);
        }
        await carregar();
      }
    } catch {
      setErro("Sem conexão com o servidor. Tente de novo.");
    }
    setGerando(false);
  }

  // quem é da família: quem cuida não lê o que já foi conferido
  const estado = useDivergencias(membership?.role === "familiar" ? idosoId : undefined, visao?.divergencias ?? []);

  function atualizar() {
    if (window.confirm(`Atualizar envia os registros à ${NOME_PROVEDOR} para montar uma nova visão.${AVISO_PLANO_GRATIS}\n\nContinuar?`)) gerar();
  }

  if (membership?.role === "cuidador") {
    return <SemAcesso area="A Visão 360" />;
  }

  if (!membership) {
    return (
      <p className="text-sm text-subtle">
        Crie o perfil do idoso primeiro para ver a visão 360.
      </p>
    );
  }

  const curto = visao ? resumoDoPainel(visao) : null;
  const base = visao?.base
    ? Object.entries({
        sintomas: ["sintoma", "sintomas"],
        diario: ["entrada de diário", "entradas de diário"],
        registros_medicacao: ["registro de medicação", "registros de medicação"],
        consultas: ["consulta", "consultas"],
        exames: ["exame", "exames"],
        humor: ["registro de humor", "registros de humor"],
      })
        .filter(([k]) => (visao.base?.[k] ?? 0) > 0)
        .map(([k, [um, varios]]) => {
          const n = visao.base?.[k] ?? 0;
          return `${n} ${n === 1 ? um : varios}`;
        })
        .join(", ")
    : "";

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold text-ink">Visão 360</h1>
        {visao && (
          <p className="flex flex-wrap items-center gap-x-1 text-sm text-subtle">
            Feita {geradoEm ? quandoFoi(geradoEm, hojeBR()) : ""} ·
            <button type="button" onClick={atualizar} disabled={gerando} className="min-h-9 px-1 font-medium text-primary underline underline-offset-4 disabled:opacity-50">
              {gerando ? "Atualizando..." : "Atualizar"}
            </button>
          </p>
        )}
      </div>

      {gerando && <IACarregando rotulo="Reunindo os registros..." />}
      {erro && <p className="text-sm text-danger" role="alert">{erro}</p>}
      {carregando && <p className="text-sm text-subtle">Carregando...</p>}

      {!carregando && !visao && (
        <Card className="flex flex-col gap-3">
          <p className="text-sm text-ink">
            Um panorama de {membership.idosoNome} montado pela IA a partir do que foi registrado.
          </p>
          <Button variant="primary" onClick={gerar} disabled={gerando} className="self-start">
            {gerando ? "Montando o panorama..." : "Gerar visão 360"}
          </Button>
          <p className="text-xs text-subtle">
            Os registros são enviados à {NOME_PROVEDOR} para montar o panorama.
            {AVISO_PLANO_GRATIS}
          </p>
        </Card>
      )}

      {!suficiente && (
        <Card>
          <p className="text-sm text-ink">Ainda não há registros suficientes.</p>
          <p className="mt-1 text-sm text-subtle">
            Registre sintomas, diário, medicação, consultas ou exames e gere de novo.
          </p>
        </Card>
      )}

      {visao && curto?.texto && (
        <div className="flex flex-col gap-1">
          <p className="text-lg leading-relaxed text-ink">{completo ? visao.resumo : curto.texto}</p>
          {(curto.soOComeco || curto.texto !== visao.resumo) && (
            <button type="button" aria-expanded={completo} onClick={() => setCompleto((x) => !x)} className="min-h-9 w-fit text-sm font-medium text-primary underline underline-offset-4">
              {completo ? "Mostrar menos" : "Ler o resumo completo"}
            </button>
          )}
        </div>
      )}

      {visao && <ParaConferir estado={estado} />}

      <div className="flex flex-col border-t border-line">
        {visao && visao.saude.length > 0 && (
          <Recolhido variante="linha" rotulo="Saúde e exames">
            {visao.saude.map((s, i) => (
              <div key={i} className="flex flex-col gap-0.5 border-t border-line pt-3 first:border-0 first:pt-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-ink">{s.titulo}</p>
                  <Badge tone="neutral">
                    {FONTE[s.fonte] ?? s.fonte}
                    {s.data ? ` · ${dataBr(s.data)}` : ""}
                  </Badge>
                </div>
                <p className="text-sm text-subtle">{s.detalhe}</p>
              </div>
            ))}
          </Recolhido>
        )}

        {visao && (
          <Recolhido variante="linha" rotulo="Remédios e humor">
            <div className="flex flex-col gap-1">
              <p className="text-sm text-ink">{visao.medicacao.situacao}</p>
              {visao.medicacao.pontos.length > 0 && (
                <ul className="list-disc pl-5 text-sm text-subtle">
                  {visao.medicacao.pontos.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              )}
            </div>
            {visao.humor && <p className="border-t border-line pt-3 text-sm text-ink">{visao.humor}</p>}
          </Recolhido>
        )}

        {visao && visao.lacunas.length > 0 && (
          <Recolhido variante="linha" rotulo="O que falta saber">
            <ul className="list-disc pl-5 text-sm text-subtle">
              {visao.lacunas.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          </Recolhido>
        )}

        {abertas > 0 && (
          <Link href="/pauta" className="flex min-h-14 items-center justify-between gap-2 border-b border-line px-1 text-base font-medium text-ink hover:bg-panel">
            Pauta médica: {abertas} {abertas === 1 ? "item em aberto" : "itens em aberto"}
            <span className="text-xl text-subtle" aria-hidden>›</span>
          </Link>
        )}

        {estado.conferencias.length > 0 && (
          <Recolhido variante="linha" rotulo={`Já conferidas (${estado.conferencias.length})`}>
            <JaConferidas estado={estado} />
          </Recolhido>
        )}

        <Recolhido variante="linha" rotulo="Como esta visão é feita" abertoDeInicio={abrirComo}>
          <p className="text-sm text-subtle">
            A IA monta o panorama a partir do que foi registrado: saúde, medicação, humor, consultas e exames.
            Quando pessoas diferentes registram coisas que não coincidem, a diferença aparece em &quot;Para
            conferir&quot;, sem que o sistema decida quem tem razão.
          </p>
          {base && <p className="text-sm text-subtle">Esta foi montada com {base}.</p>}
          {membership.admin && idosoId && <AtualizarSozinha idosoId={idosoId} />}
          <p className="text-xs text-subtle">
            Os registros são enviados à {NOME_PROVEDOR} para montar o panorama.
            {AVISO_PLANO_GRATIS}
          </p>
        </Recolhido>
      </div>

      {visao && (
        <p className="text-xs text-subtle">
          Feito por IA a partir dos registros. Não é diagnóstico nem orientação médica: confira com quem
          convive com a pessoa e leve as dúvidas ao médico.
        </p>
      )}
    </div>
  );
}
