"use client";

// Para que gráfico vai cada linha lida do laudo, com a chance de mudar antes de guardar.
// É aqui que se evita o mesmo item aparecer duas vezes.

import { useState } from "react";
import { Button } from "@/components/ui";
import { candidatosPara, type AnalitoConhecido, type LinhaDeResultado } from "@/lib/analitos";

type Props = {
  linha: LinhaDeResultado;
  /** o item que a linha vai usar; vazio = vai criar um novo */
  destino: AnalitoConhecido | undefined;
  analitos: AnalitoConhecido[];
  /** com problema na linha, não promete o que vai acontecer */
  comErro?: boolean;
  onEscolher: (analitoId: string | null, comoNovo: boolean) => void;
};

export function DestinoDoItem({ linha, destino, analitos, comErro, onEscolher }: Props) {
  const [aberto, setAberto] = useState(false);
  const opcoes = candidatosPara(linha, analitos)
    .filter((a) => a.id !== destino?.id)
    .sort((a, b) => a.nome_canonico.localeCompare(b.nome_canonico, "pt-BR"));

  const escolher = (analitoId: string | null, comoNovo: boolean) => {
    onEscolher(analitoId, comoNovo);
    setAberto(false);
  };

  return (
    <div className="flex w-full flex-col gap-2">
      <p className="text-sm text-ink">
        {destino ? (
          <>
            Vai para o gráfico <strong>{destino.nome_canonico}</strong>
          </>
        ) : (
          comErro ? "Item novo" : "Item novo, vai criar um gráfico separado"
        )}
        {" · "}
        <button
          type="button"
          aria-expanded={aberto}
          onClick={() => setAberto((a) => !a)}
          className="font-medium text-primary underline underline-offset-4"
        >
          {aberto ? "Fechar" : "Mudar"}
        </button>
      </p>
      {aberto && (
        <div className="flex flex-col gap-2 rounded-lg bg-panel p-3">
          <p className="text-sm font-medium text-ink">É o mesmo que algum destes?</p>
          {opcoes.map((a) => (
            <Button key={a.id} className="h-auto min-h-11 justify-start py-2 text-left" onClick={() => escolher(a.id, false)}>
              {a.nome_canonico}
              {a.unidade_canonica ? ` (${a.unidade_canonica})` : ""}
            </Button>
          ))}
          {opcoes.length === 0 && <p className="text-sm text-subtle">Nenhum outro item guardado usa essa unidade.</p>}
          {destino && (
            <Button variant="ghost" className="h-11 justify-start" onClick={() => escolher(null, true)}>
              Não, é um item novo
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
