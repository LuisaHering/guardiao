// O que a tela diz sobre quem é avisado de um sintoma ou de um "Doente" ou "Com dor". A
// regra é do banco: todos os familiares, menos quem registrou. Fica aqui, num lugar só,
// para as telas não dizerem coisas diferentes.

import type { Membership } from "./roles";

export function fraseDeAviso(m: Membership | null) {
  // quem é da família, inclusive cuidando hoje, não avisa a si mesmo: pode não haver mais ninguém
  const daFamilia = m?.role !== "cuidador" || !!m.modoCuidar;
  return {
    antes: daFamilia
      ? "Quando você salvar, os outros familiares, se houver, são avisados."
      : "Quando você salvar, a família é avisada.",
    depois: `${daFamilia ? "Se houver outros familiares, eles são avisados." : "A família foi avisada."} O aviso aparece quando abrirem o aplicativo.`,
  };
}
