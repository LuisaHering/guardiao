"use client";

// O que está esperando a pessoa da família. Só aparece quando há alguma coisa, e o que está
// aqui não se repete nas novidades.

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui";
import { carregarExclusoes } from "@/lib/apagar";
import { carregarLeituras } from "@/lib/leituras";
import { carregarRevisoes, EVENTO_REMEDIOS } from "@/lib/revisoes";
import { carregarPedidos, EVENTO_PEDIDOS_FAMILIA, type PedidoFamilia } from "@/lib/pedidos-familia";
import { COLUNAS_PEDIDO, EVENTO_PEDIDOS, textoFaltaMarcar, type PedidoExame } from "@/lib/pedidos-exame";
import { CartaoPedidoFamilia } from "@/components/pedidos-familia";
import { reabrirRevisoes } from "@/components/popup-revisao";
import { cn } from "@/lib/cn";

type Dados = {
  /** frases do que está no pop-up de revisão (só administrador) */
  revisoes: string[];
  remedios: string[];
  avisos: { id: string; titulo: string; texto: string; urgente: boolean }[];
  pedidos: PedidoFamilia[];
  nomes: Record<string, string>;
  eu: string;
  exames: PedidoExame[];
};

// Avisos que já têm o próprio cartão aqui.
const JA_MOSTRADOS = ["pedido_familia", "remedio_nao_diario", "remedio_pede_aprovacao", "pedido_de_exclusao", "leitura_papel"];

const MUDOU = { novo: "adicionou", alterar: "mudou", suspender: "suspendeu" } as const;
const LEU = { receita: "enviou uma receita", pedido_exame: "enviou um pedido de exame", resultado: "conferiu um resultado de exame" } as const;

