"use client";

// O que fica fechado até a pessoa pedir. "quadro" é o das telas de quem cuida (os registros
// antigos, para valer uma pergunta por vez); "linha" é o das seções da Visão 360.

import { useState } from "react";
import { cn } from "@/lib/cn";

type Props = {
  rotulo: string;
  variante?: "quadro" | "linha";
  /** já começa aberto (quem chegou por um link para esta parte) */
  abertoDeInicio?: boolean;
  children: React.ReactNode;
};

export function Recolhido({ rotulo, variante = "quadro", abertoDeInicio = false, children }: Props) {
  const [aberto, setAberto] = useState(abertoDeInicio);
  const linha = variante === "linha";
  return (
    <div className={cn("flex flex-col gap-3", linha && "border-b border-line")}>
      <button
        type="button"
        aria-expanded={aberto}
        onClick={() => setAberto((a) => !a)}
        className={cn(
          "flex min-h-14 items-center justify-between gap-2 text-left text-base font-medium text-ink",
          linha ? "px-1 hover:bg-panel" : "rounded-xl bg-panel px-4",
        )}
      >
        {rotulo}
        <span className={cn("text-xl text-subtle transition-transform", aberto && "rotate-90")} aria-hidden>›</span>
      </button>
      {aberto && (linha ? <div className="flex flex-col gap-3 px-1 pb-4">{children}</div> : children)}
    </div>
  );
}
