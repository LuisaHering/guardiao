"use client";

// Todos os exames feitos, separados por data, na Visão 360. Os valores vêm do banco e usam a
// mesma lista da tela de Exames, com o que está fora da faixa em destaque.

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { COLUNAS_EXAME, ListaDeValores, type ExameComValores } from "@/components/resultados-exame";
import { dataBR } from "@/lib/data-br";

export function ExamesPorData({ idosoId }: { idosoId: string }) {
  const [exames, setExames] = useState<ExameComValores[] | null>(null);
  const [falhou, setFalhou] = useState(false);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const { data, error } = await createClient()
        .from("exame")
        .select(COLUNAS_EXAME)
        .eq("idoso_id", idosoId)
        .is("deleted_at", null)
        .order("data", { ascending: false })
        .limit(60);
      if (cancelado) return;
      setFalhou(!!error);
      setExames((data ?? []) as unknown as ExameComValores[]);
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId]);

  if (falhou) return <p className="text-sm text-danger" role="alert">Não consegui carregar os exames. Confira a internet.</p>;
  if (!exames) return <p className="text-sm text-subtle">Carregando...</p>;
  if (!exames.length) return <p className="text-sm text-subtle">Nenhum resultado conferido ainda.</p>;

  // um título por dia; no mesmo dia pode haver mais de um laudo
  const porDia = new Map<string, ExameComValores[]>();
  for (const e of exames) {
    const dia = e.data ? dataBR(e.data) : "Sem data";
    porDia.set(dia, [...(porDia.get(dia) ?? []), e]);
  }

  return (
    <>
      {[...porDia].map(([dia, doDia]) => (
        <div key={dia} className="flex flex-col gap-2 border-t border-line pt-3 first:border-0 first:pt-0">
          <h3 className="text-base font-semibold text-ink">{dia}</h3>
          {doDia.map((e) => (
            <div key={e.id} className="flex flex-col gap-1">
              <p className="text-sm text-subtle">{[e.tipo || "Exame", e.laboratorio].filter(Boolean).join(" · ")}</p>
              <ListaDeValores valores={e.exame_resultado} />
            </div>
          ))}
        </div>
      ))}
      <Link href="/pedidos" className="inline-flex min-h-9 w-fit items-center text-sm font-medium text-primary underline underline-offset-4">
        Abrir Exames
      </Link>
    </>
  );
}
