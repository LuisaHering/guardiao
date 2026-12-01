// O dia de um registro, no horário de Brasília. Cortar o texto de um horário
// (iso.slice(0, 10)) pega o dia em UTC: o que foi registrado depois das 21h sai com a data
// do dia seguinte. Uma data sem horário ("2026-11-20") já é o dia certo e fica como está.

const diaEmBrasilia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });

/** aaaa-mm-dd */
export function diaBR(iso: string): string {
  return iso.length <= 10 ? iso : diaEmBrasilia.format(new Date(iso));
}

/** dd/mm/aaaa */
export function dataBR(iso: string): string {
  return diaBR(iso).split("-").reverse().join("/");
}

/**
 * Anos completos em `hoje` (aaaa-mm-dd, o dia de Brasília). Conta pelo texto: lida como
 * horário, uma data de nascimento volta um dia no Brasil e a idade erra na véspera.
 */
export function idadeEm(nascimento: string | null, hoje: string): number | null {
  if (!nascimento) return null;
  const [a, m, d] = nascimento.slice(0, 10).split("-").map(Number);
  const [ha, hm, hd] = hoje.split("-").map(Number);
  if (!a || !m || !d) return null;
  return ha - a - (hm < m || (hm === m && hd < d) ? 1 : 0);
}

/** O dia de hoje em Brasília (aaaa-mm-dd). */
export const hojeEmBrasilia = (agora: Date = new Date()) => diaEmBrasilia.format(agora);
