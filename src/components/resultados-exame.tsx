"use client";

// Resultados já conferidos, em linhas: dá para ver o que está fora da faixa antes de abrir.
// Dentro de cada um ficam o laudo, a correção (só o administrador) e o apagar.

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useRole } from "@/lib/role-context";
import { Button } from "@/components/ui";
import { ApagarEnvio } from "@/components/apagar-envio";
import { EditorDoLaudo, TextoDoLaudo } from "@/components/resumo-laudo";
import { Acao, AcaoLink, BarraDeAcoes, CELULA, Icone, LINHA_INTEIRA, segmento } from "@/components/barra-de-acoes";
import { abrirArquivo } from "@/lib/documentos";
import { EVENTO_PEDIDOS } from "@/lib/pedidos-exame";
import { EVENTO_ENVIOS } from "@/lib/apagar";
import { dataCurta, fmt, posicaoNaFaixa, rotuloPosicao } from "@/lib/tendencia";
import { cn } from "@/lib/cn";

const PRIMEIROS = 5;

type Exame = {
  id: string;
  tipo: string | null;
  laboratorio: string | null;
  data: string | null;
  arquivo_url: string | null;
  /** resumo de um laudo escrito, sem valores (components/resumo-laudo) */
  laudo: boolean;
  achados: string[];
  conclusao: string | null;
  confirmado_por: string | null;
  confirmado_em: string | null;
  exame_resultado: {
    valor: number | null;
    unidade: string | null;
    ref_min: number | null;
    ref_max: number | null;
    analito: { nome_canonico: string } | null;
  }[];
};

const COLUNAS =
  "id, tipo, laboratorio, data, arquivo_url, laudo, achados, conclusao, confirmado_por, confirmado_em, exame_resultado(valor, unidade, ref_min, ref_max, analito:analito_id(nome_canonico))";

const alvoDe = (r: Exame["exame_resultado"][number]) => ({ valor: Number(r.valor), refMin: r.ref_min, refMax: r.ref_max });

const estaFora = (r: Exame["exame_resultado"][number]) => {
  const p = posicaoNaFaixa(alvoDe(r));
  return r.valor !== null && (p === "acima" || p === "abaixo");
};

/** "2 fora da faixa", "tudo na faixa", "laudo", ou nada quando o laudo não traz faixa. */
function selo(e: Exame): { texto: string; tom: "fora" | "ok" | "laudo" } | null {
  if (e.laudo) return { texto: "laudo", tom: "laudo" };
  const comFaixa = e.exame_resultado.filter((r) => r.valor !== null && (r.ref_min !== null || r.ref_max !== null));
  const fora = comFaixa.filter(estaFora).length;
  if (fora) return { texto: `${fora} fora da faixa`, tom: "fora" };
  return comFaixa.length ? { texto: "tudo na faixa", tom: "ok" } : null;
}

const COR_DO_SELO = { fora: "bg-warn/15 text-warn", ok: "bg-success/15 text-success", laudo: "bg-panel text-subtle" };

