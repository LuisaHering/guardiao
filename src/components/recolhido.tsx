"use client";

// O que já foi registrado fica fechado nas telas de quem cuida: ali vale uma pergunta por vez.

import { useState } from "react";
import { cn } from "@/lib/cn";

export function Recolhido({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  const [aberto, setAberto] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        aria-expanded={aberto}
        onClick={() => setAberto((a) => !a)}
        className="flex min-h-14 items-center justify-between gap-2 rounded-xl bg-panel px-4 text-left text-base font-medium text-ink"
      >
        {rotulo}
        <span className={cn("text-xl text-subtle transition-transform", aberto && "rotate-90")} aria-hidden>›</span>
      </button>
      {aberto && children}
    </div>
  );
}
