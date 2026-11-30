"use client";

// O que fica fechado até a pessoa pedir. "quadro" é o das telas de quem cuida (os registros
// antigos, para valer uma pergunta por vez); "linha" é o das seções da Visão 360; "texto" é
// o de um detalhe a mais dentro de uma seção.

import { useState } from "react";
import { cn } from "@/lib/cn";

type Props = {
  rotulo: React.ReactNode;
  variante?: "quadro" | "linha" | "texto";
  /** nome de uma seção da tela: maior que o que está dentro dela */
  grande?: boolean;
  /** já começa aberto (quem chegou por um link para esta parte) */
  abertoDeInicio?: boolean;
  children: React.ReactNode;
};

/** O nome da linha e, embaixo, o que ela guarda. */
export function TituloDeLinha({ titulo, resumo }: { titulo: string; resumo: string }) {
  return (
    <span className="flex flex-col py-1">
      {titulo}
      <span className="text-sm font-normal text-subtle">{resumo}</span>
    </span>
  );
}

export function Recolhido({ rotulo, variante = "quadro", grande = false, abertoDeInicio = false, children }: Props) {
  const [aberto, setAberto] = useState(abertoDeInicio);
  const linha = variante === "linha";
  const texto = variante === "texto";
  return (
    <div className={cn("flex flex-col gap-3", linha && "border-b border-line")}>
      <button
        type="button"
        aria-expanded={aberto}
        onClick={() => setAberto((a) => !a)}
        className={cn(
          "flex items-center gap-2 text-left font-medium",
          texto ? "min-h-11 w-fit text-sm text-primary" : "min-h-14 justify-between text-base text-ink",
          !texto && (linha ? "px-1 hover:bg-panel" : "rounded-xl bg-panel px-4"),
          grande && "text-lg",
        )}
      >
        {rotulo}
        <span className={cn("text-xl text-subtle transition-transform", aberto && "rotate-90")} aria-hidden>›</span>
      </button>
      {aberto && (linha ? <div className="flex flex-col gap-3 px-1 pb-4">{children}</div> : children)}
    </div>
  );
}