function ListaDeValores({ valores }: { valores: Exame["exame_resultado"] }) {
  return (
    <ul className="flex flex-col gap-2">
      {valores.map((r, i) => {
        if (r.valor === null) return null;
        const alvo = alvoDe(r);
        const fora = estaFora(r);
        return (
          <li key={i} className="border-t border-line pt-2 first:border-0 first:pt-0">
            {/* fora da faixa: cor e losango, para não depender só da cor */}
            <p className={cn("text-base", fora ? "font-medium text-warn" : "text-ink")}>
              {fora && <span className="mr-1.5" aria-hidden>◆</span>}
              {r.analito?.nome_canonico ?? "Item"}: <strong>{fmt(alvo.valor)} {r.unidade ?? ""}</strong>
            </p>
            {(r.ref_min !== null || r.ref_max !== null) && (
              <p className={`text-sm ${estaFora(r) ? "font-medium text-warn" : "text-subtle"}`}>{rotuloPosicao(alvo)}</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Os valores conferidos de um resultado (pelo arquivo deles). */
export function ValoresDoExame({ arquivo }: { arquivo: string }) {
  const [valores, setValores] = useState<Exame["exame_resultado"] | null>(null);
  const [falhou, setFalhou] = useState(false);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const { data, error } = await createClient().from("exame").select(COLUNAS).eq("arquivo_url", arquivo).is("deleted_at", null);
      if (cancelado) return;
      setFalhou(!!error);
      setValores(((data ?? []) as unknown as Exame[]).flatMap((e) => e.exame_resultado));
    })();
    return () => {
      cancelado = true;
    };
  }, [arquivo]);

  if (falhou) return <p className="text-base text-danger" role="alert">Não consegui carregar os valores.</p>;
  if (!valores) return <p className="text-base text-subtle">Carregando...</p>;
  return (
    <div className="rounded-2xl border border-line bg-card p-4">
      <ListaDeValores valores={valores} />
    </div>
  );
}

export function ResultadosExame({ idosoId }: { idosoId: string }) {
  const membership = useRole();
  const admin = !!membership?.admin;
  const daFamilia = admin || membership?.role === "familiar";
  const [exames, setExames] = useState<Exame[] | null>(null);
  // arquivo dos valores (ou do laudo resumido) -> o envio e o pedido de onde vieram
  const [envios, setEnvios] = useState<Record<string, { documento: string; pedido: string }>>({});
  const [aberto, setAberto] = useState<string | null>(null);
  const [corrigindoLaudo, setCorrigindoLaudo] = useState<string | null>(null);
  const [tudo, setTudo] = useState(false);
  const [versao, setVersao] = useState(0);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    const atualizar = () => setVersao((v) => v + 1);
    const eventos = ["focus", EVENTO_PEDIDOS, EVENTO_ENVIOS];
    for (const e of eventos) window.addEventListener(e, atualizar);
    return () => {
      for (const e of eventos) window.removeEventListener(e, atualizar);
    };
  }, []);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const supabase = createClient();
      const [{ data, error }, { data: ps }] = await Promise.all([
        supabase.from("exame").select(COLUNAS).eq("idoso_id", idosoId).is("deleted_at", null).order("data", { ascending: false }).limit(60),
        supabase
          .from("pedido_exame")
          .select("id, exame_arquivo, resultado_documento_id")
          .eq("idoso_id", idosoId)
          .eq("status", "concluido")
          .not("exame_arquivo", "is", null)
          .not("resultado_documento_id", "is", null),
      ]);
      if (cancelado) return;
      setErro(error ? "Não consegui carregar os resultados." : null);
      setEnvios(
        Object.fromEntries(
          (ps ?? []).map((p) => [p.exame_arquivo as string, { documento: p.resultado_documento_id as string, pedido: p.id as string }]),
        ),
      );
      setExames((data ?? []) as unknown as Exame[]);
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId, versao]);

  const visiveis = tudo ? exames : exames?.slice(0, PRIMEIROS);

  return (
    <section className="flex flex-col" aria-label="Resultados">
      <h2 className="pb-2 pt-2 text-lg font-semibold text-ink">Resultados</h2>
      {!!exames?.some((e) => !e.laudo) && (
        <Link href="/tendencias" className="mb-2 flex min-h-14 items-center gap-3 rounded-xl bg-panel px-3 text-base font-medium text-ink hover:opacity-90">
          <Icone nome="grafico" />
          <span className="flex-1">Ver como os valores mudaram</span>
          <Icone nome="seta" tamanho={20} />
        </Link>
      )}
      {erro && <p className="text-base text-danger" role="alert">{erro}</p>}
      {!exames && <p className="text-base text-subtle">Carregando...</p>}
      {exames && !erro && exames.length === 0 && <p className="text-base text-subtle">Nenhum resultado conferido ainda.</p>}

      {visiveis?.map((e) => {
        const s = selo(e);
        const esteAberto = aberto === e.id;
        const envio = e.arquivo_url ? envios[e.arquivo_url] : undefined;
        return (
          <div key={e.id} className="border-t border-line">
            <button
              type="button"
              aria-expanded={esteAberto}
              onClick={() => setAberto(esteAberto ? null : e.id)}
              className="flex min-h-16 w-full items-center justify-between gap-3 py-2 text-left hover:bg-panel"
            >
              <span className="min-w-0">
                <span className="block text-lg font-medium leading-tight text-ink">{e.tipo || "Exame"}</span>
                <span className="block text-sm text-subtle">
                  {[e.data ? dataCurta(e.data) : "", e.laboratorio].filter(Boolean).join(" · ")}
                </span>
              </span>
              {s && <span className={cn("shrink-0 rounded-full px-3 py-1 text-sm font-medium", COR_DO_SELO[s.tom])}>{s.texto}</span>}
            </button>
            {esteAberto && corrigindoLaudo === e.id && envio ? (
              <div className="pb-4">
                <EditorDoLaudo
                  idosoId={idosoId}
                  pedidoId={envio.pedido}
                  inicial={{
                    tipo: e.tipo ?? "",
                    data: e.data ? e.data.slice(0, 10) : "",
                    laboratorio: e.laboratorio ?? "",
                    achados: e.achados,
                    conclusao: e.conclusao ?? "",
                  }}
                  arquivo={null}
                  onFim={() => setCorrigindoLaudo(null)}
                  onCancelar={() => setCorrigindoLaudo(null)}
                />
              </div>
            ) : esteAberto && (
              <div className="flex flex-col gap-3 pb-4">
                {e.laudo ? <TextoDoLaudo laudo={e} /> : <ListaDeValores valores={e.exame_resultado} />}
                <BarraDeAcoes>
                  {e.arquivo_url && (
                    <Acao
                      icone="arquivo"
                      rotulo="Ver laudo"
                      onClick={async () => setErro(await abrirArquivo(createClient(), "exames", e.arquivo_url as string))}
                    />
                  )}
                  {admin &&
                    (e.laudo ? (
                      envio && <Acao icone="lapis" rotulo="Corrigir" onClick={() => setCorrigindoLaudo(e.id)} />
                    ) : (
                      <AcaoLink icone="lapis" rotulo="Corrigir" href={`/revisar?exame=${e.id}`} />
                    ))}
                  {/* Com o envio guardado, apaga-se o envio (leva os valores). Os antigos não têm envio. */}
                  {envio ? (
                    <ApagarEnvio documentoId={envio.documento} rotulo="Apagar" aparencia="barra" />
                  ) : (
                    daFamilia && <ApagarSemEnvio exameId={e.id} />
                  )}
                </BarraDeAcoes>
              </div>
            )}
          </div>
        );
      })}

      {exames && exames.length > PRIMEIROS && (
        <Button className="mt-1 h-12 text-base" onClick={() => setTudo((t) => !t)}>
          {tudo ? "Mostrar menos" : `Ver mais ${exames.length - PRIMEIROS}`}
        </Button>
      )}
    </section>
  );
}

