"use client";

// "O que perguntar", de quem cuida: a mesma tela em "Vamos ao médico" e no menu. Mostra o que
// está em aberto na pauta, com os detalhes; toca-se depois de perguntar.

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Button, Input } from "@/components/ui";
import { consultaDeHoje } from "@/lib/consulta";
import { adicionarNaPauta, marcarNaPauta } from "@/lib/pauta";
import { cn } from "@/lib/cn";

type Pergunta = { id: string; titulo: string; detalhe: string | null; resolvido_em: string | null };

export function OQuePerguntar({ idosoId }: { idosoId: string }) {
  const [itens, setItens] = useState<Pergunta[] | null>(null);
  const [nova, setNova] = useState("");
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const { data, error } = await createClient()
        .from("item_pauta")
        .select("id, titulo, detalhe, resolvido_em")
        .eq("idoso_id", idosoId)
        .is("resolvido_em", null)
        .is("deleted_at", null)
        .order("created_at");
      if (cancelado) return;
      if (error) setErro("Não consegui carregar as perguntas. Confira a internet.");
      setItens((data ?? []) as Pergunta[]);
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId]);

  // Quem marcou sem querer pode desmarcar: o item só sai da lista na próxima vez.
  async function alternar(p: Pergunta) {
    const perguntada = !p.resolvido_em;
    const supabase = createClient();
    // se há consulta hoje, a pergunta fica ligada a ela
    const consulta = perguntada ? await consultaDeHoje(supabase, idosoId).catch(() => null) : null;
    const { error } = await marcarNaPauta(supabase, p.id, perguntada, consulta?.id ?? null);
    if (error) {
      setErro("Não consegui marcar. Tente de novo.");
      return;
    }
    setErro(null);
    setItens((l) => (l ?? []).map((x) => (x.id === p.id ? { ...x, resolvido_em: perguntada ? new Date().toISOString() : null } : x)));
  }

  async function adicionar() {
    if (!nova.trim()) return;
    const { data, error } = await adicionarNaPauta(createClient(), idosoId, nova);
    if (error || !data) {
      setErro("Não consegui guardar a pergunta.");
      return;
    }
    setErro(null);
    setItens((l) => [...(l ?? []), data as Pergunta]);
    setNova("");
  }

  if (!itens) return <p className="text-base text-subtle">Carregando...</p>;

  return (
    <div className="flex flex-col gap-2">
      {erro && <p className="text-base text-danger" role="alert">{erro}</p>}
      {itens.length === 0 && <p className="text-base text-subtle">Nenhuma pergunta anotada.</p>}
      {itens.map((p) => (
        <button
          key={p.id}
          type="button"
          aria-pressed={!!p.resolvido_em}
          onClick={() => alternar(p)}
          className={cn("flex min-h-[64px] w-full items-center gap-3 rounded-2xl px-4 py-2 text-left", p.resolvido_em ? "bg-panel text-subtle" : "border-2 border-line bg-card text-ink")}
        >
          <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-bold", p.resolvido_em ? "bg-subtle/25" : "border-2 border-subtle/50")} aria-hidden>
            {p.resolvido_em ? "✓" : ""}
          </span>
          <span>
            <span className="block text-lg">{p.titulo}</span>
            {p.detalhe && <span className="block text-base text-subtle">{p.detalhe}</span>}
          </span>
        </button>
      ))}
      {itens.length > 0 && <p className="text-sm text-subtle">Toque depois de perguntar.</p>}
      <div className="mt-2 flex gap-2">
        <Input value={nova} onChange={(e) => setNova(e.target.value)} placeholder="Anotar outra pergunta" aria-label="Nova pergunta" className="h-14 text-base" />
        <Button onClick={adicionar} className="h-14 shrink-0">Anotar</Button>
      </div>
    </div>
  );
}
