// "Hoje eu estou cuidando": alguém da família vê o aplicativo como quem cuida. Vale só neste
// aparelho (um cookie), até "Terminei" ou a meia-noite, e ninguém é avisado.
//
// O modo só muda a tela. O papel de verdade continua vindo do banco, que é quem decide o
// que cada pessoa pode fazer; o cookie nunca dá permissão, só escolhe o que aparece.

import type { Membership } from "./roles";

export const COOKIE_MODO = "guardiao_cuidar";

/** cuidar = telas de quem cuida; familia = espiando o painel da família sem terminar. */
export type Vista = "cuidar" | "familia";

export const textoDoModo = (usuarioId: string, dia: string, vista: Vista) => `${usuarioId}.${dia}.${vista}`;

/** A vista guardada, só se for desta pessoa e de hoje. */
export function lerModo(valor: string | undefined, usuarioId: string, hoje: string): Vista | null {
  const [dono, dia, vista] = (valor ?? "").split(".");
  if (dono !== usuarioId || dia !== hoje) return null;
  return vista === "cuidar" || vista === "familia" ? vista : null;
}

/** Só a família assume o cuidado. Na vista de cuidar, a tela é a de quem cuida, sem os botões de administrador. */
export function aplicarModo(real: Membership, vista: Vista | null, hoje: string): Membership {
  if (!vista || real.role !== "familiar") return real;
  const modoCuidar = { vista, dia: hoje, real: { role: real.role, admin: real.admin } };
  return vista === "cuidar" ? { ...real, role: "cuidador", admin: false, modoCuidar } : { ...real, modoCuidar };
}

/** A pessoa como ela é, para o que continua valendo durante o modo (revisões do administrador). */
export function semModo(m: Membership): Membership {
  if (!m.modoCuidar) return m;
  const { modoCuidar, ...resto } = m;
  return { ...resto, ...modoCuidar.real };
}
