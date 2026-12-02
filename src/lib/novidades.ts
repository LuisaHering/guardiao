// "O que aconteceu", no painel da família: os registros viram frases, com quem fez.
// Montado por regra, sem IA: aparece na hora, não gasta cota e não inventa.
// Cada informação aparece uma vez só: o que já está no topo do painel não se repete aqui.
// Sem importações em tempo de execução, para os testes rodarem direto no Node.

export type Entrada = {
  id: string;
  data: string;
  autor_id: string | null;
  alimentacao: string | null;
  sono: string | null;
  ocorrencias: string | null;
  foto_url: string | null;
  legenda: string | null;
  /** como a pessoa estava, já com os emojis */
  humor: string | null;
  /** "Com dor: joelho" */
  queixa: string | null;
};

export type SintomaSolto = { id: string; data: string; autor_id: string | null; descricao: string; gravidade: number | null };

export type DoseFeita = {
  remedio: string;
  /** dia a que a dose se refere */
  data: string;
  horario: string;
  status: "dada" | "nao_dada";
  motivo: string | null;
  registrado_por: string | null;
  registrado_em: string;
};

export type TarefaFeita = {
  id: string;
  titulo: string;
  status: "feito" | "nao_consegui";
  nota: string | null;
  registrado_por: string | null;
  registrado_em: string;
};

export type Consulta = { id: string; created_at: string; autor_id: string | null; medico: string | null; especialidade: string | null };
/** `laudo`: o resumo de um laudo escrito, sem valores (lib/laudo). */
export type ExameGuardado = { id: string; created_at: string; autor_id: string | null; tipo: string | null; laudo?: boolean };
export type PedidoNovo = { id: string; created_at: string; criado_por: string | null; exames: string[] };

export type Registros = {
  entradas: Entrada[];
  sintomas: SintomaSolto[];
  doses: DoseFeita[];
  tarefas: TarefaFeita[];
  consultas: Consulta[];
  exames: ExameGuardado[];
  pedidos: PedidoNovo[];
};

export type Novidade = {
  id: string;
  quando: string;
  icone: string;
  titulo: string;
  detalhe: string | null;
  /** caminho da foto no armazenamento do diário */
  foto: string | null;
  atencao: boolean;
};

const FUSO = "America/Sao_Paulo";

/** O dia (AAAA-MM-DD) em que um instante caiu, no horário de Brasília. */
export const diaDe = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: FUSO }).format(new Date(iso));

export const horaDe = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

const diaMes = (dia: string) => dia.split("-").reverse().slice(0, 2).join("/");

/** "Hoje", "Ontem" ou "dd/mm". */
/** "hoje às 08:10", "ontem às 19:00" ou "22/11 às 19:10". */
export const quandoFoi = (iso: string, hoje: string): string => `${rotuloDoDia(diaDe(iso), hoje).toLowerCase()} às ${horaDe(iso)}`;

export function rotuloDoDia(dia: string, hoje: string): string {
  if (dia === hoje) return "Hoje";
  const ontem = new Date(`${hoje}T12:00:00Z`);
  ontem.setUTCDate(ontem.getUTCDate() - 1);
  return dia === ontem.toISOString().slice(0, 10) ? "Ontem" : diaMes(dia);
}

/** "da manhã", "da tarde", "da noite" ou "" quando o remédio não tem horário. */
function periodo(horario: string): string {
  if (horario === "manha") return "da manhã";
  if (horario === "tarde") return "da tarde";
  if (horario === "noite") return "da noite";
  const h = Number(horario.slice(0, 2));
  if (!horario || Number.isNaN(h)) return "";
  return h < 12 ? "da manhã" : h < 18 ? "da tarde" : "da noite";
}

const MOTIVO: Record<string, string> = {
  esqueceu: "foi esquecido",
  recusou: "não quis tomar",
  efeito_adverso: "passou mal",
  acabou: "o remédio acabou",
  outro: "outro motivo",
};

export const temRelato = (e: Entrada) => !!(e.alimentacao || e.sono || e.ocorrencias || e.humor || e.queixa);

/** A foto que vai para o topo do painel: a mais recente. */
export function fotoEmDestaque(entradas: Entrada[]): Entrada | null {
  return entradas.filter((e) => e.foto_url).sort((a, b) => b.data.localeCompare(a.data))[0] ?? null;
}

/** Um humor guardado sem anotação do diário (por exemplo, o aceito a partir de uma conversa). */
export type HumorAvulso = { data: string; humor: string };

/**
 * Como a pessoa estava, no registro mais recente de hoje, venha ele de uma anotação do
 * diário ou avulso. `id` é o da anotação; null quando é avulso.
 */
export function humorDeHoje(
  entradas: Entrada[],
  hoje: string,
  avulsos: HumorAvulso[] = [],
): { id: string | null; data: string; humor: string } | null {
  const todos = [
    ...entradas.flatMap((e) => (e.humor ? [{ id: e.id as string | null, data: e.data, humor: e.humor }] : [])),
    ...avulsos.map((h) => ({ id: null, data: h.data, humor: h.humor })),
  ];
  return (
    todos.filter((h) => diaDe(h.data) === hoje).sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime())[0] ?? null
  );
}

