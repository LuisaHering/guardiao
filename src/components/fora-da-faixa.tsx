"use client";

// O quadro "Fora da faixa agora" e a linha compacta de um valor de exame. A Visão 360 e o
// "Acompanhamento" do painel usam estes mesmos (regra em lib/tendencia.ts).

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { carregarMedidas, type MedidaDeExame } from "@/lib/medidas";
import { fmt, posicaoNaFaixa, textoFaixa } from "@/lib/tendencia";
import { dataBR } from "@/lib/data-br";
import { cn } from "@/lib/cn";

export type Lidas = { medidas: MedidaDeExame[]; falhou: boolean };

/** null enquanto carrega. `quando` muda quando a tela se recarrega. Sem pessoa, não lê nada. */
export function useMedidas(idosoId: string | undefined, quando?: unknown): Lidas | null {
  const [lidas, setLidas] = useState<Lidas | null>(null);

  useEffect(() => {
    if (!idosoId) return;
    let cancelado = false;
    (async () => {
      const r = await carregarMedidas(createClient(), idosoId);
      if (!cancelado) setLidas(r);
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId, quando]);

  return lidas;
}

export const estaFora = (m: MedidaDeExame) => {
  const posicao = posicaoNaFaixa(m);
  return posicao === "acima" || posicao === "abaixo";
};

/** Uma linha por valor: nome à esquerda, valor à direita; a faixa só no que está fora. */
export function Valor({ m, data }: { m: MedidaDeExame; data?: boolean }) {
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

export function QuadroForaDaFaixa({ fora }: { fora: MedidaDeExame[] }) {
  return (
    <div className="rounded-lg border border-warn/60 px-3 pt-2">
      <p className="text-sm font-semibold text-warn">Fora da faixa agora</p>
      <ul>
        {fora.map((m) => (
          <Valor key={m.nome} m={m} data />
        ))}
      </ul>
    </div>
  );
}
