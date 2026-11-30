"use client";

// "Saúde" na Visão 360. Os exames vêm primeiro: o que está fora da faixa à vista e o
// histórico por data guardado (valores do banco, sem texto da IA; regra em lib/tendencia.ts).
// Depois, o que a IA organizou sobre condições, alergias, sintomas e consultas.

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Recolhido } from "@/components/recolhido";
import { carregarMedidas, type MedidaDeExame } from "@/lib/medidas";
import { fmt, foraDaFaixaAgora, posicaoNaFaixa, textoFaixa } from "@/lib/tendencia";
import { dataBR } from "@/lib/data-br";
import { cn } from "@/lib/cn";

export type ItemDeSaude = { titulo: string; detalhe: string; fonte: string; data: string | null };

// exames, diário, humor e medicação têm lugar próprio: não se repetem a partir do texto da IA
const GRUPOS = [
  ["condicao", "Condições"],
  ["alergia", "Alergias"],
  ["sintoma", "Sintomas"],
  ["consulta", "Consultas"],
] as const;

const estaFora = (m: MedidaDeExame) => {
  const posicao = posicaoNaFaixa(m);
  return posicao === "acima" || posicao === "abaixo";
};

/** Uma linha por valor: nome à esquerda, valor à direita; a faixa só no que está fora. */
function Valor({ m, data }: { m: MedidaDeExame; data?: boolean }) {
  const fora = estaFora(m);
  const detalhe = [data && dataBR(m.data), fora && `faixa ${textoFaixa(m.refMin, m.refMax)}`].filter(Boolean).join(" · ");
  return (
    <li className="border-t border-line py-2 first:border-0">
      <p className={cn("flex items-baseline justify-between gap-3 text-base", fora ? "text-warn" : "text-ink")}>
        <span>
          {fora && <span className="mr-1.5" aria-hidden>◆</span>}
          {m.nome}
          {fora && <span className="sr-only">, {posicaoNaFaixa(m)} da faixa do laudo</span>}
        </span>
        <strong className="whitespace-nowrap">
          {fmt(m.valor)} {m.unidade ?? ""}
        </strong>
      </p>
      {detalhe && <p className="text-sm text-subtle">{detalhe}</p>}
    </li>
  );
}

function PorData({ medidas }: { medidas: MedidaDeExame[] }) {
  // um item por dia; no mesmo dia pode haver mais de um laudo
  const dias = new Map<string, Map<string, MedidaDeExame[]>>();
  for (const m of medidas) {
    const dia = dataBR(m.data);
    const laudos = dias.get(dia) ?? new Map<string, MedidaDeExame[]>();
    laudos.set(m.exameId, [...(laudos.get(m.exameId) ?? []), m]);
    dias.set(dia, laudos);
  }

  return (
    <div className="flex flex-col border-t border-line pl-3">
      {[...dias].map(([dia, laudos]) => {
        const todas = [...laudos.values()].flat();
        const fora = todas.filter(estaFora).length;
        return (
          <Recolhido
            key={dia}
            variante="linha"
            rotulo={
              <span className="flex flex-col py-1">
                {dia}
                <span className="text-sm font-normal text-subtle">
                  {todas.length} {todas.length === 1 ? "item" : "itens"} · {fora ? `${fora} fora da faixa` : "nenhum fora da faixa"}
                </span>
              </span>
            }
          >
            {[...laudos].map(([id, valores]) => (
              <div key={id}>
                <p className="text-sm text-subtle">{[valores[0].tipo || "Exame", valores[0].laboratorio].filter(Boolean).join(" · ")}</p>
                <ul>
                  {valores.map((m, i) => (
                    <Valor key={i} m={m} />
                  ))}
                </ul>
              </div>
            ))}
          </Recolhido>
        );
      })}
      <Link href="/pedidos" className="inline-flex min-h-11 w-fit items-center text-sm font-medium text-primary underline underline-offset-4">
        Abrir Exames
      </Link>
    </div>
  );
}

function Exames({ idosoId }: { idosoId: string }) {
  const [lido, setLido] = useState<{ medidas: MedidaDeExame[]; falhou: boolean } | null>(null);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const r = await carregarMedidas(createClient(), idosoId);
      if (!cancelado) setLido(r);
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId]);

  if (!lido) return <p className="text-sm text-subtle">Carregando...</p>;
  if (lido.falhou) return <p className="text-sm text-danger" role="alert">Não consegui carregar os exames. Confira a internet.</p>;
  if (!lido.medidas.length) return <p className="text-sm text-subtle">Nenhum resultado conferido ainda.</p>;

  const fora = foraDaFaixaAgora(lido.medidas);
  return (
    <div className="flex flex-col gap-1">
      {fora.length > 0 ? (
        <div className="rounded-lg border border-warn/60 px-3 pt-2">
          <p className="text-sm font-semibold text-warn">Fora da faixa agora</p>
          <ul>
            {fora.map((m) => (
              <Valor key={m.nome} m={m} data />
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-subtle">Nenhum item fora da faixa agora.</p>
      )}
      <Recolhido variante="texto" rotulo="Ver todos os exames, por data">
        <PorData medidas={lido.medidas} />
      </Recolhido>
    </div>
  );
}

const Grupo = ({ nome, children }: { nome: string; children: React.ReactNode }) => (
  <section className="flex flex-col gap-2 pt-2">
    <h3 className="text-sm font-semibold text-subtle">{nome}</h3>
    {children}
  </section>
);

export function SaudeVisao({ idosoId, itens }: { idosoId: string; itens: ItemDeSaude[] }) {
  return (
    <>
      <Grupo nome="Exames">
        <Exames idosoId={idosoId} />
      </Grupo>
      {GRUPOS.map(([fonte, nome]) => {
        const doGrupo = itens.filter((i) => i.fonte === fonte);
        if (!doGrupo.length) return null;
        return (
          <Grupo key={fonte} nome={nome}>
            {doGrupo.map((item, i) => (
              <div key={i}>
                <p className="text-base text-ink">
                  {item.titulo}
                  {item.data ? ` · ${dataBR(item.data)}` : ""}
                </p>
                <p className="text-sm text-subtle">{item.detalhe}</p>
              </div>
            ))}
          </Grupo>
        );
      })}
    </>
  );
}
