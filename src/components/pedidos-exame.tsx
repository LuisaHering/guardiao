"use client";

// Os pedidos de exame, para quem cuida e para a família: o que falta marcar fica em
// vermelho; cada pedido mostra só os botões que fazem sentido na situação dele.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useRole } from "@/lib/role-context";
import { Button, Input } from "@/components/ui";
import { ConferirPapel } from "@/components/conferir-papel";
import { AVISO_PLANO_GRATIS, NOME_PROVEDOR } from "@/lib/ai/nome-provedor";
import { enviarPapel } from "@/lib/documentos";
import { EnviarResultado, EscolherArquivoDoResultado } from "@/components/enviar-resultado";
import { QuemConfere } from "@/components/conferir-valores";
import { ValoresDoExame } from "@/components/resultados-exame";
import { ResumoDoLaudo } from "@/components/resumo-laudo";
import { PapelAMao, VerPapel } from "@/components/ver-papel";
import { ApagarEnvio } from "@/components/apagar-envio";
import { Acao, BarraDeAcoes } from "@/components/barra-de-acoes";
import { hojeBR, somarDias } from "@/lib/medicacao";
import {
  COLUNAS_PEDIDO,
  encerrarExame,
  enviadoEm,
  enviarResultado,
  EVENTO_PEDIDOS,
  exameFeito,
  marcarExame,
  marcarLaudo,
  ordenarPedidos,
  situacao,
  type PedidoExame,
  type Tom,
} from "@/lib/pedidos-exame";
import { cn } from "@/lib/cn";

const COR: Record<Tom, string> = {
  perigo: "text-danger",
  alerta: "text-warn",
  normal: "text-subtle",
  feito: "text-success",
};

