"use client";

// Os alertas não lidos, no painel da família.

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Badge, Card } from "@/components/ui";
import { EVENTO_ALERTAS } from "@/components/sino-alertas";
import { IrAoAssunto, textoDoAlerta, type ReferenciaDoAlerta } from "@/components/ir-ao-assunto";
import { EVENTO_REMEDIOS } from "@/lib/revisoes";

const MOSTRAR = 3;

type Alerta = { id: string; texto: string | null; titulo: string; severidade: string | null; geradoEm: string } & ReferenciaDoAlerta;

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export function AlertasNoPainel({ idosoId }: { idosoId: string }) {
  const [alertas, setAlertas] = useState<Alerta[] | null>(null);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    const atualizar = () => setVersao((v) => v + 1);
    const eventos = ["focus", EVENTO_ALERTAS, EVENTO_REMEDIOS];
    for (const e of eventos) window.addEventListener(e, atualizar);
    return () => {
      for (const e of eventos) window.removeEventListener(e, atualizar);
    };
  }, []);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const supabase = createClient();
      const { data: auth } = await supabase.auth.getUser();
      const { data } = await supabase
        .from("alerta_destinatario")
        .select("id, texto, alerta:alerta_id(idoso_id, titulo, severidade, gerado_em, tipo, referencia_tipo, referencia_id)")
        .eq("usuario_id", auth.user?.id ?? "")
        .is("lido_em", null)
        .limit(100);
      if (cancelado) return;
      type Linha = {
        id: string;
        texto: string | null;
        alerta: { idoso_id: string; titulo: string | null; severidade: string | null; gerado_em: string; tipo: string | null; referencia_tipo: string | null; referencia_id: string | null } | null;
      };
      setAlertas(
        ((data ?? []) as unknown as Linha[])
          .filter((a) => a.alerta?.idoso_id === idosoId)
          .map((a) => ({
            id: a.id,
            texto: a.texto,
            titulo: a.alerta!.titulo ?? "Alerta",
            severidade: a.alerta!.severidade,
            geradoEm: a.alerta!.gerado_em,
            tipo: a.alerta!.tipo,
            referencia_tipo: a.alerta!.referencia_tipo,
            referencia_id: a.alerta!.referencia_id,
          }))
          // urgentes primeiro, depois os mais novos
          .sort(
            (a, b) =>
              Number(b.severidade === "urgente") - Number(a.severidade === "urgente") ||
              new Date(b.geradoEm).getTime() - new Date(a.geradoEm).getTime(),
          ),
      );
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId, versao]);

  if (!alertas) return null;

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-ink">Alertas não lidos</h2>
        <Link href="/alertas" className="text-sm text-primary hover:underline">
          {alertas.length > MOSTRAR ? `Ver todos (${alertas.length})` : "Ver alertas"}
        </Link>
      </div>
      {alertas.length === 0 && <p className="text-sm text-subtle">Nenhum alerta novo.</p>}
      {alertas.slice(0, MOSTRAR).map((a) => (
        <div key={a.id} className="flex flex-col gap-0.5 border-t border-line pt-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium text-ink">{a.titulo}</p>
            {a.severidade === "atencao" && <Badge tone="warn">atenção</Badge>}
            {a.severidade === "urgente" && <Badge tone="danger">urgente</Badge>}
          </div>
          {a.texto && <p className="text-xs text-subtle">{textoDoAlerta(a.texto, a)}</p>}
          <IrAoAssunto alerta={a} />
          <p className="text-[11px] text-subtle">{quando(a.geradoEm)}</p>
        </div>
      ))}
    </Card>
  );
}
