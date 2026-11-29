"use client";

// "Este arquivo já foi enviado": aparece em qualquer tela que envie um papel. Não proíbe,
// quem envia decide.

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { definirPerguntaDeRepetido, quandoEnviado, rotuloEnvio, type Repetido } from "@/lib/documentos";

type Pendente = { envio: Repetido; responder: (enviarMesmoAssim: boolean) => void };

export function AvisoArquivoRepetido() {
  const [pendente, setPendente] = useState<Pendente | null>(null);
  const atual = useRef<Pendente | null>(null);

  useEffect(() => {
    definirPerguntaDeRepetido(
      (envio) =>
        new Promise<boolean>((resolve) => {
          // Uma pergunta por vez: a anterior fica como "não enviar".
          atual.current?.responder(false);
          const nova = { envio, responder: resolve };
          atual.current = nova;
          setPendente(nova);
        }),
    );
    return () => definirPerguntaDeRepetido(null);
  }, []);

  if (!pendente) return null;
  const { envio } = pendente;

  const responder = (valor: boolean) => {
    atual.current = null;
    setPendente(null);
    pendente.responder(valor);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 p-4 sm:items-center">
      <div role="alertdialog" aria-modal="true" aria-labelledby="repetido-titulo" className="flex w-full max-w-md flex-col gap-3 rounded-2xl border-2 border-warn bg-card p-5">
        <h2 id="repetido-titulo" className="text-2xl font-bold leading-tight text-ink">
          {envio.certeza ? "Este arquivo já foi enviado" : "Parece que este arquivo já foi enviado"}
        </h2>
        <p className="text-lg text-ink">
          {rotuloEnvio(envio.envio)}, em {quandoEnviado(envio.quando)}, por {envio.quem}.
        </p>
        <Button variant="primary" onClick={() => responder(false)} className="h-16 text-xl">Não enviar de novo</Button>
        <Button onClick={() => responder(true)} className="h-14 text-lg">É outro, enviar mesmo assim</Button>
      </div>
    </div>
  );
}
