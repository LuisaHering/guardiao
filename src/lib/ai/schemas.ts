// Formatos de saida da IA. O SDK converte estes schemas em JSON Schema e
// garante que a resposta bate com eles.

import { z } from "zod";

export const ResumoConsultaSchema = z.object({
  resumo: z.string().describe("Resumo fiel da consulta em 3 a 6 frases."),
  acoes: z
    .array(z.string())
    .describe("O que a família ou o cuidador precisa fazer depois da consulta, fora o que já está em remedios, exames e retorno. Não repita esses itens aqui. Escreva com acentos."),
  remedios: z.array(
    z.object({
      nome: z.string(),
      dosagem: z.string().nullable(),
      mudanca: z.enum(["iniciar", "suspender", "ajustar", "manter", "mencionado"]),
      detalhe: z.string().nullable(),
    }),
  ),
  exames: z.array(
    z.object({
      nome: z.string(),
      motivo: z.string().nullable(),
    }),
  ),
  duvidas: z
    .array(z.string())
    .describe("Pontos que ficaram em aberto ou nao ficaram claros no que foi dito."),
  retorno: z.string().nullable().describe("Quando o medico pediu retorno, se disse."),
});
export type ResumoConsulta = z.infer<typeof ResumoConsultaSchema>;

/** Foto enviada por quem cuida: pode ser receita, pedido de exame ou os dois no mesmo papel. */
export const PapelSchema = z.object({
  tipo_documento: z.enum(["receita", "pedido_exame", "ambos", "resultado_exame", "outro"]),
  legivel: z.boolean().describe("false se alguma parte importante nao pode ser lida com seguranca."),
  medico: z.string().nullable(),
  data: z.string().nullable().describe("Data do papel no formato AAAA-MM-DD."),
  medicamentos: z.array(
    z.object({
      nome: z.string(),
      dosagem: z.string().nullable(),
      frequencia: z.string().nullable().describe("Posologia como esta escrita."),
      observacoes: z.string().nullable(),
      parar: z.boolean().describe("true somente se o papel manda suspender ou parar este remedio."),
      duracao_dias: z
        .number()
        .nullable()
        .describe("Dias de tratamento, somente se estiver escrito por quantos dias ou semanas."),
      medicacao_id: z
        .string()
        .nullable()
        .describe("ID do remedio da lista atual quando for o mesmo principio ativo ou marca; senao null."),
    }),
  ),
  exames: z.array(z.string()).describe("Nome de cada exame pedido, como esta escrito."),
  preparo: z
    .string()
    .nullable()
    .describe("Preparo para os exames copiado do papel (jejum, horario). null se o papel nao falar."),
});
export type PapelExtraido = z.infer<typeof PapelSchema>;

export const ExameSchema = z.object({
  legivel: z.boolean(),
  tipo: z.string().nullable().describe("Tipo do exame, ex: hemograma, perfil lipidico."),
  laboratorio: z.string().nullable(),
  data: z.string().nullable().describe("Data da coleta no formato AAAA-MM-DD."),
  resultados: z.array(
    z.object({
      nome: z.string().describe("Nome do analito como esta impresso no documento."),
      analito_id: z
        .string()
        .nullable()
        .describe("ID do analito da lista conhecida quando for o mesmo; null se for novo."),
      valor: z.number(),
      unidade: z.string().nullable(),
      ref_min: z.number().nullable(),
      ref_max: z.number().nullable(),
    }),
  ),
});
export type ExameExtraido = z.infer<typeof ExameSchema>;

/** Laudo escrito (ultrassom, raio-X): a conclusão é copiada; os achados, no máximo três frases. */
export const LaudoSchema = z.object({
  legivel: z.boolean(),
  tipo: z.string().nullable().describe("Nome do exame como impresso, ex: Ultrassonografia do joelho direito."),
  laboratorio: z.string().nullable().describe("Clínica ou laboratório, como impresso."),
  data: z.string().nullable().describe("Data em que o exame foi feito, no formato AAAA-MM-DD."),
  achados: z
    .array(z.string())
    .describe("Até 3 frases curtas com os achados principais, com as palavras do laudo."),
  conclusao: z
    .string()
    .nullable()
    .describe("A conclusão (ou impressão diagnóstica) copiada exatamente como está no laudo; null se não houver."),
});
export type LaudoExtraido = z.infer<typeof LaudoSchema>;

export const InsightsSchema = z.object({
  suficiente: z
    .boolean()
    .describe("false quando ha poucos registros para observar qualquer padrao."),
  itens: z.array(
    z.object({
      titulo: z.string(),
      observacao: z.string(),
      evidencias: z
        .array(z.string())
        .describe("Datas e registros concretos que sustentam a observacao."),
      confianca: z.enum(["baixa", "media", "alta"]),
    }),
  ),
});
export type InsightsGerados = z.infer<typeof InsightsSchema>;

