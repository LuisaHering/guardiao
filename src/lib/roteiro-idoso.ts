// A conversa diária com a própria pessoa cuidada: o que perguntar, em que ordem e quando
// parar. Quem decide e conta é o aplicativo, não a IA: ela só escreve a frase. Assim o
// limite do dia vale mesmo que ela queira continuar.

export type Assunto = "estado" | "dor" | "sono" | "comida" | "remedio" | "trato" | "gostos" | "rotina" | "historia";

export type Fase = "essencial" | "conhecer" | "extra" | "convite" | "fim" | "urgente" | "solta";

/** Fica guardado em cada fala do Guardião: é o que permite contar o dia. */
export type Marca = {
  fase: Fase;
  assunto?: Assunto;
  /** assuntos que a fala anterior da pessoa já respondeu: não se perguntam de novo */
  cobertos?: Assunto[];
  /** respostas de um toque */
  opcoes?: string[];
  /** a pessoa quis continuar depois do convite */
  aceitou?: boolean;
  /** telefones para os botões de ligar, numa urgência */
  ligar?: string[];
};

export type Fala = { texto: string; marca: Marca };

/** Primeiro, como a pessoa está. */
export const ESSENCIAIS: Assunto[] = ["estado", "dor", "sono", "comida", "remedio"];
/** Depois, e só se ela quiser continuar, o que ainda não conhecemos dela. */
export const DE_CONHECER: Assunto[] = ["trato", "gostos", "rotina", "historia"];

/** Por dia. "extra" é a folga para quando a pessoa está engajada: no máximo 5 + 3 + 3. */
export const LIMITE = { essencial: 5, conhecer: 3, extra: 3, solta: 3 };

export const PERGUNTA: Record<Assunto, string> = {
  estado: "Como você está hoje?",
  dor: "Está com alguma dor ou algum incômodo?",
  sono: "Você dormiu bem?",
  comida: "Você comeu bem hoje?",
  remedio: "Você já tomou os remédios de agora?",
  trato: "Como você gosta de ser tratado?",
  gostos: "O que você mais gosta de comer?",
  rotina: "Como é um dia bom para você?",
  historia: "Quer me contar uma lembrança de quando você era mais novo?",
};

export const OPCOES: Record<Assunto, string[]> = {
  estado: ["Estou bem", "Mais ou menos", "Não estou bem"],
  dor: ["Não estou", "Um pouco", "Sim, bastante"],
  sono: ["Dormi bem", "Mais ou menos", "Dormi mal"],
  comida: ["Comi bem", "Comi pouco", "Ainda não comi"],
  remedio: ["Já tomei", "Ainda não"],
  trato: [],
  gostos: [],
  rotina: [],
  historia: [],
};

/** O que a IA precisa saber sobre cada assunto para fazer a pergunta. */
export const SOBRE: Record<Assunto, string> = {
  estado: "como a pessoa está se sentindo hoje, no corpo e no humor",
  dor: "dor, incômodo ou algo diferente do normal (retome um sintoma que esteja em aberto)",
  sono: "como dormiu",
  comida: "como comeu hoje",
  remedio: "se tomou os remédios que já passaram da hora e estão sem registro",
  trato: "como gosta de ser tratada, o que agrada e o que incomoda no cuidado",
  gostos: "o que gosta e o que não gosta de comer",
  rotina: "como é a rotina e o que faz um dia ser bom",
  historia: "uma lembrança ou história da vida",
};

export const CONVITE = "Obrigado por me contar. Quer conversar mais um pouquinho?";
export const OPCOES_DO_CONVITE = ["Quero conversar", "Agora não"];
export const DESPEDIDA = "Obrigado pela conversa. Por hoje é isso. Quando quiser me contar algo, é só chamar.";
export const ATE_AMANHA = "Obrigado! Amanhã a gente conversa mais.";

export type Situacao = {
  perguntados: Assunto[];
  cobertos: Assunto[];
  essencial: number;
  conhecer: number;
  extra: number;
  solta: number;
  convidou: boolean;
  aceitou: boolean;
  encerrada: boolean;
};

/** O que já aconteceu hoje, a partir das falas do Guardião. */
export function situacao(marcas: Marca[]): Situacao {
  const s: Situacao = {
    perguntados: [], cobertos: [], essencial: 0, conhecer: 0, extra: 0, solta: 0,
    convidou: false, aceitou: false, encerrada: false,
  };
  for (const m of marcas) {
    if (m.fase === "essencial" || m.fase === "conhecer") {
      s[m.fase] += 1;
      if (m.assunto) s.perguntados.push(m.assunto);
    }
    if (m.fase === "extra") s.extra += 1;
    if (m.fase === "solta") s.solta += 1;
    if (m.fase === "convite") s.convidou = true;
    if (m.fase === "fim" || m.fase === "urgente") s.encerrada = true;
    if (m.aceitou) s.aceitou = true;
    s.cobertos.push(...(m.cobertos ?? []));
  }
  return s;
}

/**
 * A situação no momento em que a pessoa respondeu. Responder ao convite (sem pedir para
 * parar) é aceitar continuar, e isso fica marcado na próxima fala do Guardião.
 */
export function situacaoAoResponder(marcas: Marca[]): { agora: Situacao; aceitando: boolean } {
  const agora = situacao(marcas);
  const aceitando = marcas.at(-1)?.fase === "convite";
  return { agora: aceitando ? { ...agora, aceitou: true } : agora, aceitando };
}

