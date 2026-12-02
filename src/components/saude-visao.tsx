"use client";

// "Saúde" na Visão 360: um quadro por assunto, com o título dentro dele. Tudo vem direto dos
// registros; o único texto feito pela IA é o resumo de laudo, já conferido pela família. Nos
// exames, o que está fora da faixa fica à vista e o histórico por data abre com um toque
// (regra em lib/tendencia.ts).

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Recolhido, TituloDeLinha } from "@/components/recolhido";
import { estaFora, useMedidas, Valor } from "@/components/fora-da-faixa";
import type { MedidaDeExame } from "@/lib/medidas";
import { carregarFicha, type FichaDeSaude } from "@/lib/ficha-saude";
import { foraDaFaixaAgora } from "@/lib/tendencia";
import { dataBR } from "@/lib/data-br";
import { COLUNAS_LAUDO, type LaudoGuardado } from "@/components/resumo-laudo";

const DIAS_DE_SINTOMAS = 30;
const DIAS_DE_CONSULTAS = 90;

type Sintoma = { id: string; data: string; descricao: string; resolvido_em: string | null };
type Consulta = { id: string; data: string; medico: string | null; especialidade: string | null; resumo: string | null };
type Registros = { ficha: FichaDeSaude; sintomas: Sintoma[]; consultas: Consulta[]; falhou: boolean };

function Quadro({ titulo, aviso, children }: { titulo: string; aviso?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-card px-4 pb-3 pt-3">
      <div className="flex items-baseline justify-between gap-2 border-b border-line pb-2">
        <h3 className="text-base font-semibold text-ink">{titulo}</h3>
        {aviso && <span className="text-sm text-warn">{aviso}</span>}
      </div>
      <div>{children}</div>
    </section>
  );
}