/** Resultado lido antes de os envios ficarem ligados aos valores: sai só o exame. */
function ApagarSemEnvio({ exameId }: { exameId: string }) {
  const [perguntando, setPerguntando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function apagar() {
    setOcupado(true);
    const { error } = await createClient().from("exame").update({ deleted_at: new Date().toISOString() }).eq("id", exameId);
    setOcupado(false);
    if (error) setErro("Não consegui apagar. Tente de novo.");
    else window.dispatchEvent(new Event(EVENTO_PEDIDOS));
  }

  if (!perguntando) {
    return (
      <div className={CELULA}>
        <button type="button" onClick={() => setPerguntando(true)} className={segmento(true)}>
          <Icone nome="lixo" />
          Apagar
        </button>
      </div>
    );
  }
  return (
    <div className={`${LINHA_INTEIRA} flex flex-col gap-2 rounded-xl border-2 border-danger/60 p-3`}>
      <p className="text-base text-ink">Apagar este resultado? Os valores saem da linha do tempo e das tendências.</p>
      {erro && <p className="text-base text-danger" role="alert">{erro}</p>}
      <Button variant="primary" disabled={ocupado} onClick={() => setPerguntando(false)} className="h-12 text-base">
        Não, deixar como está
      </Button>
      <Button disabled={ocupado} onClick={apagar} className="h-12 border-danger! text-base text-danger!">
        Sim, apagar
      </Button>
    </div>
  );
}