export const Visao360Schema = z.object({
  destaque: z
    .string()
    .describe(
      "Para o topo do painel da família: no máximo duas frases curtas, em linguagem simples, sobre o que há de mais recente nos registros (últimos 2 dias). Chame a pessoa pelo nome de preferência. Sem histórico antigo. Se não houver registro recente, diga que não há registro novo.",
    ),
  resumo: z
    .string()
    .describe("Panorama atual da pessoa, só com o que os registros mostram."),
  medicacao: z.object({
    situacao: z
      .string()
      .describe("Como estão os registros de medicação, sem tratar falta de registro como dose perdida."),
    pontos: z.array(z.string()),
  }),
  humor: z
    .string()
    .nullable()
    .describe("O que os registros de humor mostram; null se não há registros de humor."),
  divergencias: z.array(
    z.object({
      tema: z.string(),
      relatos: z.array(
        z.object({
          registro: z.string().describe("Código do registro citado, o que aparece entre colchetes, sem os colchetes. Ex: S1 ou D2."),
          relato: z.string().describe("O que esse registro diz sobre o tema, com as palavras mais próximas das originais."),
        }),
      ),
      observacao: z
        .string()
        .describe("Descrição neutra da diferença, sem dizer quem tem razão."),
    }),
  ),
});
export type Visao360Gerada = z.infer<typeof Visao360Schema>;

export const FolhaSchema = z.object({
  apresentacao: z
    .string()
    .describe("Uma ou duas frases práticas sobre como a pessoa quer ser tratada, só com o que está nos registros."),
  secoes: z.array(
    z.object({
      titulo: z.string(),
      itens: z
        .array(z.string())
        .describe("Orientações curtas e práticas, no imperativo ou em frases diretas."),
    }),
  ),
});
export type FolhaGerada = z.infer<typeof FolhaSchema>;

// Extracao de uma conversa. Cada item cita a fala de onde saiu (rotulo M1, M2...) e o
// trecho exato; o servidor confere o trecho contra a fala e descarta o que nao bater.
const Citacao = {
  fala: z.string().describe("Rótulo da fala do usuário de onde saiu (ex: M3)."),
  trecho: z.string().describe("Trecho copiado literalmente dessa fala que sustenta o item."),
};

export const ExtracaoConversaSchema = z.object({
  preferencias: z.array(
    z.object({
      categoria: z.enum(["comunicacao", "agrada", "incomoda", "rotina", "alimentacao"]),
      chave: z.string().describe("O assunto em poucas palavras."),
      valor: z.string().describe("Frase curta e completa, com o nome da pessoa. Ex: Antônio gosta de ver jogos de tênis."),
      ...Citacao,
    }),
  ),
  memorias: z.array(
    z.object({
      titulo: z.string().describe("O assunto em poucas palavras."),
      conteudo: z.string().describe("Frase curta e completa, com o nome da pessoa. Ex: Antônio estudou em um colégio interno."),
      ...Citacao,
    }),
  ),
  humor: z.object({ valor: z.string(), ...Citacao }).nullable(),
  alimentacao: z.object({ texto: z.string(), ...Citacao }).nullable(),
  sono: z.object({ texto: z.string(), ...Citacao }).nullable(),
  ocorrencias: z.object({ texto: z.string(), ...Citacao }).nullable(),
  sintomas: z.array(
    z.object({
      descricao: z.string(),
      gravidade: z.number().nullable().describe("1 a 5, só se a pessoa der a medida; senão null."),
      ...Citacao,
    }),
  ),
  sintomas_resolvidos: z.array(
    z.object({
      sintoma: z.string().describe("Rótulo do sintoma em aberto que passou (ex: S2)."),
      ...Citacao,
    }),
  ),
  medicacao_tomada: z.array(
    z.object({
      medicacao: z.string().describe("Nome do remédio como dito pela pessoa."),
      ...Citacao,
    }),
  ),
  nao_adesao: z.array(
    z.object({
      medicacao: z.string(),
      motivo: z.enum(["esqueceu", "recusou", "efeito_adverso", "acabou", "outro"]),
      detalhe: z.string().nullable(),
      ...Citacao,
    }),
  ),
});
export type ExtracaoConversa = z.infer<typeof ExtracaoConversaSchema>;

/** Um passo da conversa com a própria pessoa cuidada: uma fala só, como num bate-papo. */
export const TurnoIdosoSchema = z.object({
  fala: z.string().describe("A sua próxima fala na conversa."),
  descobertos: z.array(z.string()).describe("Códigos dos assuntos sobre os quais a pessoa contou algo na última fala dela."),
  quer_parar: z.boolean().describe("A pessoa quer encerrar a conversa."),
  urgente: z.boolean().describe("A pessoa descreveu algo que pode precisar de socorro agora, ou vontade de se machucar ou de morrer."),
});
