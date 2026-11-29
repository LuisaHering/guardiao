"use client";

import { useState } from "react";
import Link from "next/link";
import { useRole } from "@/lib/role-context";
import { EnviarFoto } from "@/components/papeis";
import { MeusEnvios } from "@/components/meus-envios";

/** Atalho da tela Hoje e de "Vamos ao médico": as mesmas opções que há em Documentos. */
export default function PapelNovoPage() {
  const membership = useRole();
  const [versao, setVersao] = useState(0);
  if (!membership?.idosoId) return null;

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <Link href="/painel" className="inline-flex h-11 w-fit items-center gap-2 rounded-lg border border-line bg-card px-4 text-base font-medium text-ink hover:bg-panel">
        <span aria-hidden>←</span> Voltar
      </Link>
      <h1 className="text-2xl font-semibold text-ink">Foto de um papel</h1>
      <EnviarFoto idosoId={membership.idosoId} onEnviado={() => setVersao((v) => v + 1)} />
      <MeusEnvios idosoId={membership.idosoId} versao={versao} />
    </div>
  );
}
