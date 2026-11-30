// A conversa diária com a própria pessoa cuidada. A conversa é livre: a IA escuta, segue o
// assunto dela e vai conhecendo o que queremos saber, sem questionário. O aplicativo fica
// com os freios: sabe o que ainda falta, conta as falas do dia, começa a despedida perto do
// teto e, no fim, não deixa sair outra pergunta.

export type Assunto =
  | "estado" | "dor" | "sono" | "comida" | "remedio"
  | "trato" | "gostos" | "rotina" | "pessoas" | "trabalho" | "sentimentos" | "historia";

export type Fase = "conversa" | "fim" | "urgente" | "solta";

/** Fica guardado em cada fala do Guardião: é o que permite contar o dia. */
export type Marca = {
  fase: Fase;
  /** sobre o que a pessoa contou na fala anterior */
  descobertos?: Assunto[];
  /** a pergunta pronta que foi feita quando a IA não respondeu: não se repete */
  assunto?: Assunto;
  /** telefones para os botões de ligar, numa urgência */
  ligar?: string[];
};

export type Fala = { texto: string; marca: Marca };

/** Primeiro, como a pessoa está. */
export const ESSENCIAIS: Assunto[] = ["estado", "dor", "sono", "comida", "remedio"];
/** E quem ela é: quanto mais, melhor. Não há limite por dia; o freio é o teto de falas. */
export const DE_CONHECER: Assunto[] = ["trato", "gostos", "rotina", "pessoas", "trabalho", "sentimentos", "historia"];

/** Falas do Guardião por dia; a última é a despedida. */
export const TETO = 20;
/** Quantas falas antes da última ele já vai se despedindo. */
const DESPEDINDO = 2;
/** Respostas depois do fim, se a pessoa voltar a falar. */
const SOLTAS = 3;

/** Só para quando a IA não responde: a conversa não pode ficar muda. */
export const PERGUNTA: Record<Assunto, string> = {
  estado: "Como você está hoje?",
  dor: "Está com alguma dor ou algum incômodo?",
  sono: "Você dormiu bem?",
  comida: "Você comeu bem hoje?",
  remedio: "Você já tomou os remédios de agora?",
  trato: "Como você gosta de ser tratado?",
  gostos: "O que você mais gosta de comer?",
  rotina: "Como é um dia bom para você?",
  pessoas: "Quem são as pessoas mais importantes para você?",
  trabalho: "Com o que você trabalhava?",
  sentimentos: "O que tem deixado você alegre?",
  historia: "Quer me contar uma lembrança de quando você era mais novo?",
};

/** O que a IA precisa saber sobre cada assunto. */
export const SOBRE: Record<Assunto, string> = {
  estado: "como está se sentindo hoje, no corpo e no humor",
  dor: "dor, incômodo ou algo diferente do normal, retomando um sintoma que esteja em aberto",
  sono: "como dormiu",
  comida: "como comeu hoje",
  remedio: "se tomou os remédios que já passaram da hora",
  trato: "como gosta de ser tratada e o que a incomoda",
  gostos: "o que gosta e o que não gosta de comer, fazer, ver e ouvir",
  rotina: "como é a rotina e o que faz um dia ser bom",
  pessoas: "as pessoas importantes para ela",
  trabalho: "o que fazia no trabalho e os lugares onde viveu",
  sentimentos: "o que a alegra e o que a preocupa",
  historia: "lembranças e histórias da vida",
};

export const DESPEDIDA = "Obrigado pela conversa. Por hoje é isso. Quando quiser me contar algo, é só chamar.";
export const ATE_AMANHA = "Obrigado! Amanhã a gente conversa mais.";

export type Situacao = {
  /** falas do Guardião na conversa de hoje, sem contar as de depois do fim */
  falas: number;
  /** o que já se sabe hoje (ou já foi perguntado sem a IA) */
  sabidos: Assunto[];
  soltas: number;
  encerrada: boolean;
};

/** O que já aconteceu hoje, a partir das falas do Guardião. */
export function situacao(marcas: Marca[]): Situacao {
  const sabidos = marcas.flatMap((m) => [...(m.descobertos ?? []), ...(m.assunto ? [m.assunto] : [])]);
  return {
    falas: marcas.filter((m) => m.fase !== "solta").length,
    sabidos: [...new Set(sabidos)],
    soltas: marcas.filter((m) => m.fase === "solta").length,
    encerrada: marcas.some((m) => m.fase === "fim" || m.fase === "urgente"),
  };
}

export type Passo =
  /** `aindaNao` e `jaApareceram`: sobre quem a pessoa é, para puxar ou aprofundar */
  | { tipo: "conversar"; faltam: Assunto[]; aindaNao: Assunto[]; jaApareceram: Assunto[]; despedindo: boolean }
  /** a última fala do dia: despedida, sem pergunta */
  | { tipo: "encerrar" }
  /** já encerrou e a pessoa falou de novo: responde, sem puxar assunto */
  | { tipo: "solta" }
  | { tipo: "silencio" };

