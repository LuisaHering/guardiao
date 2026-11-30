"use client";

// A tela inicial da própria pessoa cuidada: a pergunta do Guardião já na tela, e poucos
// botões grandes. O resto fica em "Mais opções".

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useRole } from "@/lib/role-context";
import { navFor } from "@/lib/roles";
import { horaBR } from "@/lib/medicacao";
import { BotaoFalar, BotaoOuvir } from "@/components/voz";
import { Recolhido } from "@/components/recolhido";
import { conversaDeHoje, falaNaTela, levarResposta } from "@/lib/conversa-idoso";
import { OPCOES, PERGUNTA, type Fala } from "@/lib/roteiro-idoso";
import { cn } from "@/lib/cn";

const PRIMEIRA: Fala = { texto: PERGUNTA.estado, marca: { fase: "essencial", assunto: "estado", opcoes: OPCOES.estado } };
/** o que já tem botão próprio nesta tela não se repete em "Mais opções" */
const COM_BOTAO = new Set(["/painel", "/conversa", "/familia"]);

const saudacao = () => {
  const hora = Number(horaBR().slice(0, 2));
  return hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
};

const grande = "flex min-h-[72px] items-center gap-4 rounded-2xl border-2 px-4 text-xl font-semibold";

function Atalho({ href, rotulo, caminhos, vermelho }: { href: string; rotulo: string; caminhos: string[]; vermelho?: boolean }) {
  return (
    <Link href={href} className={cn(grande, vermelho ? "border-danger bg-danger/10 text-danger" : "border-subtle/50 bg-card text-ink hover:bg-panel")}>
      <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
        {caminhos.map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
      {rotulo}
    </Link>
  );
}

export function InicioIdoso() {
  const membership = useRole();
  const idosoId = membership?.idosoId;
  const router = useRouter();
  const [fala, setFala] = useState<Fala | null>(null);

  useEffect(() => {
    if (!idosoId) return;
    let cancelado = false;
    (async () => {
      const { falas } = await conversaDeHoje(createClient(), idosoId);
      if (!cancelado) setFala(falaNaTela(falas) ?? PRIMEIRA);
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId]);

  if (!membership) return null;

  function responder(texto: string) {
    levarResposta(texto);
    router.push("/conversa");
  }

  // pergunta em aberto: dá para responder aqui mesmo
  const perguntando = !!fala && ["essencial", "conhecer", "extra"].includes(fala.marca.fase);
  const mais = navFor(membership).filter((i) => !COM_BOTAO.has(i.href));

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <h1 className="text-3xl font-semibold text-ink">
        {saudacao()}, {membership.idosoNome}!
      </h1>

      <section className="flex flex-col gap-3 rounded-2xl border-2 border-primary bg-card p-4" aria-label="Guardião">
        <p className="text-base font-medium text-primary">Guardião</p>
        {!fala ? (
          <p className="text-2xl text-subtle">Só um instante...</p>
        ) : perguntando ? (
          <>
            <p className="text-2xl font-semibold leading-snug text-ink">{fala.texto}</p>
            <BotaoOuvir texto={fala.texto} />
            {fala.marca.opcoes?.map((o) => (
              <button key={o} type="button" onClick={() => responder(o)} className="flex min-h-[64px] items-center justify-center rounded-2xl border-2 border-subtle/50 bg-card px-4 py-2 text-center text-xl font-medium text-ink hover:bg-panel">
                {o}
              </button>
            ))}
            <BotaoFalar rotulo="Responder falando" aoEnviar={responder} />
            <Link href="/conversa" className="min-h-11 self-center px-3 py-2 text-lg text-subtle underline underline-offset-4">
              Responder escrevendo
            </Link>
          </>
        ) : (
          <>
            <p className="text-2xl font-semibold leading-snug text-ink">
              {fala.marca.fase === "convite" ? fala.texto : "Já conversamos hoje. Quer me contar mais alguma coisa?"}
            </p>
            <Link href="/conversa" className="flex min-h-[72px] items-center justify-center rounded-2xl bg-primary px-4 text-center text-xl font-semibold text-white">
              Conversar com o Guardião
            </Link>
          </>
        )}
      </section>

      <Atalho href="/familia" rotulo="Falar com a família" caminhos={["M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2", "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z", "M23 21v-2a4 4 0 0 0-3-3.87", "M16 3.13a4 4 0 0 1 0 7.75"]} />
      <Atalho href="/hoje/remedios" rotulo="Meus remédios" caminhos={["m10.5 20.5 10-10a4.95 4.95 0 0 0-7-7l-10 10a4.95 4.95 0 0 0 7 7Z", "m8.5 8.5 7 7"]} />
      <Atalho href="/hoje/emergencia" rotulo="Preciso de ajuda" vermelho caminhos={["M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2.1Z"]} />

      <Recolhido variante="texto" rotulo="Mais opções">
        <ul className="flex flex-col">
          {mais.map((i) => (
            <li key={i.href}>
              <Link href={i.href} className="flex min-h-14 items-center justify-between gap-2 border-b border-line px-1 text-lg text-ink hover:bg-panel">
                {i.label}
                <span className="text-2xl text-subtle" aria-hidden>›</span>
              </Link>
            </li>
          ))}
        </ul>
      </Recolhido>
    </div>
  );
}