export type Passo =
  | { tipo: "perguntar"; fase: "essencial" | "conhecer"; candidatos: Assunto[] }
  /** mais uma, só se a pessoa estiver engajada */
  | { tipo: "esticar" }
  | { tipo: "convite" }
  | { tipo: "despedida" }
  /** já encerrou e a pessoa falou de novo: responde, sem puxar assunto */
  | { tipo: "solta" }
  | { tipo: "silencio" };

export function proximoPasso(s: Situacao, opcoes: { temRemedio: boolean; ordemConhecer?: Assunto[] }): Passo {
  if (s.encerrada) return s.solta < LIMITE.solta ? { tipo: "solta" } : { tipo: "silencio" };
  const falta = (a: Assunto) => !s.perguntados.includes(a) && !s.cobertos.includes(a);

  if (!s.convidou) {
    const candidatos = ESSENCIAIS.filter((a) => (a !== "remedio" || opcoes.temRemedio) && falta(a));
    return candidatos.length && s.essencial < LIMITE.essencial ? { tipo: "perguntar", fase: "essencial", candidatos } : { tipo: "convite" };
  }
  if (!s.aceitou) return { tipo: "despedida" };

  const candidatos = (opcoes.ordemConhecer ?? DE_CONHECER).filter(falta);
  if (candidatos.length && s.conhecer < LIMITE.conhecer) return { tipo: "perguntar", fase: "conhecer", candidatos };
  return s.extra < LIMITE.extra ? { tipo: "esticar" } : { tipo: "despedida" };
}

/** Os assuntos de conhecer, começando por aquilo que menos sabemos. Empate: a ordem da lista. */
export function ordemDeConhecer(quanto: Partial<Record<Assunto, number>>): Assunto[] {
  return [...DE_CONHECER].sort((a, b) => (quanto[a] ?? 0) - (quanto[b] ?? 0));
}

export type RespostaIA = {
  reacao: string;
  assuntos_cobertos: string[];
  assunto: string | null;
  pergunta: string | null;
  respostas_rapidas: string[];
  quer_parar: boolean;
  engajado: boolean;
  urgente: boolean;
};

/** A reação não pergunta nada: a única pergunta é a do assunto da vez. */
export function semPerguntas(texto: string): string {
  return (texto.match(/[^.!?]+[.!?]*/g) ?? [])
    .map((f) => f.trim())
    .filter((f) => f && !f.endsWith("?"))
    .join(" ");
}

/** Fica só a primeira pergunta. */
const umaPergunta = (texto: string) => {
  const i = texto.indexOf("?");
  return (i === -1 ? texto : texto.slice(0, i + 1)).trim();
};

const opcoesValidas = (lista: string[]) => lista.map((o) => o.trim()).filter((o) => o && o.length <= 40).slice(0, 3);

const juntar = (...partes: string[]) => partes.filter(Boolean).join(" ");

const palavras = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;

/**
 * Transforma o passo decidido (e, se houve, o que a IA escreveu) na fala que vai para a
 * tela. Sem a IA, a conversa segue com as perguntas prontas. A urgência é tratada antes.
 */
export function montarFala(passo: Passo, ia: RespostaIA | null, ultimaFala: string): Fala {
  const reacao = ia ? semPerguntas(ia.reacao) : "";
  const fim: Fala = { texto: juntar(reacao, DESPEDIDA), marca: { fase: "fim" } };
  const convite = (cobertos: Assunto[] = []): Fala => ({
    texto: juntar(reacao, CONVITE),
    marca: { fase: "convite", opcoes: OPCOES_DO_CONVITE, cobertos },
  });

  if (passo.tipo === "silencio") return { texto: ATE_AMANHA, marca: { fase: "solta" } };
  if (passo.tipo === "solta") return { texto: reacao || "Obrigado por me contar.", marca: { fase: "solta" } };
  if (ia?.quer_parar) return fim;
  if (passo.tipo === "despedida") return fim;
  if (passo.tipo === "convite") return convite();

  if (passo.tipo === "esticar") {
    // só estica quando a pessoa está contando coisas, não respondendo por monossílabos
    const pergunta = ia?.pergunta ? umaPergunta(ia.pergunta) : "";
    if (!ia?.engajado || !pergunta || palavras(ultimaFala) < 4) return fim;
    return { texto: juntar(reacao, pergunta), marca: { fase: "extra", opcoes: opcoesValidas(ia.respostas_rapidas) } };
  }

  const cobertos = passo.candidatos.filter((a) => ia?.assuntos_cobertos.includes(a));
  const restam = passo.candidatos.filter((a) => !cobertos.includes(a));
  if (!restam.length) {
    return passo.fase === "essencial" ? convite(cobertos) : { ...fim, marca: { fase: "fim", cobertos } };
  }
  const daIA = ia?.pergunta && restam.includes(ia.assunto as Assunto) ? umaPergunta(ia.pergunta) : "";
  const assunto = daIA ? (ia!.assunto as Assunto) : restam[0];
  const opcoes = daIA && ia ? opcoesValidas(ia.respostas_rapidas) : [];
  return {
    texto: juntar(reacao, daIA || PERGUNTA[assunto]),
    marca: { fase: passo.fase, assunto, cobertos, opcoes: opcoes.length ? opcoes : OPCOES[assunto] },
  };
}

const simples = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

const PARAR = /^(chega( por hoje)?|pode parar|quero parar|nao quero (mais )?conversar|agora nao|tchau)\b/;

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