type Opcoes = {
  /** nome de quem fez, já como deve aparecer ("Você", primeiro nome) */
  nome: (id: string | null) => string;
  /** entrada cuja foto já está no topo */
  fotoNoTopo?: string | null;
  /** entrada cujo humor já está no topo */
  humorNoTopo?: string | null;
};

export function montarNovidades(r: Registros, { nome, fotoNoTopo, humorNoTopo }: Opcoes): Novidade[] {
  const lista: Novidade[] = [];
  const nova = (n: Partial<Novidade> & Pick<Novidade, "id" | "quando" | "icone" | "titulo">) =>
    lista.push({ detalhe: null, foto: null, atencao: false, ...n });
  const juntar = (partes: (string | null | false | undefined)[]) => partes.filter(Boolean).join(" · ") || null;

  for (const e of r.entradas) {
    const foto = e.foto_url && e.id !== fotoNoTopo ? e.foto_url : null;
    if (!temRelato(e)) {
      if (foto) {
        nova({ id: `foto-${e.id}`, quando: e.data, icone: "📷", titulo: `${nome(e.autor_id)} mandou uma foto`, detalhe: e.legenda, foto });
      }
      continue;
    }
    if (e.queixa) {
      // A queixa tem linha própria, em destaque.
      nova({ id: `queixa-${e.id}`, quando: e.data, icone: "😣", titulo: e.queixa, detalhe: nome(e.autor_id), atencao: true });
    }
    nova({
      id: `dia-${e.id}`,
      quando: e.data,
      icone: "📝",
      titulo: `${nome(e.autor_id)} contou como foi o dia`,
      detalhe: juntar([
        e.id !== humorNoTopo && e.humor,
        e.alimentacao && `Comida: ${e.alimentacao}`,
        e.sono && `Sono: ${e.sono}`,
        e.ocorrencias,
        e.legenda,
      ]),
      foto,
    });
  }

  for (const s of r.sintomas) {
    nova({
      id: `sintoma-${s.id}`,
      quando: s.data,
      icone: "🩺",
      titulo: s.descricao,
      detalhe: juntar([`Sintoma registrado por ${nome(s.autor_id)}`, s.gravidade ? `gravidade ${s.gravidade} de 5` : null]),
      atencao: true,
    });
  }

  // Remédios dados juntos (mesma pessoa, mesmo dia, mesmo período) viram uma linha só.
  const grupos = new Map<string, DoseFeita[]>();
  for (const d of r.doses) {
    if (d.status !== "dada") {
      nova({
        id: `naodada-${d.remedio}-${d.data}-${d.horario}`,
        quando: d.registrado_em,
        icone: "⚠️",
        titulo: `${d.remedio} não foi dado`,
        detalhe: juntar([d.motivo ? (MOTIVO[d.motivo] ?? d.motivo) : null, nome(d.registrado_por)]),
        atencao: true,
      });
      continue;
    }
    const chave = `${d.data}|${diaDe(d.registrado_em)}|${d.registrado_por}|${periodo(d.horario)}`;
    grupos.set(chave, [...(grupos.get(chave) ?? []), d]);
  }
  for (const [chave, doses] of grupos) {
    const ultima = doses.reduce((a, b) => (a.registrado_em > b.registrado_em ? a : b));
    const nomes = [...new Set(doses.map((d) => d.remedio))];
    const quandoDoDia = periodo(ultima.horario);
    const atrasada = ultima.data !== diaDe(ultima.registrado_em);
    nova({
      id: `doses-${chave}`,
      quando: ultima.registrado_em,
      icone: "💊",
      titulo:
        nomes.length === 1
          ? `${nome(ultima.registrado_por)} deu ${nomes[0]}`
          : `${nome(ultima.registrado_por)} deu os remédios${quandoDoDia ? ` ${quandoDoDia}` : ""}`,
      detalhe: juntar([nomes.length > 1 ? nomes.join(", ") : null, atrasada ? `dose de ${diaMes(ultima.data)}` : null]),
    });
  }

  for (const t of r.tarefas) {
    const feito = t.status === "feito";
    nova({
      id: `tarefa-${t.id}`,
      quando: t.registrado_em,
      icone: feito ? "✅" : "⚠️",
      titulo: `${nome(t.registrado_por)} ${feito ? "fez" : "não conseguiu fazer"}: ${t.titulo}`,
      detalhe: t.nota,
      atencao: !feito,
    });
  }

  for (const c of r.consultas) {
    nova({
      id: `consulta-${c.id}`,
      quando: c.created_at,
      icone: "🏥",
      titulo: `${nome(c.autor_id)} registrou uma consulta`,
      detalhe: juntar([c.medico, c.especialidade]),
    });
  }

  for (const x of r.exames) {
    nova({
      id: `exame-${x.id}`,
      quando: x.created_at,
      icone: "🧪",
      titulo: `${x.laudo ? "Resumo de laudo guardado" : "Valores de exame guardados"}${x.tipo ? `: ${x.tipo}` : ""}`,
      detalhe: nome(x.autor_id),
    });
  }

  for (const p of r.pedidos) {
    nova({
      id: `pedido-${p.id}`,
      quando: p.created_at,
      icone: "📄",
      titulo: `Novo pedido de exame: ${p.exames.join(", ")}`,
      detalhe: nome(p.criado_por),
    });
  }

  return lista.sort((a, b) => new Date(b.quando).getTime() - new Date(a.quando).getTime());
}