function Item({ nome, detalhe, children }: { nome: string; detalhe?: string; children?: React.ReactNode }) {
  return (
    <div className="border-t border-line py-2 first:border-0">
      {/* o texto é o que foi digitado; só a primeira letra sobe */}
      <p className="text-[15px] text-ink first-letter:uppercase">{nome}</p>
      {detalhe && <p className="text-sm text-subtle">{detalhe}</p>}
      {children}
    </div>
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
              <TituloDeLinha
                titulo={dia}
                resumo={`${todas.length} ${todas.length === 1 ? "item" : "itens"} · ${fora ? `${fora} fora da faixa` : "nenhum fora da faixa"}`}
              />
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

/** Laudos escritos já resumidos e conferidos (components/resumo-laudo), do mais novo ao mais antigo. */
function useLaudos(idosoId: string) {
  const [laudos, setLaudos] = useState<LaudoGuardado[] | null>(null);
  useEffect(() => {
    let cancelado = false;
    (async () => {
      const { data } = await createClient()
        .from("exame")
        .select(COLUNAS_LAUDO)
        .eq("idoso_id", idosoId)
        .eq("laudo", true)
        .is("deleted_at", null)
        .order("data", { ascending: false })
        .limit(10);
      if (!cancelado) setLaudos((data ?? []) as LaudoGuardado[]);
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId]);
  return laudos;
}

function Exames({ idosoId }: { idosoId: string }) {
  const lido = useMedidas(idosoId);
  const laudos = useLaudos(idosoId) ?? [];
  const fora = lido && !lido.falhou ? foraDaFaixaAgora(lido.medidas) : [];

  return (
    <Quadro titulo="Exames" aviso={fora.length ? `${fora.length} fora da faixa` : undefined}>
      {!lido ? (
        <p className="pt-2 text-sm text-subtle">Carregando...</p>
      ) : lido.falhou ? (
        <p className="pt-2 text-sm text-danger" role="alert">Não consegui carregar os exames. Confira a internet.</p>
      ) : !lido.medidas.length && !laudos.length ? (
        <p className="pt-2 text-sm text-subtle">Nenhum resultado conferido ainda.</p>
      ) : (
        <>
          {lido.medidas.length > 0 &&
            (fora.length > 0 ? (
              <ul>
                {fora.map((m) => (
                  <Valor key={m.nome} m={m} data />
                ))}
              </ul>
            ) : (
              <p className="pt-2 text-sm text-subtle">Nenhum item fora da faixa agora.</p>
            ))}
          {laudos.length > 0 && (
            <div className="border-t border-line pt-2">
              <p className="text-sm font-medium text-subtle">Laudos</p>
              {laudos.map((l) => (
                <Item
                  key={l.id}
                  nome={l.tipo || "Laudo"}
                  detalhe={[l.data ? dataBR(l.data) : null, l.conclusao ? `Conclusão: “${l.conclusao}”` : null].filter(Boolean).join(" · ")}
                />
              ))}
            </div>
          )}
          {lido.medidas.length > 0 && (
            <Recolhido variante="texto" rotulo="Ver todos os exames, por data">
              <PorData medidas={lido.medidas} />
            </Recolhido>
          )}
        </>
      )}
    </Quadro>
  );
}

function useRegistros(idosoId: string): Registros | null {
  const [registros, setRegistros] = useState<Registros | null>(null);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const supabase = createClient();
      const desde = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();
      const [ficha, sintomas, consultas] = await Promise.all([
        carregarFicha(supabase, idosoId),
        supabase
          .from("sintoma")
          .select("id, data, descricao, resolvido_em")
          .eq("idoso_id", idosoId)
          .is("deleted_at", null)
          .gte("data", desde(DIAS_DE_SINTOMAS))
          .order("data", { ascending: false })
          .limit(20),
        supabase
          .from("consulta")
          .select("id, data, medico, especialidade, resumo")
          .eq("idoso_id", idosoId)
          .is("deleted_at", null)
          .gte("data", desde(DIAS_DE_CONSULTAS))
          .order("data", { ascending: false })
          .limit(10),
      ]);
      if (cancelado) return;
      setRegistros({
        ficha,
        sintomas: (sintomas.data ?? []) as Sintoma[],
        consultas: (consultas.data ?? []) as Consulta[],
        falhou: ficha.falhou || !!sintomas.error || !!consultas.error,
      });
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId]);

  return registros;
}

/** Um assunto sem registro não ganha quadro: ausência de registro não vira afirmação. */
export function SaudeVisao({ idosoId }: { idosoId: string }) {
  const registros = useRegistros(idosoId);

  return (
    <>
      <Exames idosoId={idosoId} />
      {!registros && <p className="text-sm text-subtle">Carregando...</p>}
      {registros?.falhou && (
        <p className="text-sm text-danger" role="alert">Não consegui carregar todos os registros de saúde. Confira a internet.</p>
      )}
      {!!registros?.ficha.condicoes.length && (
        <Quadro titulo="Condições">
          {registros.ficha.condicoes.map((c) => (
            <Item key={c.nome} nome={c.nome} />
          ))}
        </Quadro>
      )}
      {!!registros?.ficha.alergias.length && (
        <Quadro titulo="Alergias">
          {registros.ficha.alergias.map((a) => (
            <Item key={a.substancia} nome={a.substancia} detalhe={[a.gravidade, a.reacao].filter(Boolean).join(" · ")} />
          ))}
        </Quadro>
      )}
      {!!registros?.sintomas.length && (
        <Quadro titulo="Sintomas">
          {registros.sintomas.map((s) => (
            <Item
              key={s.id}
              nome={s.descricao}
              detalhe={`${dataBR(s.data)}${s.resolvido_em ? ` · resolvido em ${dataBR(s.resolvido_em)}` : ""}`}
            />
          ))}
        </Quadro>
      )}
      {!!registros?.consultas.length && (
        <Quadro titulo="Consultas">
          {registros.consultas.map((c) => (
            <Item key={c.id} nome={c.especialidade || "Consulta"} detalhe={[dataBR(c.data), c.medico].filter(Boolean).join(" · ")}>
              {c.resumo && (
                <Recolhido variante="texto" rotulo="Ler o que foi registrado">
                  <p className="whitespace-pre-line text-sm text-subtle">{c.resumo}</p>
                </Recolhido>
              )}
            </Item>
          ))}
        </Quadro>
      )}
    </>
  );
}
