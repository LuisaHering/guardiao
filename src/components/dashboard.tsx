"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { humorDaEntrada, type LigadosAEntrada } from "@/lib/diario";
import { useRole } from "@/lib/role-context";
import { Badge, Card } from "@/components/ui";
import { CompletudePerfil } from "@/components/completude-perfil";
import { AdesaoSemana } from "@/components/adesao-semana";
import { FotosRecentes } from "@/components/fotos-recentes";
import { textoFaltaMarcar } from "@/lib/pedidos-exame";
import { dataCurta } from "@/lib/tendencia";
import {
  COLUNAS_DOSE,
  COLUNAS_REMEDIO,
  type RegistroDose,
  type Remedio,
} from "@/lib/medicacao";


type AlertaResumo = {
  id: string;
  texto: string | null;
  titulo: string;
  severidade: string | null;
  geradoEm: string;
};

type Recente = { id: string; tipo: string; titulo: string; detalhe: string | null; data: string };

const ROTULO_TIPO: Record<string, string> = {
  sintoma: "Sintoma",
  diario: "Diário",
  consulta: "Consulta",
  exame: "Exame",
};

function diasRecentes(n: number) {
  const saida: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    saida.push(`${d.getFullYear()}-${mm}-${dd}`);
  }
  return saida;
}

function quando(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function Titulo({ children, href, link }: { children: React.ReactNode; href?: string; link?: string }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-subtle">{children}</h2>
      {href && (
        <Link href={href} className="text-xs text-primary hover:underline">
          {link}
        </Link>
      )}
    </div>
  );
}

