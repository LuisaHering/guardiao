"use client";

// O resultado mais recente de cada item que está fora da faixa do próprio laudo.

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Card } from "@/components/ui";
import { dataCurta, fmt, posicaoNaFaixa, rotuloPosicao } from "@/lib/tendencia";

type ForaDaFaixa = { nome: string; texto: string; data: string };

type Linha = {
  valor: number;
  unidade: string | null;
  ref_min: number | null;
  ref_max: number | null;
  analito: { nome_canonico: string; fundido_em: string | null; idoso_id: string } | null;
  exame: { data: string | null; deleted_at: string | null } | null;
};

export function ExamesForaDaFaixa({ idosoId }: { idosoId: string }) {
  const [fora, setFora] = useState<ForaDaFaixa[] | null>(null);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const { data } = await createClient()
        .from("exame_resultado")
        .select(
          "valor, unidade, ref_min, ref_max, analito:analito_id(nome_canonico, fundido_em, idoso_id), exame:exame_id(data, deleted_at)",
        )
        .limit(500);
      if (cancelado) return;
      const ultimo = new Map<string, Linha & { data: string }>();
      for (const r of (data ?? []) as unknown as Linha[]) {
        if (!r.analito || r.analito.fundido_em || r.analito.idoso_id !== idosoId) continue;
        if (!r.exame?.data || r.exame.deleted_at) continue;
        const atual = ultimo.get(r.analito.nome_canonico);
        if (!atual || new Date(r.exame.data) > new Date(atual.data)) {
          ultimo.set(r.analito.nome_canonico, { ...r, data: r.exame.data });
        }
      }
      const lista: ForaDaFaixa[] = [];
      for (const [nome, r] of ultimo) {
        const alvo = { valor: Number(r.valor), refMin: r.ref_min, refMax: r.ref_max };
        const pos = posicaoNaFaixa(alvo);
        if (pos === "acima" || pos === "abaixo") {
          lista.push({ nome, texto: `${fmt(alvo.valor)} ${r.unidade ?? ""} · ${rotuloPosicao(alvo)}`, data: r.data });
        }
      }
      setFora(lista.slice(0, 5));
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
      {!fora ? (
        <p className="text-sm text-subtle">Carregando...</p>
      ) : fora.length === 0 ? (
        <p className="text-sm text-subtle">Nenhum resultado recente fora da faixa impressa nos laudos.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {fora.map((f) => (
            <div key={f.nome} className="flex flex-col gap-0.5 border-t border-line pt-3 first:border-0 first:pt-0">
              <p className="text-sm font-medium text-ink">
                <span className="mr-1.5 text-warn" aria-hidden>◆</span>
                {f.nome}
              </p>
              <p className="text-xs text-subtle">
                {f.texto} · {dataCurta(f.data)}
              </p>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
