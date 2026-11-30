"use client";

// "Vou cuidar hoje": a linha no painel da família que liga o modo, e a linha fina no alto
// que mostra que ele está ligado. Nenhuma das duas disputa atenção com o resto da tela.

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { RoleProvider, useRole } from "@/lib/role-context";
import { COOKIE_MODO, semModo, textoDoModo } from "@/lib/modo-cuidar";
import { hojeBR } from "@/lib/medicacao";

function guardar(valor: string | null) {
  document.cookie = `${COOKIE_MODO}=${valor ?? ""}; path=/; samesite=lax; max-age=${valor ? 86400 : 0}`;
}

// Recarrega por inteiro para todas as telas começarem de novo com a nova vista. Se houver
// gravação em andamento, o navegador pergunta antes de sair.
// eslint-disable-next-line @next/next/no-location-assign-relative-destination
const irParaOPainel = () => window.location.assign("/painel");

/** No painel da família, logo abaixo de como a pessoa está. */
export function LinhaVouCuidar() {
  const usuarioId = useRole()?.usuarioId ?? "";
  return (
    <button
      type="button"
      onClick={() => {
        guardar(textoDoModo(usuarioId, hojeBR()));
        irParaOPainel();
      }}
      className="flex min-h-11 w-full items-center justify-between gap-2 border-b border-line px-1 text-left text-sm text-ink hover:bg-panel"
    >
      Vou cuidar hoje
      <span className="text-lg text-subtle" aria-hidden>›</span>
    </button>
  );
}

export function LinhaModoCuidar() {
  const modo = useRole()?.modoCuidar;
  const pathname = usePathname();
  const dia = modo?.dia;

  // Acaba à meia-noite. A conferência é ao trocar de tela ou voltar ao aplicativo, e não
  // por relógio, para não apagar o que alguém está escrevendo.
  useEffect(() => {
    if (!dia) return;
    const conferir = () => {
      if (document.visibilityState === "visible" && hojeBR() !== dia) {
        guardar(null);
        window.location.reload();
      }
    };
    conferir();
    document.addEventListener("visibilitychange", conferir);
    return () => document.removeEventListener("visibilitychange", conferir);
  }, [dia, pathname]);

  if (!modo) return null;

  return (
    <div className="flex items-center justify-between gap-3 bg-primary-soft px-4 text-sm text-primary">
      <p className="font-medium">Modo cuidar</p>
      <button
        type="button"
        onClick={() => {
          guardar(null);
          irParaOPainel();
        }}
        aria-label="Sair do modo cuidar"
        className="min-h-9 px-2 underline underline-offset-4"
      >
        Sair
      </button>
    </div>
  );
}

/** Para o que é da pessoa como ela é, mesmo cuidando: o que o administrador precisa revisar. */
export function ComoDeVerdade({ children }: { children: React.ReactNode }) {
  const membership = useRole();
  return <RoleProvider membership={membership ? semModo(membership) : null}>{children}</RoleProvider>;
}
