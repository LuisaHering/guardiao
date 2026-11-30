// "Vou cuidar hoje": alguém da família vê o aplicativo como quem cuida. Vale só neste
// aparelho (um cookie), até "Sair" ou a meia-noite, e ninguém é avisado.
//
// O modo só muda a tela. O papel de verdade continua vindo do banco, que é quem decide o
// que cada pessoa pode fazer; o cookie nunca dá permissão, só escolhe o que aparece.

import type { Membership } from "./roles";

export const COOKIE_MODO = "guardiao_cuidar";

export const textoDoModo = (usuarioId: string, dia: string) => `${usuarioId}.${dia}.cuidar`;

/** O modo está ligado? Só se o que foi guardado for desta pessoa e de hoje. */
export const estaCuidando = (valor: string | undefined, usuarioId: string, hoje: string) =>
  valor === textoDoModo(usuarioId, hoje);

/** Só a família assume o cuidado. A tela passa a ser a de quem cuida, sem os botões de administrador. */
export function aplicarModo(real: Membership, cuidando: boolean, hoje: string): Membership {
  if (!cuidando || real.role !== "familiar") return real;
  const modoCuidar = { dia: hoje, real: { role: real.role, admin: real.admin } };
  return { ...real, role: "cuidador", admin: false, modoCuidar };
}

/** A pessoa como ela é, para o que continua valendo durante o modo (revisões do administrador). */
export function semModo(m: Membership): Membership {
  if (!m.modoCuidar) return m;
  const { modoCuidar, ...resto } = m;
  return { ...resto, ...modoCuidar.real };
}
