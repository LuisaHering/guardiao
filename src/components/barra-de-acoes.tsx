// As ações de um item (abrir, corrigir, apagar) em uma barra: partes iguais, ícone em cima
// do nome, e o que apaga em vermelho. Confirmações abrem numa linha inteira, abaixo.

import Link from "next/link";
import { cn } from "@/lib/cn";

const CAMINHOS = {
  arquivo: ["M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z", "M14 2v6h6", "M8 13h8", "M8 17h5"],
  lapis: ["M12 20h9", "M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"],
  lixo: ["M3 6h18", "M8 6V4h8v2", "M19 6l-1 14H6L5 6", "M10 11v5", "M14 11v5"],
  calendario: ["M4 5h16v16H4Z", "M16 3v4", "M8 3v4", "M4 11h16"],
  cancelar: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "m15 9-6 6", "m9 9 6 6"],
  feito: ["M20 6 9 17l-5-5"],
  grafico: ["M3 3v18h18", "m7 15 4-4 3 3 5-6"],
  remedio: ["m10.5 20.5 10-10a4.95 4.95 0 0 0-7-7l-10 10a4.95 4.95 0 0 0 7 7Z", "m8.5 8.5 7 7"],
  exame: ["M9 3h6", "M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3", "M7 15h10"],
  seta: ["m9 18 6-6-6-6"],
};

export type NomeDoIcone = keyof typeof CAMINHOS;

export function Icone({ nome, tamanho = 22 }: { nome: NomeDoIcone; tamanho?: number }) {
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
      {CAMINHOS[nome].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

export const CELULA = "celula flex min-w-0 flex-1 basis-0 flex-col border-l border-line first:border-l-0";
/** para o que abre dentro da barra (confirmação, aviso): linha inteira, abaixo dos botões */
export const LINHA_INTEIRA = "order-last m-2 basis-full";

export const segmento = (perigo?: boolean) =>
  cn(
    "flex min-h-16 w-full flex-1 flex-col items-center justify-center gap-1 px-1 py-2 text-center text-sm font-medium leading-tight hover:bg-panel disabled:opacity-50",
    perigo ? "text-danger" : "text-ink",
  );

// Com uma ação só, a barra fica pequena e no meio: sozinha e larga, um "apagar" viraria o
// botão mais chamativo da tela.
const SOZINHA =
  "[&:has(>.celula:only-child)]:w-fit [&:has(>.celula:only-child)]:self-center [&>.celula:only-child>button]:min-h-11 [&>.celula:only-child>button]:flex-row [&>.celula:only-child>button]:gap-2 [&>.celula:only-child>button]:px-4";

export function BarraDeAcoes({ children }: { children: React.ReactNode }) {
  return (
    <div className={cn("flex flex-wrap overflow-hidden rounded-xl border border-line bg-card empty:hidden", SOZINHA)}>
      {children}
    </div>
  );
}

type AcaoProps = {
  icone: NomeDoIcone;
  rotulo: string;
  perigo?: boolean;
  disabled?: boolean;
  aberta?: boolean;
  onClick: () => void;
};

export function Acao({ icone, rotulo, perigo, disabled, aberta, onClick }: AcaoProps) {
  return (
    <div className={CELULA}>
      <button type="button" disabled={disabled} aria-expanded={aberta} onClick={onClick} className={segmento(perigo)}>
        <Icone nome={icone} />
        {rotulo}
      </button>
    </div>
  );
}

/** `fora`: abre em outra aba (um arquivo). */
export function AcaoLink({ icone, rotulo, href, fora }: { icone: NomeDoIcone; rotulo: string; href: string; fora?: boolean }) {
  const conteudo = (
    <>
      <Icone nome={icone} />
      {rotulo}
    </>
  );
  return (
    <div className={CELULA}>
      {fora ? (
        <a href={href} target="_blank" rel="noreferrer" className={segmento()}>
          {conteudo}
        </a>
      ) : (
        <Link href={href} className={segmento()}>
          {conteudo}
        </Link>
      )}
    </div>
  );
}
