"use client";

// Falar e ouvir, para quem digita com dificuldade. "Falar" usa o reconhecimento de voz do
// navegador (no Android, o áudio pode ir ao Google para virar texto). Antes de enviar, a
// pessoa vê o que foi entendido: um erro de escuta viraria informação de saúde errada.
// A escuta é a mesma no botão do início e no microfone do chat.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";

type Reconhecimento = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type ComVoz = { SpeechRecognition?: new () => Reconhecimento; webkitSpeechRecognition?: new () => Reconhecimento };

const reconhecedor = () => {
  const w = window as unknown as ComVoz;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

// o que o aparelho sabe fazer não muda com a tela aberta
const semAvisos = () => () => {};

function Microfone() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <path d="M12 19v3" />
    </svg>
  );
}

/** Liga e desliga a escuta. `aoEntender` recebe o texto enquanto a pessoa fala. */
function useEscuta(aoEntender: (texto: string) => void) {
  const temVoz = useSyncExternalStore(semAvisos, () => !!reconhecedor(), () => false);
  const [ouvindo, setOuvindo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const atual = useRef<Reconhecimento | null>(null);

  useEffect(() => () => atual.current?.abort(), []);

  function ouvir() {
    const Voz = reconhecedor();
    if (!Voz) return;
    window.speechSynthesis?.cancel();
    const r = new Voz();
    r.lang = "pt-BR";
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e) => aoEntender(Array.from(e.results, (x) => x[0].transcript).join(" ").trim());
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") setErro("Para falar, permita o uso do microfone.");
      else if (e.error !== "aborted") setErro("Não consegui ouvir. Toque e fale de novo.");
    };
    r.onend = () => setOuvindo(false);
    atual.current = r;
    setErro(null);
    aoEntender("");
    setOuvindo(true);
    try {
      r.start();
    } catch {
      setOuvindo(false);
      setErro("Não consegui ligar o microfone. Tente de novo.");
    }
  }

  return { temVoz, ouvindo, erro, ouvir, parar: () => atual.current?.stop() };
}

/** O botão grande da tela inicial: mostra o que entendeu antes de enviar. */
export function BotaoFalar({ rotulo = "Falar", ocupado, aoEnviar }: { rotulo?: string; ocupado?: boolean; aoEnviar: (texto: string) => void }) {
  const [entendido, setEntendido] = useState("");
  const { temVoz, ouvindo, erro, ouvir, parar } = useEscuta(setEntendido);

  if (!temVoz) return null;

  if (entendido && !ouvindo) {
    return (
      <div className="flex flex-col gap-3 rounded-2xl border-2 border-primary p-4" role="group" aria-label="Conferir o que foi entendido">
        <p className="text-base text-subtle">Você disse:</p>
        <p className="text-xl text-ink">{entendido}</p>
        <Button
          variant="primary"
          disabled={ocupado}
          onClick={() => {
            const fala = entendido;
            setEntendido("");
            aoEnviar(fala);
          }}
          className="h-16 text-xl"
        >
          Enviar
        </Button>
        <button type="button" onClick={ouvir} className="min-h-11 self-center px-3 text-lg text-primary underline underline-offset-4">
          Falar de novo
        </button>
        <button type="button" onClick={() => setEntendido("")} className="min-h-11 self-center px-3 text-base text-subtle underline underline-offset-4">
          Cancelar
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={ocupado}
        onClick={ouvindo ? parar : ouvir}
        className={cn(
          "flex min-h-[72px] items-center justify-center gap-3 rounded-2xl border-2 border-primary px-4 text-xl font-semibold disabled:opacity-50",
          ouvindo ? "bg-primary text-white" : "bg-primary-soft text-primary",
        )}
      >
        <Microfone />
        {ouvindo ? "Estou ouvindo... toque quando terminar" : rotulo}
      </button>
      {ouvindo && entendido && <p className="text-center text-lg text-subtle">{entendido}</p>}
      {erro && <p className="text-center text-base text-danger" role="alert">{erro}</p>}
    </div>
  );
}

/** O microfone do chat: o que for entendido vai para a caixa de escrever, para conferir e enviar. */
export function BotaoMicrofone({ ocupado, aoEntender }: { ocupado?: boolean; aoEntender: (texto: string) => void }) {
  const { temVoz, ouvindo, erro, ouvir, parar } = useEscuta(aoEntender);
  if (!temVoz) return null;

  return (
    <>
      <button
        type="button"
        disabled={ocupado}
        onClick={ouvindo ? parar : ouvir}
        aria-label={ouvindo ? "Parar de ouvir" : "Falar"}
        aria-pressed={ouvindo}
        className={cn(
          "flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 border-primary disabled:opacity-50",
          ouvindo ? "bg-primary text-white" : "bg-primary-soft text-primary",
        )}
      >
        <Microfone />
      </button>
      {(ouvindo || erro) && (
        <p className={cn("order-last w-full text-center text-base", erro ? "text-danger" : "text-primary")} role="status">
          {erro ?? "Estou ouvindo..."}
        </p>
      )}
    </>
  );
}

export function BotaoOuvir({ texto }: { texto: string }) {
  const temFala = useSyncExternalStore(semAvisos, () => "speechSynthesis" in window, () => false);
  useEffect(() => () => window.speechSynthesis?.cancel(), [texto]);
  if (!temFala) return null;

  return (
    <button
      type="button"
      onClick={() => {
        window.speechSynthesis.cancel();
        const fala = new SpeechSynthesisUtterance(texto);
        fala.lang = "pt-BR";
        fala.rate = 0.9;
        window.speechSynthesis.speak(fala);
      }}
      className="flex min-h-12 w-fit items-center gap-2 text-lg font-medium text-primary underline underline-offset-4"
    >
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M11 5 6 9H2v6h4l5 4V5Z" />
        <path d="M15.5 8.5a5 5 0 0 1 0 7" />
        <path d="M19 5a10 10 0 0 1 0 14" />
      </svg>
      Ouvir
    </button>
  );
}
