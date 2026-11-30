"use client";

// Os remédios dos últimos 7 dias, um quadradinho por dia. O cartão é o do painel da pessoa
// cuidada; os quadradinhos e a legenda valem também no "Acompanhamento" da família.

import Link from "next/link";
import { Card } from "@/components/ui";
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

/** `remedios`: os ativos. `registros`: as doses registradas nos últimos 7 dias. */
export function AdesaoSemana({ remedios, registros }: { remedios: Remedio[]; registros: RegistroDose[] }) {
  const hoje = hojeBR();

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-subtle">Medicação, últimos 7 dias</h2>
        <Link href="/medicacao" className="text-xs text-primary hover:underline">Registrar</Link>
      </div>
      {remedios.length === 0 ? (
        <p className="text-sm text-subtle">Nenhum remédio ativo cadastrado.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {remedios.map((m) => {
            const deHoje = resumoDoDia(m, registros, hoje);
            return (
              <div key={m.id} className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-sm text-ink">
                    {m.nome}
                    {m.dosagem && <span className="text-xs text-subtle"> · {m.dosagem}</span>}
                  </p>
                  <span className="shrink-0 text-xs text-subtle">
                    {deHoje.previstas
                      ? `hoje: ${deHoje.registradas} de ${deHoje.previstas}`
                      : deHoje.registradas
                        ? `hoje: ${deHoje.registradas}x`
                        : "sem dose prevista hoje"}
                  </span>
                </div>
                <QuadradosDaSemana remedio={m} registros={registros} />
              </div>
            );
          })}
          <p className="text-xs text-subtle">{LEGENDA_DA_SEMANA}</p>
        </div>
      )}
    </Card>
  );
}