/** `depois`: o que aparece abaixo da lista. Dentro de um pedido, só o pedido. */
export function PedidosExame({
  idosoId,
  titulo,
  depois,
}: {
  idosoId: string;
  titulo: string;
  depois?: React.ReactNode;
}) {
  const supabase = createClient();
  const membership = useRole();
  const admin = !!membership?.admin;
  const [pedidos, setPedidos] = useState<PedidoExame[] | null>(null);
  // "?abrir=": vindo de "Para resolver", o pedido já abre.
  const [aberto, setAberto] = useState<string | null>(useSearchParams().get("abrir"));
  const daFamilia = admin || membership?.role === "familiar";
  const [escolhendo, setEscolhendo] = useState(false);
  const [colocando, setColocando] = useState<"pedido" | "resultado" | "mao" | null>(null);
  const [versao, setVersao] = useState(0);
  const [falha, setFalha] = useState<string | null>(null);

  useEffect(() => {
    const atualizar = () => setVersao((v) => v + 1);
    window.addEventListener(EVENTO_PEDIDOS, atualizar);
    window.addEventListener("focus", atualizar);
    return () => {
      window.removeEventListener(EVENTO_PEDIDOS, atualizar);
      window.removeEventListener("focus", atualizar);
    };
  }, []);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const { data, error } = await supabase
        .from("pedido_exame")
        .select(COLUNAS_PEDIDO)
        .eq("idoso_id", idosoId)
        .neq("status", "cancelado")
        .order("created_at", { ascending: false })
        .limit(60);
      if (cancelado) return;
      setFalha(error ? "Não consegui carregar os exames. Confira a internet." : null);
      setPedidos(ordenarPedidos((data ?? []) as unknown as PedidoExame[]));
    })();
    return () => {
      cancelado = true;
    };
  }, [supabase, idosoId, versao]);

  if (colocando) {
    const fechar = () => {
      setColocando(null);
      setEscolhendo(false);
      setVersao((v) => v + 1);
    };
    return (
      <div className="flex flex-col gap-3 rounded-2xl border-2 border-line bg-card p-4">
        <button
          type="button"
          onClick={() => (colocando === "mao" ? setColocando("pedido") : fechar())}
          className="-ml-2 inline-flex h-11 w-fit items-center gap-2 rounded-lg px-2 text-base font-medium text-ink hover:bg-panel"
        >
          <span aria-hidden>←</span> Voltar
        </button>
        {colocando === "pedido" && (
          <NovoPedidoDeExame idosoId={idosoId} onFim={fechar} onEscrever={admin ? () => setColocando("mao") : undefined} />
        )}
        {colocando === "mao" && <Anotar idosoId={idosoId} noQuadro onFim={fechar} />}
        {colocando === "resultado" && (
          <>
            <h1 className="text-2xl font-bold text-ink">Resultado de exame</h1>
            <EnviarResultado idosoId={idosoId} noQuadro onFim={fechar} />
          </>
        )}
      </div>
    );
  }

  if (!pedidos) return <p className="text-base text-subtle">Carregando...</p>;

  const escolhido = pedidos.find((p) => p.id === aberto);
  if (escolhido) {
    return <Detalhe key={escolhido.id} idosoId={idosoId} pedido={escolhido} admin={admin} onVoltar={() => setAberto(null)} />;
  }

  const abertos = pedidos.filter((p) => p.status !== "concluido");
  // O que tem valores, ou um laudo já resumido, aparece em "Resultados": repetir aqui confundia.
  const concluidos = pedidos.filter((p) => p.status === "concluido" && !p.exame_arquivo);

  const linha = (p: PedidoExame) => {
    const st = situacao(p);
    const conferir = daFamilia && p.status === "resultado_enviado";
    return (
      <div
        key={p.id}
        className={cn(
          "flex items-center gap-2 rounded-r-xl border-l-4 pr-2",
          st.tom === "perigo" ? "border-danger bg-danger/10" : st.tom === "alerta" ? "border-warn bg-card" : "border-line bg-card",
        )}
      >
        <button type="button" onClick={() => setAberto(p.id)} className="flex min-h-[72px] min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left">
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-semibold leading-tight text-ink">{p.exames.join(", ")}</span>
            <span className={cn("block text-base font-medium", COR[st.tom])}>{st.texto}</span>
            {enviadoEm(p) && <span className="block text-sm text-subtle">{enviadoEm(p)}</span>}
          </span>
          {!conferir && <span className="text-2xl text-subtle" aria-hidden>›</span>}
        </button>
        {conferir && (
          <Link
            href={`/exames?documento=${p.resultado_documento_id}&pedido=${p.id}`}
            className="inline-flex h-11 shrink-0 items-center rounded-lg border border-line bg-card px-4 text-base font-medium text-ink hover:bg-panel"
          >
            Conferir
          </Link>
        )}
      </div>
    );
  };

  const opcao = (qual: "pedido" | "resultado", titulo: string, explica: string) => (
    <button
      type="button"
      onClick={() => setColocando(qual)}
      className="flex min-h-16 w-full flex-col justify-center border-t border-line px-4 py-2 text-left first:border-0 hover:bg-panel"
    >
      <span className="text-lg font-semibold text-ink">{titulo}</span>
      <span className="text-sm text-subtle">{explica}</span>
    </button>
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-ink">{titulo}</h1>
        <Button aria-expanded={escolhendo} onClick={() => setEscolhendo((a) => !a)} className="h-11 border-primary! text-base text-primary!">
          <span aria-hidden>+</span> Adicionar
        </Button>
      </div>
      {escolhendo && (
        <div className="overflow-hidden rounded-xl border border-line bg-card">
          {opcao("pedido", "Pedido de exame", "o papel que o médico deu")}
          {opcao("resultado", "Resultado de exame", "o laudo, em foto ou PDF")}
        </div>
      )}
      {falha && <p className="text-base text-danger" role="alert">{falha}</p>}
      <h2 className="pt-1 text-lg font-semibold text-ink">Em andamento</h2>
      {!falha && abertos.length === 0 && <p className="text-base text-subtle">Nenhum exame esperando.</p>}
      {abertos.map(linha)}

      {concluidos.length > 0 && (
        <details>
          <summary className="cursor-pointer py-2 text-base font-medium text-subtle">Laudos e outros concluídos ({concluidos.length})</summary>
          <div className="mt-2 flex flex-col gap-3">{concluidos.map(linha)}</div>
        </details>
      )}
      {depois}
    </div>
  );
}