function Cartao({ titulo, detalhe, urgente, children }: { titulo: string; detalhe?: React.ReactNode; urgente?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("flex items-center justify-between gap-3 border-l-4 bg-card px-3 py-3", urgente ? "border-danger" : "border-warn")}>
      <div className="min-w-0">
        <p className="text-base font-medium leading-snug text-ink">{titulo}</p>
        {detalhe && <div className={cn("text-sm", urgente ? "text-danger" : "text-subtle")}>{detalhe}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

const atalho = "inline-flex h-11 items-center rounded-lg border border-line bg-card px-4 text-sm font-medium text-ink hover:bg-panel";

export function PrecisaDeVoce({ idosoId, admin }: { idosoId: string; admin: boolean }) {
  const [dados, setDados] = useState<Dados | null>(null);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    const atualizar = () => setVersao((v) => v + 1);
    const eventos = ["focus", EVENTO_REMEDIOS, EVENTO_PEDIDOS, EVENTO_PEDIDOS_FAMILIA];
    for (const e of eventos) window.addEventListener(e, atualizar);
    return () => {
      for (const e of eventos) window.removeEventListener(e, atualizar);
    };
  }, []);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const supabase = createClient();
      const { data: auth } = await supabase.auth.getUser();
      const eu = auth.user?.id ?? "";
      const [exclusoes, leituras, revisoes, familia, { data: pendentes }, { data: avisos }, { data: exames }] =
        await Promise.all([
          admin ? carregarExclusoes(supabase, idosoId) : Promise.resolve([]),
          admin ? carregarLeituras(supabase, idosoId) : Promise.resolve([]),
          admin ? carregarRevisoes(supabase, idosoId) : Promise.resolve([]),
          carregarPedidos(supabase, idosoId),
          admin
            ? supabase.from("remedio_pendente").select("nome").eq("idoso_id", idosoId).eq("status", "esperando")
            : Promise.resolve({ data: [] }),
          supabase
            .from("alerta_destinatario")
            .select("id, texto, alerta:alerta_id(idoso_id, tipo, titulo, severidade)")
            .eq("usuario_id", eu)
            .is("lido_em", null)
            .limit(50),
          supabase
            .from("pedido_exame")
            .select(COLUNAS_PEDIDO)
            .eq("idoso_id", idosoId)
            .in("status", ["falta_marcar", "resultado_enviado"])
            .order("falta_desde"),
        ]);
      if (cancelado) return;

      // O que veio de uma foto é decidido junto com ela, não remédio por remédio.
      const cobertas = new Set(leituras.flatMap((l) => l.cobre));
      type Aviso = {
        id: string;
        texto: string | null;
        alerta: { idoso_id: string; tipo: string; titulo: string | null; severidade: string | null } | null;
      };
      setDados({
        eu,
        revisoes: [
          ...exclusoes.map((x) => `${x.quem} quer apagar "${x.nome}"`),
          ...leituras.map((l) => `${l.quem} ${LEU[l.tipo]}`),
          ...revisoes.filter((r) => !cobertas.has(r.chave)).map((r) => `${r.quem} ${MUDOU[r.tipo]} ${r.remedio.nome}`),
        ],
        remedios: (pendentes ?? []).map((p) => p.nome as string),
        avisos: ((avisos ?? []) as unknown as Aviso[])
          .filter(
            (a) =>
              a.alerta?.idoso_id === idosoId &&
              !JA_MOSTRADOS.includes(a.alerta.tipo) &&
              (a.alerta.severidade === "urgente" || a.alerta.tipo === "silencio_escalado"),
          )
          .map((a) => ({
            id: a.id,
            titulo: a.alerta!.titulo ?? "Aviso",
            texto: a.texto ?? "",
            urgente: a.alerta!.severidade === "urgente",
          })),
        // Só o que espera por mim: aberto e dirigido a mim, ou o que eu disse que resolvo.
        pedidos: (familia?.pedidos ?? []).filter(
          (p) =>
            p.autor_id !== eu &&
            ((p.status === "aberto" && (!p.destinatario_id || p.destinatario_id === eu)) ||
              (p.status === "assumido" && p.assumido_por === eu)),
        ),
        nomes: familia?.nomes ?? {},
        exames: (exames ?? []) as PedidoExame[],
      });
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId, admin, versao]);

  if (!dados) return null;

  // Um exame que já está num pedido de conferência não aparece duas vezes.
  const noPedido = new Set(dados.pedidos.map((p) => p.pedido_exame_id).filter(Boolean));
  const exames = dados.exames.filter((e) => !noPedido.has(e.id));
  const total = dados.revisoes.length + dados.remedios.length + dados.avisos.length + dados.pedidos.length + exames.length;
  if (total === 0) return null;

  return (
    <section className="flex flex-col gap-2" aria-label="Precisa de você">
      <h2 className="text-lg font-semibold text-ink">Precisa de você</h2>

      {dados.revisoes.length > 0 && (
        <Cartao
          titulo={dados.revisoes.length === 1 ? "1 coisa para você revisar" : `${dados.revisoes.length} coisas para você revisar`}
          detalhe={
            <>
              {dados.revisoes.slice(0, 3).map((r, i) => (
                <p key={i}>{r}</p>
              ))}
              {dados.revisoes.length > 3 && <p>e mais {dados.revisoes.length - 3}</p>}
            </>
          }
        >
          <Button className="h-11" onClick={reabrirRevisoes}>Revisar</Button>
        </Cartao>
      )}

      {dados.remedios.length > 0 && (
        <Cartao
          urgente
          titulo={dados.remedios.length === 1 ? "Remédio esperando a sua resposta" : "Remédios esperando a sua resposta"}
          detalhe={dados.remedios.join(", ")}
        >
          <Link href="/medicacao" className={atalho}>Ver</Link>
        </Cartao>
      )}

      {dados.avisos.map((a) => (
        <Cartao key={a.id} urgente={a.urgente} titulo={a.titulo} detalhe={a.texto}>
          <Link href="/alertas" className={atalho}>Ver</Link>
        </Cartao>
      ))}

      {[...dados.pedidos]
        .sort((a, b) => Number(b.urgente) - Number(a.urgente))
        .map((p) => (
          <CartaoPedidoFamilia key={p.id} pedido={p} nomes={dados.nomes} eu={dados.eu} semApagar />
        ))}

      {exames.map((e) => {
        const conferir = e.status === "resultado_enviado";
        const falta = conferir ? null : textoFaltaMarcar(e);
        return (
          <Cartao
            key={e.id}
            urgente={falta?.tom === "perigo"}
            titulo={conferir ? "Valores de um exame para conferir" : (falta?.texto ?? "")}
            detalhe={e.exames.join(", ")}
          >
            <Link href={`/pedidos?abrir=${e.id}`} className={atalho}>{conferir ? "Conferir" : "Abrir"}</Link>
          </Cartao>
        );
      })}
    </section>
  );
}
