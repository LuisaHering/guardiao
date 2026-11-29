// O alerta de um pedido para a família leva até ele. O texto guardado no banco termina em
// "Abra Pedidos da família."; na tela, essa frase vira o link.

import Link from "next/link";

export const semConviteParaAbrir = (texto: string) => texto.replace(/\s*Abra Pedidos da família\.$/, "");

export function IrAoPedido() {
  return (
    <Link href="/familia" className="inline-flex min-h-11 w-fit items-center text-sm font-medium text-primary underline underline-offset-4">
      Abrir o pedido
    </Link>
  );
}
