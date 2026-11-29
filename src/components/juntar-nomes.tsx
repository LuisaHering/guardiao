"use client";

// "O mesmo item aparece duas vezes?": junta dois nomes da mesma unidade em um gráfico só.
// Fica em Tendências, que é onde a repetição aparece. Não dá para desfazer.

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Button, Card } from "@/components/ui";
import { normalizarUnidade, type AnalitoConhecido } from "@/lib/analitos";

type Props = { analitos: AnalitoConhecido[]; onJuntou: (some: string, fica: string) => void | Promise<void> };

const comUnidade = (a: AnalitoConhecido) => `${a.nome_canonico}${a.unidade_canonica ? ` (${a.unidade_canonica})` : ""}`;
const lista = "h-11 w-full rounded-lg border border-line bg-card px-2 text-base text-ink";

export function JuntarNomes({ analitos, onJuntou }: Props) {
  const [aberto, setAberto] = useState(false);
  const [fica, setFica] = useState("");
  const [some, setSome] = useState("");
  const [quantos, setQuantos] = useState<{ de: string; n: number } | null>(null);
  const [juntando, setJuntando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const escolhido = analitos.find((a) => a.id === fica);
  const sumindo = analitos.find((a) => a.id === some);
  const outros = escolhido
    ? analitos.filter((a) => a.id !== fica && normalizarUnidade(a.unidade_canonica) === normalizarUnidade(escolhido.unidade_canonica))
    : [];

  // Quantos resultados mudam de gráfico, para a pessoa saber antes.
  useEffect(() => {
    if (!some) return;
    let cancelado = false;
    createClient()
      .from("exame_resultado")
      .select("id, exame:exame_id(deleted_at)")
      .eq("analito_id", some)
      .then(({ data }) => {
        if (cancelado) return;
        const vivos = ((data ?? []) as unknown as { exame: { deleted_at: string | null } | null }[]).filter(
          (r) => r.exame && !r.exame.deleted_at,
        );
        setQuantos({ de: some, n: vivos.length });
      });
    return () => {
      cancelado = true;
    };
  }, [some]);

  async function juntar() {
    setJuntando(true);
    setErro(null);
    const { error } = await createClient().rpc("fundir_analitos", { p_origem: some, p_destino: fica });
    setJuntando(false);
    if (error) {
      setErro("Não consegui juntar. Confira a internet e tente de novo.");
      return;
    }
    const antigo = some;
    setAberto(false);
    setFica("");
    setSome("");
    onJuntou(antigo, fica);
  }

  if (!aberto) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="text-base text-ink">O mesmo item aparece duas vezes?</p>
        <Button className="h-11 text-base" onClick={() => setAberto(true)}>Juntar</Button>
      </div>
    );
  }

  const n = quantos && quantos.de === some ? quantos.n : null;

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-ink">Juntar nomes repetidos</h2>
      <p className="text-sm text-subtle">
        Acontece quando os laboratórios escrevem o mesmo item de jeitos diferentes. Nomes parecidos podem ser exames
        diferentes: na dúvida, não junte.
      </p>
      <label className="flex flex-col gap-1 text-sm text-subtle">
        Nome que fica
        <select
          value={fica}
          onChange={(e) => {
            setFica(e.target.value);
            setSome("");
            setErro(null);
          }}
          className={lista}
        >
          <option value="">Escolha...</option>
          {analitos.map((a) => (
            <option key={a.id} value={a.id}>{comUnidade(a)}</option>
          ))}
        </select>
      </label>
      {escolhido && outros.length === 0 && (
        <p className="rounded-lg bg-panel p-3 text-sm text-subtle">Não há outro nome com essa unidade para juntar.</p>
      )}
      {outros.length > 0 && (
        <label className="flex flex-col gap-1 text-sm text-subtle">
          Nome que é a mesma coisa
          <select value={some} onChange={(e) => setSome(e.target.value)} className={lista}>
            <option value="">Escolha...</option>
            {outros.map((a) => (
              <option key={a.id} value={a.id}>{comUnidade(a)}</option>
            ))}
          </select>
        </label>
      )}
      {sumindo && escolhido && (
        <p className="text-sm font-medium text-warn">
          {n === null
            ? "Contando os resultados..."
            : `${n} ${n === 1 ? "resultado" : "resultados"} de "${sumindo.nome_canonico}" ${n === 1 ? "passa" : "passam"} a aparecer como "${escolhido.nome_canonico}". `}
          Os dois viram um gráfico só. Não dá para desfazer.
        </p>
      )}
      {erro && <p className="text-sm text-danger" role="alert">{erro}</p>}
      <div className="flex gap-2">
        <Button variant="primary" disabled={!sumindo || n === null || juntando} onClick={juntar} className="h-11 text-base">
          {juntando ? "Juntando..." : "Juntar"}
        </Button>
        <Button
          variant="ghost"
          disabled={juntando}
          onClick={() => {
            setAberto(false);
            setFica("");
            setSome("");
          }}
          className="h-11 text-base"
        >
          Cancelar
        </Button>
      </div>
    </Card>
  );
}