/** O pedido que o médico deu: foto ou arquivo. Quem não tem o papel (administrador) escreve. */
function NovoPedidoDeExame({ idosoId, onFim, onEscrever }: { idosoId: string; onFim: () => void; onEscrever?: () => void }) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviado, setEnviado] = useState<{ id: string; arquivo: File } | null>(null);

  async function escolher(arquivo: File) {
    setEnviando(true);
    setErro(null);
    const r = await enviarPapel(createClient(), idosoId, arquivo, "pedido_exame");
    setEnviando(false);
    if ("erro" in r) setErro(r.erro);
    else setEnviado({ id: r.id, arquivo });
  }

  if (enviado) {
    return <ConferirPapel idosoId={idosoId} documentoId={enviado.id} arquivo={enviado.arquivo} envio="pedido_exame" onFim={onFim} />;
  }

  const botao = (rotulo: string, camera: boolean) => (
    <label
      className={cn(
        "flex min-h-16 cursor-pointer items-center justify-center rounded-lg px-4 text-center text-lg font-semibold",
        camera ? "bg-primary text-white" : "border-2 border-line bg-card text-ink",
        enviando && "pointer-events-none opacity-60",
      )}
    >
      {rotulo}
      <input
        type="file"
        accept={camera ? "image/*" : "image/*,application/pdf"}
        {...(camera ? { capture: "environment" as const } : {})}
        className="sr-only"
        disabled={enviando}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) escolher(f);
        }}
      />
    </label>
  );

  return (
    <>
      <h1 className="text-2xl font-bold text-ink">Pedido de exame</h1>
      {enviando && <p className="text-lg font-semibold text-ink" role="status">Enviando...</p>}
      {botao("Tirar foto do pedido", true)}
      {botao("Escolher PDF ou foto do celular", false)}
      {erro && <p className="text-base text-danger" role="alert">{erro}</p>}
      <p className="text-sm text-subtle">
        O pedido é lido pela {NOME_PROVEDOR}, e você confere antes de valer.{AVISO_PLANO_GRATIS}
      </p>
      {onEscrever && (
        <button type="button" disabled={enviando} onClick={onEscrever} className="self-center py-2 text-base text-subtle underline underline-offset-4 hover:text-ink">
          Não tenho o papel, quero escrever
        </button>
      )}
    </>
  );
}

const ETAPAS = ["Marcar", "Fazer", "Resultado", "Conferir"];

const etapaDe: Record<PedidoExame["status"], number> = {
  falta_marcar: 0,
  marcado: 1,
  feito: 2,
  resultado_enviado: 3,
  concluido: 4,
  cancelado: 4,
};

const CHIP: Record<Tom, string> = {
  perigo: "bg-danger/15 text-danger",
  alerta: "bg-warn/15 text-warn",
  normal: "bg-primary-soft text-primary",
  feito: "bg-success/15 text-success",
};

