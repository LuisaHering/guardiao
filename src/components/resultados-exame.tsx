"use client";

// Resultados já conferidos: valores e laudo. A família tem o caminho para ler, corrigir e unir.

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui";
import { abrirArquivo } from "@/lib/documentos";
import { dataCurta, fmt, posicaoNaFaixa, rotuloPosicao } from "@/lib/tendencia";

type Exame = {
  id: string;
  tipo: string | null;
  laboratorio: string | null;
  data: string | null;
  arquivo_url: string | null;
  exame_resultado: {
    valor: number | null;
    unidade: string | null;
    ref_min: number | null;
    ref_max: number | null;
    analito: { nome_canonico: string } | null;
  }[];
};

const COLUNAS =
  "id, tipo, laboratorio, data, arquivo_url, exame_resultado(valor, unidade, ref_min, ref_max, analito:analito_id(nome_canonico))";

function ListaDeValores({ valores }: { valores: Exame["exame_resultado"] }) {
  return (
    <ul className="flex flex-col gap-2">
      {valores.map((r, i) => {
        if (r.valor === null) return null;
        const alvo = { valor: Number(r.valor), refMin: r.ref_min, refMax: r.ref_max };
        const posicao = posicaoNaFaixa(alvo);
        const fora = posicao === "acima" || posicao === "abaixo";
        return (
          <li key={i} className="border-t border-line pt-2">
            <p className="text-base text-ink">
              {r.analito?.nome_canonico ?? "Item"}: <strong>{fmt(alvo.valor)} {r.unidade ?? ""}</strong>
            </p>
            {(r.ref_min !== null || r.ref_max !== null) && (
              <p className={`text-sm ${fora ? "font-medium text-warn" : "text-subtle"}`}>{rotuloPosicao(alvo)}</p>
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

export function ResultadosExame({
  idosoId,
  familia,
  onAbrirEnvio,
}: {
  idosoId: string;
  familia?: boolean;
  /** abre o envio de onde os valores vieram (é lá que ele pode ser apagado) */
  onAbrirEnvio?: (pedidoId: string) => void;
}) {
  const supabase = createClient();
  const [exames, setExames] = useState<Exame[] | null>(null);
  // arquivo dos valores -> pedido de onde vieram
  const [envios, setEnvios] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const { data, error } = await supabase
        .from("exame")
        .select(COLUNAS)
        .eq("idoso_id", idosoId)
        .is("deleted_at", null)
        .order("data", { ascending: false })
        .limit(12);
      const { data: ps } = await supabase
        .from("pedido_exame")
        .select("id, exame_arquivo")
        .eq("idoso_id", idosoId)
        .eq("status", "concluido")
        .not("exame_arquivo", "is", null);
      if (cancelado) return;
      if (error) setErro("Não consegui carregar os resultados.");
      setEnvios(Object.fromEntries((ps ?? []).map((p) => [p.exame_arquivo as string, p.id as string])));
      setExames((data ?? []) as unknown as Exame[]);
    })();
    return () => {
      cancelado = true;
    };
  }, [supabase, idosoId]);

  return (
    <section className="flex flex-col gap-3">
      <h2 className="pt-1 text-lg font-semibold text-ink">Resultados conferidos</h2>
      {familia && (
        <Link href="/exames" className="flex min-h-14 items-center justify-center rounded-2xl border-2 border-line bg-card px-3 text-center text-lg font-semibold text-ink">
          Ler um laudo, corrigir ou unir nomes
        </Link>
      )}
      {!!exames?.length && (
        <Link href="/tendencias" className="flex min-h-14 items-center justify-center rounded-2xl border-2 border-line bg-card text-lg font-semibold text-ink">
          Ver como os valores mudaram
        </Link>
      )}
      {erro && <p className="text-base text-danger" role="alert">{erro}</p>}
      {!exames && <p className="text-base text-subtle">Carregando...</p>}
      {exames && !erro && exames.length === 0 && <p className="text-base text-subtle">Nenhum resultado conferido ainda.</p>}
      {exames?.map((e) => (
        <details key={e.id} className="rounded-2xl border border-line bg-card p-4">
          <summary className="cursor-pointer">
            <span className="text-lg font-semibold text-ink">{e.tipo || "Exame"}</span>
            <span className="block text-base text-subtle">
              {[e.data ? dataCurta(e.data) : "", e.laboratorio].filter(Boolean).join(" · ")}
            </span>
          </summary>
          <div className="mt-3">
            <ListaDeValores valores={e.exame_resultado} />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {e.arquivo_url && (
              <Button className="h-12 text-base" onClick={async () => setErro(await abrirArquivo(supabase, "exames", e.arquivo_url as string))}>
                Ver o laudo
              </Button>
            )}
            {onAbrirEnvio && e.arquivo_url && envios[e.arquivo_url] && (
              <Button variant="ghost" className="h-12 text-base" onClick={() => onAbrirEnvio(envios[e.arquivo_url as string])}>
                Abrir o envio
              </Button>
            )}
          </div>
        </details>
      ))}
    </section>
  );
}
