"use client";

// Os remédios dos últimos 7 dias, um quadradinho por dia ("Acompanhamento" do painel).

import { dataCurta } from "@/lib/tendencia";
import { cn } from "@/lib/cn";
import { hojeBR, resumoDoDia, somarDias, type RegistroDose, type Remedio, type SituacaoDia } from "@/lib/medicacao";

const SITUACAO: Record<SituacaoDia, { simbolo: string; rotulo: string; classe: string }> = {
  dada: { simbolo: "✓", rotulo: "deu", classe: "bg-success/15 text-success" },
  parcial: { simbolo: "◐", rotulo: "falta registrar dose", classe: "bg-warn/10 text-warn" },
  nao_dada: { simbolo: "✕", rotulo: "alguma dose não foi dada", classe: "bg-warn/15 text-warn" },
  sem_registro: { simbolo: "·", rotulo: "sem registro", classe: "bg-panel text-subtle" },
  sem_dose: { simbolo: "–", rotulo: "sem dose prevista", classe: "text-subtle" },
};

export const LEGENDA_DA_SEMANA =
  "✓ deu · ◐ falta dose · ✕ alguma não foi dada · – sem dose prevista · · sem registro (não quer dizer que a dose não foi dada).";

/** `amplo`: os sete quadradinhos ocupam a largura toda. */
export function QuadradosDaSemana({ remedio, registros, amplo }: { remedio: Remedio; registros: RegistroDose[]; amplo?: boolean }) {
  const hoje = hojeBR();
  const dias = Array.from({ length: 7 }, (_, i) => somarDias(hoje, i - 6));
  return (
    <div className="flex gap-1" aria-label={`Últimos 7 dias de ${remedio.nome}`}>
      {dias.map((d) => {
        const v = SITUACAO[resumoDoDia(remedio, registros, d).situacao];
        return (
          <span
            key={d}
            title={`${dataCurta(d)}: ${v.rotulo}`}
            className={cn(
              "flex items-center justify-center rounded font-semibold",
              amplo ? "h-8 flex-1 text-sm" : "h-6 w-6 text-[11px]",
              v.classe,
            )}
          >
            <span aria-hidden>{v.simbolo}</span>
            <span className="sr-only">{`${dataCurta(d)}: ${v.rotulo}`}</span>
          </span>
        );
      })}
    </div>
  );
}
