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