export function proximoPasso(s: Situacao, opcoes: { temRemedio: boolean; ordemConhecer?: Assunto[] }): Passo {
  if (s.encerrada) return s.soltas < SOLTAS ? { tipo: "solta" } : { tipo: "silencio" };
  const proxima = s.falas + 1;
  if (proxima >= TETO) return { tipo: "encerrar" };

  const falta = (a: Assunto) => !s.sabidos.includes(a);
  const faltam = ESSENCIAIS.filter((a) => (a !== "remedio" || opcoes.temRemedio) && falta(a));
  // o que já apareceu não sai: continua à mão para ir mais fundo
  const ordem = opcoes.ordemConhecer ?? DE_CONHECER;
  return {
    tipo: "conversar",
    faltam,
    aindaNao: ordem.filter(falta),
    jaApareceram: ordem.filter((a) => !falta(a)),
    despedindo: proxima >= TETO - DESPEDINDO,
  };
}

/** Os assuntos de conhecer, começando por aquilo que menos sabemos. Empate: a ordem da lista. */
export function ordemDeConhecer(quanto: Partial<Record<Assunto, number>>): Assunto[] {
  return [...DE_CONHECER].sort((a, b) => (quanto[a] ?? 0) - (quanto[b] ?? 0));
}

export type RespostaIA = {
  fala: string;
  descobertos: string[];
  quer_parar: boolean;
  urgente: boolean;
};

/** Tira as perguntas: é o que garante que a despedida não puxe mais assunto. */
export function semPerguntas(texto: string): string {
  return (texto.match(/[^.!?]+[.!?]*/g) ?? [])
    .map((f) => f.trim())
    .filter((f) => f && !f.endsWith("?"))
    .join(" ");
}

const ASSUNTOS = [...ESSENCIAIS, ...DE_CONHECER] as string[];

/**
 * A fala que vai para a tela. No meio da conversa vale o que a IA escreveu, inteiro. Sem a
 * IA, a conversa segue com uma pergunta pronta. A urgência é tratada antes.
 */
export function montarFala(passo: Passo, ia: RespostaIA | null): Fala {
  if (passo.tipo === "silencio") return { texto: ATE_AMANHA, marca: { fase: "solta" } };
  if (passo.tipo === "solta") return { texto: semPerguntas(ia?.fala ?? "") || "Obrigado por me contar.", marca: { fase: "solta" } };

  const descobertos = (ia?.descobertos ?? []).filter((a) => ASSUNTOS.includes(a)) as Assunto[];
  if (passo.tipo === "encerrar" || ia?.quer_parar) {
    return { texto: semPerguntas(ia?.fala ?? "") || DESPEDIDA, marca: { fase: "fim", descobertos } };
  }

  const texto = ia?.fala.trim();
  if (texto) return { texto, marca: { fase: "conversa", descobertos } };

  const assunto = passo.despedindo ? undefined : (passo.faltam[0] ?? passo.aindaNao[0]);
  return assunto ? { texto: PERGUNTA[assunto], marca: { fase: "conversa", assunto } } : { texto: DESPEDIDA, marca: { fase: "fim" } };
}

const simples = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

// só quando a resposta inteira é o pedido: "chega a doer quando ando" é um relato
const PARAR = /^(chega( por hoje)?|(pode |vamos )?parar( por (aqui|hoje))?|quero parar|nao quero (mais )?conversar|tchau( .{0,20})?)$/;

export const pedeParaParar = (texto: string) => PARAR.test(simples(texto));

const SINAIS_DE_CRISE = ["quero morrer", "me matar", "nao quero mais viver", "tirar a minha vida", "tirar minha vida"];
const SINAIS_DE_URGENCIA = [
  "dor no peito", "aperto no peito", "falta de ar", "nao consigo respirar", "desmaiei", "desmaiando",
  "bati a cabeca", "sangrando muito", "muito sangue", "fala enrolada", "nao consigo falar",
  "braco dormente", "lado do corpo dormente", "nao sinto o braco", "nao sinto a perna",
];

/** O sinal aparece e não vem negado logo antes ("não estou com falta de ar"). */
function afirmado(texto: string, sinal: string) {
  let i = texto.indexOf(sinal);
  while (i !== -1) {
    const antes = texto.slice(0, i).trim().split(" ").slice(-3);
    if (!antes.some((p) => ["nao", "sem", "nunca", "nenhuma", "nem"].includes(p))) return true;
    i = texto.indexOf(sinal, i + 1);
  }
  return false;
}

/**
 * Rede de segurança por regra, que não depende da IA. Não é diagnóstico: na dúvida, manda
 * pedir ajuda.
 */
export function sinalDeUrgencia(texto: string): "crise" | "saude" | null {
  const t = simples(texto);
  if (SINAIS_DE_CRISE.some((s) => afirmado(t, s))) return "crise";
  return SINAIS_DE_URGENCIA.some((s) => afirmado(t, s)) ? "saude" : null;
}

/** A fala da urgência é fixa. "Já avisei" só quando o aviso foi mesmo criado. */
export function falaDeUrgencia(tipo: "crise" | "saude", avisou: boolean): Fala {
  const aviso = avisou ? "Já avisei a sua família." : "Chame alguém da família agora.";
  return tipo === "crise"
    ? {
        texto: `Eu sinto muito que esteja assim. Você não precisa passar por isso sozinho. Ligue para o 188, o CVV, que atende a qualquer hora, ou para o 192. ${aviso}`,
        marca: { fase: "urgente", ligar: ["188", "192"] },
      }
    : { texto: `Isso pode ser urgente. Ligue agora para o 192 ou peça ajuda a quem estiver perto. ${aviso}`, marca: { fase: "urgente", ligar: ["192"] } };
}
