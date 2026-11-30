"use client";

// "Vou cuidar hoje": a linha no painel da família que liga o modo, e a linha fina no alto
// que mostra que ele está ligado. Nenhuma das duas disputa atenção com o resto da tela.

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui";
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

/** Explica o que muda antes de ligar o modo: nada acontece sem a confirmação. */
function ConfirmarModoCuidar({ admin, confirmar, cancelar }: { admin: boolean; confirmar: () => void; cancelar: () => void }) {
  const [entrando, setEntrando] = useState(false);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancelar();
    };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [cancelar]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-4 sm:items-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) cancelar();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cuidar-titulo"
        className="flex max-h-full w-full max-w-md flex-col gap-4 overflow-y-auto rounded-2xl border border-line bg-card p-5 shadow-xl"
      >
        <h2 id="cuidar-titulo" className="text-2xl font-bold leading-tight text-ink">
          Vai cuidar hoje?
        </h2>
        <ul className="flex list-disc flex-col gap-2 pl-5 text-base text-ink">
          <li>O aplicativo passa a mostrar as telas de quem cuida{admin ? ", sem os botões de administrador" : ""}.</li>
          <li>O que você registrar sai com o seu nome.</li>
          <li>Vale só neste aparelho, e ninguém é avisado.</li>
          <li>Para voltar, toque em &quot;Sair&quot; no alto da tela. À meia-noite, o modo acaba sozinho.</li>
        </ul>
        <Button
          variant="primary"
          disabled={entrando}
          onClick={() => {
            setEntrando(true);
            confirmar();
          }}
          className="h-14 text-lg"
        >
          {entrando ? "Abrindo..." : "Sim, vou cuidar hoje"}
        </Button>
        <button
          type="button"
          autoFocus
          onClick={cancelar}
          className="min-h-11 self-center px-3 text-sm text-subtle underline underline-offset-4"
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}

/** No painel da família, logo abaixo de como a pessoa está. */
export function LinhaVouCuidar() {
  const membership = useRole();
  const usuarioId = membership?.usuarioId ?? "";
  const [perguntando, setPerguntando] = useState(false);
  const cancelar = useCallback(() => setPerguntando(false), []);

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setPerguntando(true)}
        className="flex min-h-11 w-full items-center justify-between gap-2 border-b border-line px-1 text-left text-sm text-ink hover:bg-panel"
      >
        Vou cuidar hoje
        <span className="text-lg text-subtle" aria-hidden>›</span>
      </button>
      {perguntando && (
        <ConfirmarModoCuidar
          admin={!!membership?.admin}
          cancelar={cancelar}
          confirmar={() => {
            guardar(textoDoModo(usuarioId, hojeBR()));
            irParaOPainel();
          }}
        />
      )}
    </>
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
