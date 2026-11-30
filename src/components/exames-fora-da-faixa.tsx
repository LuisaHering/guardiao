"use client";

// O que está fora da faixa do próprio laudo e continua valendo (regra em lib/tendencia.ts).

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Card } from "@/components/ui";
import { dataCurta, fmt, foraDaFaixaAgora, rotuloPosicao, type Medida } from "@/lib/tendencia";
import { carregarMedidas } from "@/lib/medidas";

export function ExamesForaDaFaixa({ idosoId }: { idosoId: string }) {
  const [fora, setFora] = useState<Medida[] | null>(null);
  const [falhou, setFalhou] = useState(false);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const lido = await carregarMedidas(createClient(), idosoId);
      if (cancelado) return;
      setFalhou(lido.falhou);
      setFora(foraDaFaixaAgora(lido.medidas));
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId]);

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-subtle">Exames fora da faixa do laudo</h2>
        <Link href="/tendencias" className="text-xs text-primary hover:underline">Ver tendências</Link>
      </div>
      {falhou ? (
        <p className="text-sm text-danger" role="alert">Não consegui carregar os exames. Confira a internet.</p>
      ) : !fora ? (
        <p className="text-sm text-subtle">Carregando...</p>
      ) : fora.length === 0 ? (
        <p className="text-sm text-subtle">Nenhum item fora da faixa impressa nos laudos.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {fora.map((f) => (
            <div key={f.nome} className="flex flex-col gap-0.5 border-t border-line pt-3 first:border-0 first:pt-0">
              <p className="text-sm font-medium text-ink">
                <span className="mr-1.5 text-warn" aria-hidden>◆</span>
                {f.nome}
              </p>
              <p className="text-xs text-subtle">
                {fmt(f.valor)} {f.unidade ?? ""} · {rotuloPosicao(f)} · {dataCurta(f.data)}
              </p>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
