"use client";

// "Acompanhamento", no painel da família: um quadro só. Ao abrir, exames fora da faixa e
// remédios aparecem direto; tarefas, pauta médica e perfil são uma linha cada. Fechado, o
// título avisa se há item de exame fora da faixa.

import { useState } from "react";
import Link from "next/link";
import { QuadroForaDaFaixa, useMedidas, type Lidas } from "@/components/fora-da-faixa";
import { LEGENDA_DA_SEMANA, QuadradosDaSemana } from "@/components/adesao-semana";
import { ResumoTarefas } from "@/components/resumo-tarefas";
import { LinhaDoPerfil } from "@/components/completude-perfil";
import { PautaEmAberto, quantosNaPauta, type ItemDePauta } from "@/components/pauta-em-aberto";
import { Recolhido, TituloDeLinha } from "@/components/recolhido";
import { foraDaFaixaAgora } from "@/lib/tendencia";
import type { RegistroDose, Remedio } from "@/lib/medicacao";
import { cn } from "@/lib/cn";

const link = "inline-flex min-h-11 w-fit items-center text-sm font-medium text-primary underline underline-offset-4";

function Exames({ lidas }: { lidas: Lidas | null }) {
  if (!lidas) return <p className="text-sm text-subtle">Carregando os exames...</p>;
  if (lidas.falhou) return <p className="text-sm text-danger" role="alert">Não consegui carregar os exames. Confira a internet.</p>;
  const fora = foraDaFaixaAgora(lidas.medidas);
  return (
    <div>
      {fora.length ? <QuadroForaDaFaixa fora={fora} /> : <p className="text-sm text-subtle">Nenhum item de exame fora da faixa.</p>}
      <Link href="/tendencias" className={link}>Ver tendências</Link>
    </div>
  );
}

function Remedios({ remedios, doses }: { remedios: Remedio[]; doses: RegistroDose[] }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-subtle">Remédios, últimos 7 dias</h3>
      {remedios.length === 0 && <p className="text-sm text-subtle">Nenhum remédio ativo cadastrado.</p>}
      {remedios.map((m) => (
        <div key={m.id} className="flex flex-col gap-1.5">
          <p className="text-base text-ink">
            {m.nome}
            {m.dosagem && <span className="text-sm text-subtle"> · {m.dosagem}</span>}
          </p>
          <QuadradosDaSemana remedio={m} registros={doses} amplo />
        </div>
      ))}
      <div className="flex flex-wrap items-start justify-between gap-x-4">
        {remedios.length > 0 && (
          <Recolhido variante="texto" rotulo="O que são os símbolos">
            <p className="text-sm text-subtle">{LEGENDA_DA_SEMANA}</p>
          </Recolhido>
        )}
        <Link href="/medicacao" className={link}>Registrar</Link>
      </div>
    </div>
  );
}

type Props = { idosoId: string; remedios: Remedio[]; doses: RegistroDose[]; pauta: ItemDePauta[]; clinico: boolean; quando: unknown };

export function Acompanhamento({ idosoId, remedios, doses, pauta, clinico, quando }: Props) {
  const [aberto, setAberto] = useState(false);
  const lidas = useMedidas(clinico ? idosoId : undefined, quando);
  const foraAgora = lidas && !lidas.falhou ? foraDaFaixaAgora(lidas.medidas).length : 0;

  return (
    <section className="rounded-xl border border-line bg-card px-4" aria-label="Acompanhamento">
      <button
        type="button"
        aria-expanded={aberto}
        onClick={() => setAberto((a) => !a)}
        className="flex min-h-16 w-full items-center justify-between gap-2 py-2 text-left"
      >
        <span>
          <span className="block text-base font-medium text-ink">Acompanhamento</span>
          <span className={cn("block text-sm", foraAgora ? "text-warn" : "text-subtle")}>
            {foraAgora
              ? `${foraAgora} ${foraAgora === 1 ? "item" : "itens"} de exame fora da faixa`
              : `${clinico ? "Exames, remédios" : "Remédios"}, tarefas e perfil`}
          </span>
        </span>
        <span className={cn("text-xl text-subtle transition-transform", aberto && "rotate-90")} aria-hidden>›</span>
      </button>
      {aberto && (
        <div className="flex flex-col gap-4 pb-2">
          {clinico && <Exames lidas={lidas} />}
          <Remedios remedios={remedios} doses={doses} />
          <div className="flex flex-col border-t border-line [&>*:last-child]:border-0">
            {clinico && <ResumoTarefas idosoId={idosoId} />}
            {pauta.length > 0 && (
              <Recolhido variante="linha" rotulo={<TituloDeLinha titulo="Pauta médica" resumo={quantosNaPauta(pauta.length)} />}>
                <PautaEmAberto itens={pauta} />
              </Recolhido>
            )}
            <LinhaDoPerfil />
          </div>
        </div>
      )}
    </section>
  );
}
