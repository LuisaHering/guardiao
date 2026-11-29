"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useRole } from "@/lib/role-context";
import { Button, Card } from "@/components/ui";
import { SintomaNovo } from "@/components/sintoma-novo";
import { Recolhido } from "@/components/recolhido";
import { rotuloDuracao, rotuloForca } from "@/lib/sintomas";

type Sintoma = {
  id: string;
  descricao: string;
  gravidade: number | null;
  duracao_declarada: string | null;
  data: string;
  resolvido_em: string | null;
  autor_id: string | null;
};

function corGravidade(g: number | null) {
  if (g === null) return "bg-panel text-subtle";
  if (g <= 2) return "bg-success/15 text-success";
  if (g === 3) return "bg-warn/15 text-warn";
  return "bg-danger/15 text-danger";
}

function dataHora(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function SintomasPage() {
  const supabase = createClient();
  const membership = useRole();
  const idosoId = membership?.idosoId;

  const [carregando, setCarregando] = useState(true);
  const [sintomas, setSintomas] = useState<Sintoma[]>([]);
  const [eu, setEu] = useState("");

  const carregar = useCallback(async () => {
    if (!idosoId) {
      setCarregando(false);
      return;
    }
    setCarregando(true);
    const { data } = await supabase
      .from("sintoma")
      .select("id, descricao, gravidade, duracao_declarada, data, resolvido_em, autor_id")
      .eq("idoso_id", idosoId)
      .is("deleted_at", null)
      .order("data", { ascending: false })
      .limit(80);
    const { data: auth } = await supabase.auth.getUser();
    setEu(auth.user?.id ?? "");
    setSintomas((data ?? []) as Sintoma[]);
    setCarregando(false);
  }, [supabase, idosoId]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function resolver(id: string, resolvido: boolean) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    await supabase
      .from("sintoma")
      .update(
        resolvido
          ? { resolvido_em: new Date().toISOString(), resolvido_por: user?.id ?? null }
          : { resolvido_em: null, resolvido_por: null, resolvido_mensagem_id: null },
      )
      .eq("id", id);
    await carregar();
  }

  async function remover(sintoma: Sintoma) {
    if (!window.confirm(`Remover o sintoma "${sintoma.descricao}"? Ele some para todos.`)) return;
    const { error } = await supabase
      .from("sintoma")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", sintoma.id);
    if (error) window.alert("Não consegui remover. Confira a internet e tente de novo.");
    await carregar();
  }

  if (!membership) {
    return (
      <p className="text-sm text-subtle">
        Crie o perfil do idoso primeiro para registrar sintomas.
      </p>
    );
  }

  // As perguntas são as mesmas para todos. Para quem cuida, o histórico fica fechado.
  const cuidador = membership.role === "cuidador";

  const historico = (
      <div className="flex flex-col gap-3">
        {!cuidador && <h2 className="text-sm font-medium text-ink">Histórico</h2>}
        {carregando && <p className="text-sm text-subtle">Carregando...</p>}
        {!carregando && sintomas.length === 0 && (
          <p className="text-sm text-subtle">Nenhum sintoma registrado ainda.</p>
        )}
        {sintomas.map((s) => (
          <Card key={s.id} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <div className="flex items-center gap-2">
                {s.gravidade !== null && (
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${corGravidade(s.gravidade)}`}>
                    {rotuloForca(s.gravidade)}
                  </span>
                )}
                <span className="text-xs text-subtle">{dataHora(s.data)}</span>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  onClick={() => resolver(s.id, !s.resolvido_em)}
                  className="h-7 px-2 text-xs"
                >
                  {s.resolvido_em ? "Reabrir" : "Marcar como resolvido"}
                </Button>
                {(membership.admin || s.autor_id === eu) && (
                  <Button variant="ghost" onClick={() => remover(s)} className="h-7 px-2 text-xs">
                    Remover
                  </Button>
                )}
              </div>
            </div>
            {s.resolvido_em && (
              <p className="text-xs font-medium text-success">
                Resolvido em {dataHora(s.resolvido_em)}
              </p>
            )}
            <p className={`text-sm ${s.resolvido_em ? "text-subtle" : "text-ink"}`}>{s.descricao}</p>
            {rotuloDuracao(s.duracao_declarada) && (
              <p className="text-xs text-subtle">
                {rotuloDuracao(s.duracao_declarada)}
              </p>
            )}
          </Card>
        ))}
      </div>
  );

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-ink">{cuidador ? "Sintoma novo" : "Sintomas"}</h1>
        {!cuidador && (
          <p className="text-sm text-subtle">
            O que {membership.idosoNome} sentiu. O histórico ajuda a enxergar padrões ao longo do tempo.
          </p>
        )}
      </div>

      {idosoId && <SintomaNovo idosoId={idosoId} nome={membership.idosoNome ?? "a pessoa"} onSalvo={carregar} />}

      {cuidador ? <Recolhido rotulo="Ver sintomas já registrados">{historico}</Recolhido> : historico}
    </div>
  );
}
