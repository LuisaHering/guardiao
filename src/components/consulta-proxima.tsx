"use client";

// "A próxima", no alto da tela Consultas da família: uma em destaque, com o passo que falta;
// as outras que esperam vêm em linhas menores.

import Link from "next/link";
import { useConsultasParaMarcar } from "@/components/consultas-marcar";
import { situacaoDaConsulta } from "@/lib/consultas-marcar";
import { filaDeConsultas, type Proxima, type Volta } from "@/lib/proxima-consulta";
import { hojeBR } from "@/lib/medicacao";
import type { Tom } from "@/lib/pedidos-exame";
import { cn } from "@/lib/cn";

const COR: Record<Tom, string> = { perigo: "text-danger", alerta: "text-warn", normal: "text-subtle", feito: "text-success" };

const diaMes = (iso: string) => iso.split("-").reverse().slice(0, 2).join("/");

function descrever(p: Proxima): { quem: string; texto: string; tom: Tom; href: string | null; acao: { rotulo: string; href: string } | null } {
  if (p.tipo === "volta") {
    return { quem: p.volta.quem, texto: `Volta pedida para ${diaMes(p.volta.dia)}`, tom: "normal", href: null, acao: null };
  }
  const c = p.consulta;
  const abrir = `/consultas/marcar?abrir=${c.id}`;
  const marcar = `${abrir}&marcar=1`;
  if (p.situacao === "passou") {
    return { quem: c.quem, texto: `Era em ${diaMes(c.dia as string)}`, tom: "alerta", href: abrir, acao: { rotulo: "Dizer se já foi", href: abrir } };
  }
  const s = situacaoDaConsulta(c);
  const acao =
    p.situacao === "falta_marcar" ? { rotulo: "Já marquei", href: marcar } : p.situacao === "sem_dia" ? { rotulo: "Dizer o dia", href: marcar } : null;
  return { quem: c.quem, texto: s.texto, tom: s.tom, href: abrir, acao };
}

export function ConsultaProxima({ idosoId, voltas }: { idosoId: string; voltas: Volta[] }) {
  const { consultas, falhou } = useConsultasParaMarcar(idosoId);
  if (falhou) return <p className="text-sm text-danger" role="alert">Não consegui carregar o que está para marcar. Confira a internet.</p>;
  if (!consultas) return <p className="text-sm text-subtle">Carregando...</p>;

  const [primeira, ...outras] = filaDeConsultas(consultas, voltas, hojeBR());
  if (!primeira) return <p className="text-sm text-subtle">Nenhuma consulta esperando.</p>;

  const d = descrever(primeira);
  const urgente = d.tom === "perigo" ? "border-danger" : d.tom === "alerta" || (primeira.tipo === "agendar" && primeira.situacao === "falta_marcar") ? "border-warn" : "border-primary";
  const topo = (
    <>
      <span className="block text-sm text-subtle">A próxima</span>
      <span className="block text-xl font-semibold leading-tight text-ink">{d.quem}</span>
      <span className={cn("block text-base font-medium", COR[d.tom])}>{d.texto}</span>
    </>
  );

  return (
    <section className="flex flex-col gap-2" aria-label="A próxima consulta">
      <div className={cn("flex flex-col gap-3 rounded-2xl border-2 bg-card p-4", urgente)}>
        {d.href ? (
          <Link href={d.href} className="flex items-center gap-3">
            <span className="min-w-0 flex-1">{topo}</span>
            <span className="text-2xl text-subtle" aria-hidden>›</span>
          </Link>
        ) : (
          <div>{topo}</div>
        )}
        {d.acao && (
          <Link href={d.acao.href} className="flex min-h-12 items-center justify-center rounded-lg bg-primary text-base font-medium text-white hover:opacity-90">
            {d.acao.rotulo}
          </Link>
        )}
      </div>
      {outras.length > 0 && (
        <div className="flex flex-col">
          <p className="text-sm text-subtle">Também esperando</p>
          {outras.map((p) => {
            const o = descrever(p);
            const linha = (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-medium text-ink">{o.quem}</span>
                  <span className={cn("block text-sm", COR[o.tom])}>{o.texto}</span>
                </span>
                {o.href && <span className="text-xl text-subtle" aria-hidden>›</span>}
              </>
            );
            const chave = p.tipo === "volta" ? p.volta.consultaId : p.consulta.id;
            const estilo = "flex min-h-14 items-center gap-3 border-b border-line py-2";
            return o.href ? (
              <Link key={chave} href={o.href} className={cn(estilo, "hover:bg-panel")}>{linha}</Link>
            ) : (
              <div key={chave} className={estilo}>{linha}</div>
            );
          })}
        </div>
      )}
    </section>
  );
}