/** Em que ponto o exame está. */
function Etapas({ atual }: { atual: number }) {
  return (
    <ol className="grid grid-cols-4 gap-1.5" aria-label="Etapas do exame">
      {ETAPAS.map((nome, i) => (
        <li key={nome} aria-current={i === atual ? "step" : undefined} className="flex flex-col gap-1 text-center">
          <span
            className={cn(
              "h-2 rounded-full",
              // conferir é a pendência que mais passa despercebida: fica em amarelo
              i < atual ? "bg-success" : i !== atual ? "bg-subtle/30" : i === ETAPAS.length - 1 ? "bg-warn" : "bg-primary",
            )}
          />
          <span className={cn("text-sm", i === atual ? "font-semibold text-ink" : "text-subtle")}>
            {i < atual ? "✓ " : ""}
            {nome}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Um arquivo já guardado, aberto dentro do aplicativo. */
function ArquivoGuardado({ documentoId, rotulo }: { documentoId: string; rotulo: string }) {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [falhou, setFalhou] = useState(false);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const supabase = createClient();
      const { data: d } = await supabase.from("documento").select("arquivo_url, tipo").eq("id", documentoId).maybeSingle();
      const { data: conteudo } = d
        ? await supabase.storage.from("documentos").download(d.arquivo_url as string)
        : { data: null };
      if (cancelado) return;
      if (!d || !conteudo) {
        setFalhou(true);
        return;
      }
      setArquivo(new File([conteudo], "arquivo", { type: (d.tipo as string) || conteudo.type }));
    })();
    return () => {
      cancelado = true;
    };
  }, [documentoId]);

  if (falhou) return <p className="text-base text-subtle">Não consegui abrir o arquivo agora.</p>;
  return (
    <PapelAMao arquivo={arquivo}>
      <VerPapel rotulo={rotulo} />
    </PapelAMao>
  );
}

const discreto = "self-center py-2 text-base text-subtle underline underline-offset-4 hover:text-ink disabled:opacity-50";

function Detalhe({ idosoId, pedido, admin, onVoltar }: { idosoId: string; pedido: PedidoExame; admin: boolean; onVoltar: () => void }) {
  const supabase = createClient();
  const [marcando, setMarcando] = useState(false);
  const [mandando, setMandando] = useState(false);
  const [conferindo, setConferindo] = useState(false);
  const papel = useRole()?.role;
  const soCuida = papel === "cuidador" && !admin;
  const daFamilia = admin || papel === "familiar";
  const [confirmandoLaudo, setConfirmandoLaudo] = useState(false);
  const [vendoValores, setVendoValores] = useState(false);
  // quem já foi chamado para conferir (para não pedir duas vezes)
  const [chamado, setChamado] = useState<string | null>(null);
  const [cancelando, setCancelando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!soCuida || pedido.status !== "resultado_enviado") return;
    let cancelado = false;
    (async () => {
      const cliente = createClient();
      const { data } = await cliente
        .from("pedido_familia")
        .select("destinatario_id")
        .eq("pedido_exame_id", pedido.id)
        .in("status", ["aberto", "assumido"])
        .maybeSingle();
      if (!data) {
        if (!cancelado) setChamado(null);
        return;
      }
      const { data: u } = data.destinatario_id
        ? await cliente.from("usuario").select("nome").eq("id", data.destinatario_id as string).maybeSingle()
        : { data: null };
      if (!cancelado) setChamado((u?.nome as string) || "a família toda");
    })();
    return () => {
      cancelado = true;
    };
  }, [soCuida, pedido.id, pedido.status, conferindo]);

  async function fazer(acao: () => Promise<{ erro: string } | string | null>) {
    setOcupado(true);
    setErro(null);
    const r = await acao();
    setOcupado(false);
    setErro(typeof r === "string" ? r : r?.erro ?? null);
    return !r;
  }

  if (conferindo) {
    return <QuemConfere idosoId={idosoId} pedidoId={pedido.id} onFim={() => setConferindo(false)} />;
  }

  const s = situacao(pedido);
  const antesDeFazer = pedido.status === "falta_marcar" || pedido.status === "marcado";
  const pergunta = "text-xl font-bold text-ink";
  const principal = "h-16 text-xl";
  const segundo = "h-14 text-lg";
  const enviarArquivo = (
    <EscolherArquivoDoResultado
      ocupado={ocupado}
      onEscolher={(arquivo) =>
        fazer(async () => {
          const r = await enviarResultado(supabase, idosoId, pedido.id, arquivo);
          if ("erro" in r) return r.erro;
          if (soCuida) setConferindo(true);
          return null;
        })
      }
    />
  );

  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={onVoltar} className="inline-flex h-11 w-fit items-center gap-2 rounded-lg border border-line bg-card px-4 text-base font-medium text-ink hover:bg-panel">
        <span aria-hidden>←</span> Voltar
      </button>
      <div>
        <h1 className="text-3xl font-bold leading-tight text-ink">{pedido.exames.join(", ")}</h1>
        {pedido.laboratorio && <p className="text-base text-subtle">{pedido.laboratorio}</p>}
        {enviadoEm(pedido) && <p className="text-base text-subtle">{enviadoEm(pedido)}</p>}
      </div>
      <Etapas atual={etapaDe[pedido.status]} />
      <p className={cn("w-fit rounded-full px-4 py-1.5 text-base font-semibold", CHIP[s.tom])}>{s.texto}</p>
      {erro && <p className="text-base text-danger" role="alert">{erro}</p>}

      {/* Uma pergunta por vez, com os botões dela. */}
      <div className="flex flex-col gap-3">
        {marcando ? (
          <Marcar
            pedido={pedido}
            ocupado={ocupado}
            onCancelar={() => setMarcando(false)}
            // Quem está marcando agora pode não saber o dia; depois, o que falta é justamente ele.
            podeSemDia={pedido.status === "falta_marcar"}
            onGuardar={async (dia, hora, lab) => {
              if (await fazer(() => marcarExame(supabase, pedido.id, dia, hora, lab))) setMarcando(false);
            }}
          />
        ) : mandando && antesDeFazer ? (
          <>
            {enviarArquivo}
            <button type="button" disabled={ocupado} onClick={() => setMandando(false)} className={discreto}>Voltar sem enviar</button>
          </>
        ) : pedido.status === "falta_marcar" ? (
          <>
            <p className={pergunta}>Já marcou este exame?</p>
            <Button variant="primary" disabled={ocupado} onClick={() => setMarcando(true)} className={principal}>Sim, já marquei</Button>
          </>
        ) : pedido.status === "marcado" ? (
          <>
            <p className={pergunta}>Já fez o exame?</p>
            <Button variant="primary" disabled={ocupado} onClick={() => fazer(() => exameFeito(supabase, pedido.id))} className={principal}>
              Sim, já fiz
            </Button>
          </>
        ) : pedido.status === "feito" ? (
          enviarArquivo
        ) : null}

        {!marcando && !mandando && antesDeFazer && (
          <Button disabled={ocupado} onClick={() => setMandando(true)} className="h-16 gap-3 border-2 border-primary! text-xl">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M12 15V3" />
              <path d="m7 8 5-5 5 5" />
              <path d="M5 21h14" />
            </svg>
            Já tenho o resultado
          </Button>
        )}

        {soCuida && pedido.status === "resultado_enviado" &&
          (chamado ? (
            <p className="rounded-2xl bg-panel p-4 text-lg text-ink">Você pediu para {chamado} conferir os valores.</p>
          ) : (
            <Button variant="primary" onClick={() => setConferindo(true)} className={principal}>Conferir os valores</Button>
          ))}

        {daFamilia && pedido.status === "resultado_enviado" &&
          (confirmandoLaudo ? (
            <div className="flex flex-col gap-3 rounded-2xl border-2 border-line bg-card p-4">
              <p className={pergunta}>Olhe o arquivo. Ele não tem nenhum número para guardar?</p>
              <Button
                variant="primary"
                disabled={ocupado}
                onClick={() => fazer(() => marcarLaudo(supabase, pedido.id))}
                className={segundo}
              >
                Sim, é um laudo
              </Button>
              <Button disabled={ocupado} onClick={() => setConfirmandoLaudo(false)} className="h-12 text-base">Voltar</Button>
            </div>
          ) : (
            <>
              <Link
                href={`/exames?documento=${pedido.resultado_documento_id}&pedido=${pedido.id}`}
                className="flex min-h-16 items-center justify-center rounded-lg bg-primary text-xl font-medium text-white"
              >
                Conferir os valores
              </Link>
              <Button disabled={ocupado} onClick={() => setConfirmandoLaudo(true)} className={segundo}>
                É um laudo, não tem números
              </Button>
            </>
          ))}

        {pedido.status === "concluido" && !pedido.laudo && pedido.exame_arquivo &&
          (vendoValores ? (
            <ValoresDoExame arquivo={pedido.exame_arquivo} />
          ) : (
            <Button variant="primary" onClick={() => setVendoValores(true)} className={principal}>Ver os valores</Button>
          ))}

        {pedido.status === "concluido" && pedido.laudo && (
          <ResumoDoLaudo
            idosoId={idosoId}
            pedido={pedido}
            admin={admin}
            daFamilia={daFamilia}
            verLaudo={
              pedido.resultado_documento_id ? (
                <ArquivoGuardado key={`laudo-${pedido.resultado_documento_id}`} documentoId={pedido.resultado_documento_id} rotulo="Abrir o laudo" />
              ) : undefined
            }
          />
        )}
      </div>

      {!marcando && antesDeFazer && (
        <div className="rounded-2xl bg-panel p-4">
          <p className="text-lg font-semibold text-ink">
            {pedido.preparo ? `Preparo: ${pedido.preparo}` : "O papel não fala de preparo. Confirme com o laboratório."}
          </p>
          <p className="mt-2 text-base text-subtle">Levar no dia: o pedido, a carteirinha do plano e o RG.</p>
        </div>
      )}

      {!marcando && pedido.resultado_documento_id && (
        <ArquivoGuardado key={pedido.resultado_documento_id} documentoId={pedido.resultado_documento_id} rotulo="Abrir o resultado" />
      )}
      {!marcando && pedido.documento_id && (
        <ArquivoGuardado key={pedido.documento_id} documentoId={pedido.documento_id} rotulo="Abrir o pedido" />
      )}
      {!marcando && !mandando && (
        <BarraDeAcoes>
          {pedido.status === "marcado" && (
            <Acao icone="calendario" rotulo={pedido.dia ? "Mudar o dia" : "Dizer o dia"} disabled={ocupado} onClick={() => setMarcando(true)} />
          )}
          {pedido.resultado_documento_id && (
            <ApagarEnvio
              key={`apagar-${pedido.resultado_documento_id}`}
              documentoId={pedido.resultado_documento_id}
              rotulo="Apagar resultado"
              aparencia="barra"
            />
          )}
          {pedido.documento_id && (
            <ApagarEnvio
              key={`apagar-${pedido.documento_id}`}
              documentoId={pedido.documento_id}
              rotulo="Apagar pedido"
              aparencia="barra"
            />
          )}
          {admin && pedido.status !== "concluido" && !cancelando && (
            <Acao icone="cancelar" rotulo="Cancelar pedido" perigo disabled={ocupado} onClick={() => setCancelando(true)} />
          )}
        </BarraDeAcoes>
      )}

      {cancelando && (
        <div className="flex flex-col gap-2 rounded-xl border border-danger/50 p-3">
          <p className="text-base text-ink">O pedido sai da lista, junto com a tarefa e o lembrete. Quem cuida é avisado.</p>
          <div className="grid grid-cols-2 gap-2">
            <Button
              disabled={ocupado}
              className="h-12 text-danger"
              onClick={async () => {
                if (await fazer(() => encerrarExame(supabase, pedido.id, true))) onVoltar();
              }}
            >
              Sim, cancelar
            </Button>
            <Button onClick={() => setCancelando(false)} className="h-12">Voltar</Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function Marcar({
  pedido,
  pergunta = "Quando é o exame?",
  rotuloLocal = "Laboratório (se souber)",
  ocupado,
  podeSemDia,
  onGuardar,
  onCancelar,
}: {
  pedido: Pick<PedidoExame, "dia" | "hora" | "laboratorio">;
  pergunta?: string;
  rotuloLocal?: string;
  ocupado: boolean;
  podeSemDia: boolean;
  /** dia null = marcado, sem saber o dia */
  onGuardar: (dia: string | null, hora: string, lab: string) => void;
  onCancelar: () => void;
}) {
  const [dia, setDia] = useState(pedido.dia ?? "");
  const [hora, setHora] = useState(pedido.hora ?? "");
  const [lab, setLab] = useState(pedido.laboratorio ?? "");
  const hoje = hojeBR();
  const amanha = somarDias(hoje, 1);
  const formulario = useRef<HTMLDivElement>(null);
  // A tela vai até o formulário, para o botão de guardar não ficar escondido.
  useEffect(() => {
    formulario.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);
  const passado = !!dia && dia < hoje;
  // A hora sozinha se perderia: sem o dia não há tarefa nem lembrete.
  const horaSemDia = !dia && !!hora;
  const valido = !passado && !horaSemDia && (!!dia || podeSemDia);
  return (
    <div ref={formulario} className="flex scroll-mt-16 flex-col gap-3">
      <p className="text-xl font-bold text-ink">{pergunta}</p>
      {podeSemDia && <p className="text-base text-subtle">Se você não souber, pode guardar sem preencher.</p>}
      <button
        type="button"
        aria-pressed={dia === amanha}
        onClick={() => setDia(amanha)}
        className={cn("min-h-14 rounded-xl border-2 text-lg font-semibold", dia === amanha ? "border-primary bg-primary-soft text-primary" : "border-line bg-card text-ink")}
      >
        Amanhã, {amanha.split("-").reverse().slice(0, 2).join("/")}
      </button>
      <label className="flex flex-col gap-1 text-base text-subtle">
        {podeSemDia ? "Ou escolha o dia (se souber)" : "Ou escolha o dia"}
        <Input type="date" min={hoje} value={dia} onChange={(e) => setDia(e.target.value)} className="h-14 text-lg" />
      </label>
      <label className="flex flex-col gap-1 text-base text-subtle">
        Hora (se souber)
        <Input type="time" value={hora} onChange={(e) => setHora(e.target.value)} className="h-14 text-lg" />
      </label>
      <label className="flex flex-col gap-1 text-base text-subtle">
        {rotuloLocal}
        <Input value={lab} maxLength={120} onChange={(e) => setLab(e.target.value)} className="h-14 text-lg" />
      </label>
      {passado && <p className="text-base text-danger" role="alert">Esse dia já passou. Escolha outro.</p>}
      {horaSemDia && <p className="text-base text-warn" role="alert">Para guardar a hora, escolha também o dia.</p>}
      <Button variant="primary" disabled={ocupado || !valido} onClick={() => onGuardar(dia || null, hora, lab.trim())} className="h-16 text-xl">
        {!dia && podeSemDia ? "Guardar sem o dia" : "Guardar"}
      </Button>
      <button type="button" onClick={onCancelar} className={discreto}>Voltar sem guardar</button>
    </div>
  );
}

export function Anotar({ idosoId, noQuadro, onFim }: { idosoId: string; noQuadro?: boolean; onFim: () => void }) {
  const [exames, setExames] = useState("");
  const [preparo, setPreparo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function guardar() {
    setOcupado(true);
    const { error } = await createClient().rpc("anotar_pedido_exame", {
      p_idoso: idosoId,
      p_exames: exames.split("\n"),
      p_preparo: preparo,
    });
    setOcupado(false);
    if (error) {
      setErro("Não consegui anotar. Escreva ao menos um exame.");
      return;
    }
    window.dispatchEvent(new Event(EVENTO_PEDIDOS));
    onFim();
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xl font-bold text-ink">Quais exames o médico pediu?</p>
      <label className="flex flex-col gap-1 text-sm text-subtle">
        Um por linha
        <textarea value={exames} onChange={(e) => setExames(e.target.value)} rows={3} className="rounded-lg border border-line bg-card p-3 text-base text-ink" />
      </label>
      <label className="flex flex-col gap-1 text-sm text-subtle">
        Preparo escrito no pedido (opcional)
        <Input value={preparo} maxLength={1000} onChange={(e) => setPreparo(e.target.value)} />
      </label>
      {erro && <p className="text-sm text-danger" role="alert">{erro}</p>}
      <div className="flex gap-2">
        <Button variant="primary" disabled={ocupado || !exames.trim()} onClick={guardar}>Guardar</Button>
        {!noQuadro && <Button variant="ghost" onClick={onFim}>Cancelar</Button>}
      </div>
    </div>
  );
}
