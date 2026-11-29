"use client";

// Os botões de "Hoje eu estou cuidando" e a faixa que fica no alto enquanto vale.

import { useCallback, useEffect } from "react";
import { usePathname } from "next/navigation";
import { RoleProvider, useRole } from "@/lib/role-context";
import { COOKIE_MODO, semModo, textoDoModo, type Vista } from "@/lib/modo-cuidar";
import { hojeBR } from "@/lib/medicacao";

function guardar(valor: string | null) {
  document.cookie = `${COOKIE_MODO}=${valor ?? ""}; path=/; samesite=lax; max-age=${valor ? 86400 : 0}`;
}

// Recarrega por inteiro para todas as telas começarem de novo com a nova vista. Se houver
// gravação em andamento, o navegador pergunta antes de sair.
// eslint-disable-next-line @next/next/no-location-assign-relative-destination
const irParaOPainel = () => window.location.assign("/painel");

function useTrocarVista() {
  const usuarioId = useRole()?.usuarioId ?? "";
  return useCallback(
    (vista: Vista | null) => {
      guardar(vista ? textoDoModo(usuarioId, hojeBR(), vista) : null);
      irParaOPainel();
    },
    [usuarioId],
  );
}

/** No painel da família. */
export function BotaoCuidar() {
  const trocar = useTrocarVista();
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={() => trocar("cuidar")}
        className="flex min-h-14 items-center justify-center rounded-2xl border-2 border-primary bg-card px-4 text-base font-semibold text-ink hover:bg-panel sm:w-fit"
      >
        Hoje eu estou cuidando
      </button>
      <p className="text-xs text-subtle">Mostra as telas de quem cuida, só neste aparelho. Ninguém é avisado.</p>
    </div>
  );
}

export function FaixaCuidando() {
  const modo = useRole()?.modoCuidar;
  const trocar = useTrocarVista();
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
  const cuidando = modo.vista === "cuidar";

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-primary/40 bg-primary-soft px-4 py-2">
      <p className="text-base font-semibold text-ink">Você está cuidando hoje</p>
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => trocar(cuidando ? "familia" : "cuidar")}
          className="min-h-11 text-sm font-medium text-primary underline underline-offset-4"
        >
          {cuidando ? "Ver como família" : "Voltar a cuidar"}
        </button>
        <button
          type="button"
          onClick={() => trocar(null)}
          className="min-h-11 rounded-lg border border-line bg-card px-4 text-sm font-medium text-ink hover:bg-panel"
        >
          Terminei
        </button>
      </div>
    </div>
  );
}

/** Para o que é da pessoa como ela é, mesmo cuidando: o que o administrador precisa revisar. */
export function ComoDeVerdade({ children }: { children: React.ReactNode }) {
  const membership = useRole();
  return <RoleProvider membership={membership ? semModo(membership) : null}>{children}</RoleProvider>;
}
