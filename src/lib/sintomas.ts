// As opções de um sintoma, iguais no formulário da família e nas perguntas de quem cuida.

export const DURACOES: { valor: string; rotulo: string }[] = [
  { valor: "hoje", rotulo: "Começou hoje" },
  { valor: "alguns_dias", rotulo: "Alguns dias" },
  { valor: "algumas_semanas", rotulo: "Algumas semanas" },
  { valor: "meses_ou_mais", rotulo: "Meses ou mais" },
];

/** A gravidade de 1 a 5 dita em palavras, para quem responde uma pergunta por vez. */
export const FORCAS: { valor: number; rotulo: string }[] = [
  { valor: 1, rotulo: "Bem fraco" },
  { valor: 2, rotulo: "Fraco" },
  { valor: 3, rotulo: "Mais ou menos" },
  { valor: 4, rotulo: "Forte" },
  { valor: 5, rotulo: "Muito forte" },
];

export const rotuloDuracao = (v: string | null) => DURACOES.find((d) => d.valor === v)?.rotulo ?? null;
export const rotuloForca = (v: number | null) => FORCAS.find((f) => f.valor === v)?.rotulo ?? null;