export function Dashboard() {
  const supabase = createClient();
  const membership = useRole();
  const idosoId = membership?.idosoId;

  const [carregando, setCarregando] = useState(true);
  const [dias] = useState(() => diasRecentes(7));
  const [remedios, setRemedios] = useState<Remedio[]>([]);
  const [registros, setRegistros] = useState<RegistroDose[]>([]);
  const [alertas, setAlertas] = useState<AlertaResumo[]>([]);
  const [totalNaoLidos, setTotalNaoLidos] = useState(0);
  const [recentes, setRecentes] = useState<Recente[]>([]);
  const [semMarcar, setSemMarcar] = useState<{ nomes: string; texto: string; atrasado: boolean }[]>([]);

  const carregar = useCallback(async () => {
    if (!idosoId) {
      setCarregando(false);
      return;
    }
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const [
      { data: meds },
      { data: alerts },
      { data: sint },
      { data: diar },
      { data: cons },
      { data: exames },
    ] = await Promise.all([
      supabase
        .from("medicacao")
        .select(COLUNAS_REMEDIO)
        .eq("idoso_id", idosoId)
        .eq("ativo", true)
        .is("deleted_at", null)
        .order("nome"),
      user
        ? supabase
            .from("alerta_destinatario")
            .select("id, texto, alerta:alerta_id(titulo, severidade, gerado_em)")
            .eq("usuario_id", user.id)
            .is("lido_em", null)
            .limit(50)
        : Promise.resolve({ data: [] }),
      supabase
        .from("sintoma")
        .select("id, data, descricao, gravidade")
        .eq("idoso_id", idosoId)
        .is("deleted_at", null)
        .order("data", { ascending: false })
        .limit(4),
      supabase
        .from("entrada_diario")
        .select("id, data, alimentacao, ocorrencias, sono, legenda, foto_url, humor(humor, deleted_at)")
        .eq("idoso_id", idosoId)
        .is("deleted_at", null)
        .order("data", { ascending: false })
        .limit(4),
      supabase
        .from("consulta")
        .select("id, data, medico, especialidade")
        .eq("idoso_id", idosoId)
        .is("deleted_at", null)
        .order("data", { ascending: false })
        .limit(3),
      supabase
        .from("exame")
        .select("id, data, tipo, laboratorio")
        .eq("idoso_id", idosoId)
        .is("deleted_at", null)
        .order("data", { ascending: false })
        .limit(3),
    ]);

    // Adesão dos últimos 7 dias, por remédio.
    const lista = (meds ?? []) as Remedio[];
    setRemedios(lista);
    if (lista.length > 0) {
      const { data: regs } = await supabase
        .from("registro_medicacao")
        .select(COLUNAS_DOSE)
        .in(
          "medicacao_id",
          lista.map((m) => m.id),
        )
        .is("deleted_at", null)
        .gte("data", dias[0]);
      setRegistros((regs ?? []) as unknown as RegistroDose[]);
    }

    // Alertas não lidos (mais recentes primeiro).
    type LinhaAlerta = {
      id: string;
      texto: string | null;
      alerta: { titulo: string | null; severidade: string | null; gerado_em: string } | null;
    };
    const naoLidos = ((alerts ?? []) as unknown as LinhaAlerta[])
      .filter((a) => a.alerta)
      .sort(
        (a, b) =>
          Number(b.alerta!.severidade === "urgente") - Number(a.alerta!.severidade === "urgente") ||
          new Date(b.alerta!.gerado_em).getTime() - new Date(a.alerta!.gerado_em).getTime(),
      );
    setTotalNaoLidos(naoLidos.length);
    setAlertas(
      naoLidos.slice(0, 3).map((a) => ({
        id: a.id,
        texto: a.texto,
        titulo: a.alerta!.titulo ?? "Alerta",
        severidade: a.alerta!.severidade,
        geradoEm: a.alerta!.gerado_em,
      })),
    );

    // Últimos registros, de várias fontes, em ordem.
    const todos: Recente[] = [];
    for (const s of (sint ?? []) as Record<string, string | number | null>[]) {
      todos.push({
        id: `s-${s.id}`,
        tipo: "sintoma",
        titulo: String(s.descricao),
        detalhe: s.gravidade ? `gravidade ${s.gravidade} de 5` : null,
        data: String(s.data),
      });
    }
    for (const d of (diar ?? []) as unknown as (Record<string, string | null> & LigadosAEntrada)[]) {
      todos.push({
        id: `d-${d.id}`,
        tipo: "diario",
        titulo: d.foto_url ? "Foto do dia" : "Entrada no diário",
        detalhe: [humorDaEntrada(d), d.legenda, d.alimentacao, d.sono ? `Sono: ${d.sono}` : null, d.ocorrencias].filter(Boolean).join(" · ") || null,
        data: String(d.data),
      });
    }
    for (const c of (cons ?? []) as Record<string, string | null>[]) {
      if (!c.data) continue;
      todos.push({
        id: `c-${c.id}`,
        tipo: "consulta",
        titulo: [c.medico, c.especialidade].filter(Boolean).join(" · ") || "Consulta",
        detalhe: null,
        data: String(c.data),
      });
    }
    for (const e of (exames ?? []) as Record<string, string | null>[]) {
      if (!e.data) continue;
      todos.push({
        id: `e-${e.id}`,
        tipo: "exame",
        titulo: e.tipo || "Exame",
        detalhe: e.laboratorio,
        data: String(e.data),
      });
    }
    todos.sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime());
    setRecentes(todos.slice(0, 6));

    const { data: paraMarcar } = await supabase
      .from("pedido_exame")
      .select("exames, falta_desde")
      .eq("idoso_id", idosoId)
      .eq("status", "falta_marcar")
      .order("falta_desde");
    setSemMarcar(
      (paraMarcar ?? []).map((p) => {
        const f = textoFaltaMarcar({ falta_desde: p.falta_desde as string });
        return { nomes: (p.exames as string[]).join(", "), texto: f.texto, atrasado: f.tom === "perigo" };
      }),
    );

    setCarregando(false);
  }, [supabase, idosoId, dias]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  if (!membership || carregando) {
    return carregando ? <p className="text-sm text-subtle">Carregando o resumo...</p> : null;
  }

  return (
    <div className="flex flex-col gap-4">
      {semMarcar.length > 0 && (
        <Link
          href="/pedidos"
          className={`rounded-xl border-2 p-4 ${semMarcar.some((x) => x.atrasado) ? "border-danger bg-danger/10" : "border-warn bg-warn/10"}`}
        >
          <p className={`text-sm font-semibold ${semMarcar.some((x) => x.atrasado) ? "text-danger" : "text-warn"}`}>
            {semMarcar.length === 1 ? "1 exame falta marcar" : `${semMarcar.length} pedidos de exame faltam marcar`}
          </p>
          {semMarcar.map((x, i) => (
            <p key={i} className="text-sm text-ink">
              {x.nomes} · {x.texto.toLowerCase()}
            </p>
          ))}
        </Link>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <AdesaoSemana remedios={remedios} registros={registros} />

        {/* Alertas */}
        <Card>
          <Titulo href="/alertas" link={totalNaoLidos > 3 ? `Ver todos (${totalNaoLidos})` : "Ver alertas"}>
            Alertas não lidos
          </Titulo>
          {alertas.length === 0 ? (
            <p className="text-sm text-subtle">Nenhum alerta novo.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {alertas.map((a) => (
                <div key={a.id} className="flex flex-col gap-0.5 border-t border-line pt-3 first:border-0 first:pt-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-ink">{a.titulo}</p>
                    {a.severidade === "atencao" && <Badge tone="warn">atenção</Badge>}
                    {a.severidade === "urgente" && <Badge tone="danger">urgente</Badge>}
                  </div>
                  <p className="text-xs text-subtle">{a.texto}</p>
                  <p className="text-[11px] text-subtle">{quando(a.geradoEm)}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {idosoId && <FotosRecentes idosoId={idosoId} />}

      <CompletudePerfil />

      <div className="grid gap-4">
        {/* Últimos registros */}
        <Card>
          <Titulo href="/timeline" link="Timeline completa">
            Últimos registros
          </Titulo>
          {recentes.length === 0 ? (
            <p className="text-sm text-subtle">Nada registrado ainda.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {recentes.map((r) => (
                <div key={r.id} className="flex flex-col gap-0.5 border-t border-line pt-3 first:border-0 first:pt-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="line-clamp-1 text-sm text-ink">{r.titulo}</p>
                    <span className="whitespace-nowrap text-[11px] text-subtle">
                      {ROTULO_TIPO[r.tipo]} · {dataCurta(r.data)}
                    </span>
                  </div>
                  {r.detalhe && <p className="line-clamp-1 text-xs text-subtle">{r.detalhe}</p>}
                </div>
              ))}
            </div>
          )}
        </Card>

      </div>
    </div>
  );
}
