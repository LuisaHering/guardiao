// Alguns alertas levam direto ao assunto. Quando o texto guardado no banco manda a pessoa
// a uma tela ("Abra Pedidos da família."), na tela essa frase vira o link.

import Link from "next/link";
import { useRole } from "@/lib/role-context";

type Destino = { href: string; rotulo: string; frase?: RegExp };

export type ReferenciaDoAlerta = { tipo: string | null; referencia_tipo: string | null; referencia_id?: string | null };

function destinoDe(a: ReferenciaDoAlerta, admin = false): Destino | null {
  // só quem administra lê a conversa da pessoa cuidada; quem cuida recebe o aviso sem link
  if (a.tipo === "urgencia_conversa") {
    return admin && a.referencia_id ? { href: `/conversa?abrir=${a.referencia_id}`, rotulo: "Abrir a conversa" } : null;
  }
  if (a.referencia_tipo === "pedido_familia") return { href: "/familia", rotulo: "Abrir o pedido", frase: /\s*Abra Pedidos da família\.$/ };
  if (a.tipo === "documento_enviado") return { href: "/documentos", rotulo: "Abrir Documentos", frase: /\s*Veja em Documentos\.$/ };
  if (a.tipo === "sintoma_novo") return { href: "/sintomas", rotulo: "Ver os sintomas" };
  if (a.tipo === "propostas_conversa") return { href: "/conversa?revisar=1", rotulo: "Revisar os registros" };
  return null;
}

export function textoDoAlerta(texto: string, a: ReferenciaDoAlerta): string {
  const frase = destinoDe(a)?.frase;
  return frase ? texto.replace(frase, "") : texto;
}

export function IrAoAssunto({ alerta }: { alerta: ReferenciaDoAlerta }) {
  const destino = destinoDe(alerta, !!useRole()?.admin);
  if (!destino) return null;
  return (
    <Link href={destino.href} className="inline-flex min-h-11 w-fit items-center text-sm font-medium text-primary underline underline-offset-4">
      {destino.rotulo}
    </Link>
  );
}
