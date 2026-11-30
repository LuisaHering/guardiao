import test from "node:test";
import assert from "node:assert/strict";
import {
  ESSENCIAIS, LIMITE, PERGUNTA, CONVITE, DESPEDIDA,
  situacao, situacaoAoResponder, proximoPasso, montarFala, ordemDeConhecer, semPerguntas,
  pedeParaParar, recusouConvite, sinalDeUrgencia, falaDeUrgencia,
} from "../src/lib/roteiro-idoso.ts";

const ia = (mais = {}) => ({
  reacao: "Que bom.", assuntos_cobertos: [], assunto: null, pergunta: null,
  quer_parar: false, engajado: true, urgente: false, ...mais,
});
const abertura = { fase: "essencial", assunto: "estado" };

/** Conversa o dia inteiro, sempre querendo continuar, e devolve as falas do Guardião. */
function diaInteiro(resposta, { temRemedio = true, ultima = "hoje eu quero contar muitas coisas" } = {}) {
  const marcas = [abertura];
  for (let i = 0; i < 40; i++) {
    const { agora, aceitando } = situacaoAoResponder(marcas);
    const passo = proximoPasso(agora, { temRemedio });
    const fala = montarFala(passo, resposta(passo), ultima);
    if (aceitando) fala.marca.aceitou = true;
    marcas.push(fala.marca);
  }
  return marcas;
}
const conta = (marcas, fase) => marcas.filter((m) => m.fase === fase).length;

test("mesmo com a pessoa sempre engajada, o dia nunca passa de 5 + 3 + 3 perguntas", () => {
  const marcas = diaInteiro(() => ia({ pergunta: "E depois?" }));
  assert.equal(conta(marcas, "essencial"), 5);
  assert.equal(conta(marcas, "conhecer"), 3);
  assert.equal(conta(marcas, "extra"), 3);
  assert.equal(conta(marcas, "convite"), 1);
  assert.equal(conta(marcas, "fim"), 1);
});

test("depois do fim, responde poucas vezes e sem puxar assunto", () => {
  const marcas = diaInteiro(() => ia({ reacao: "Entendi. E o que mais?", pergunta: "E depois?" }));
  const depois = marcas.slice(marcas.findIndex((m) => m.fase === "fim") + 1);
  assert.ok(depois.every((m) => m.fase === "solta" && !m.assunto));
  assert.deepEqual(proximoPasso(situacao(marcas), { temRemedio: true }), { tipo: "silencio" });
});

test("a ordem é como a pessoa está primeiro; sem remédio atrasado, não pergunta de remédio", () => {
  const marcas = diaInteiro(() => null, { temRemedio: false });
  assert.deepEqual(marcas.filter((m) => m.fase === "essencial").map((m) => m.assunto), ["estado", "dor", "sono", "comida"]);
});

test("sem a IA a conversa segue com perguntas prontas e não estica", () => {
  const marcas = diaInteiro(() => null);
  assert.equal(conta(marcas, "extra"), 0);
  const passo = proximoPasso(situacao([abertura]), { temRemedio: false });
  assert.equal(montarFala(passo, null, "Estou bem").texto, PERGUNTA.dor);
});

test("assunto que a pessoa já respondeu é pulado", () => {
  const passo = proximoPasso(situacao([abertura]), { temRemedio: false });
  const fala = montarFala(passo, ia({ assuntos_cobertos: ["dor", "sono"], assunto: "comida", pergunta: "O que você comeu?" }), "Estou bem, sem dor e dormi bem");
  assert.equal(fala.marca.assunto, "comida");
  assert.deepEqual(fala.marca.cobertos, ["dor", "sono"]);
  assert.equal(conta([abertura, fala.marca], "essencial"), 2);
  assert.deepEqual(proximoPasso(situacao([abertura, fala.marca]), { temRemedio: false }), { tipo: "convite" });
});

test("se a IA escolher um assunto fora da lista, vale a pergunta pronta", () => {
  const passo = proximoPasso(situacao([abertura]), { temRemedio: false });
  const fala = montarFala(passo, ia({ assunto: "historia", pergunta: "Conte da infância?" }), "bem");
  assert.equal(fala.marca.assunto, "dor");
  assert.equal(fala.texto, `Que bom. ${PERGUNTA.dor}`);
});

test("sai uma pergunta só: a reação não pergunta e a pergunta para no primeiro ponto de interrogação", () => {
  const passo = proximoPasso(situacao([abertura]), { temRemedio: false });
  const fala = montarFala(passo, ia({ reacao: "Que bom! Quer chá?", assunto: "dor", pergunta: "Sente alguma dor? E o joelho?" }), "bem");
  assert.equal(fala.texto, "Que bom! Sente alguma dor?");
  assert.equal(semPerguntas("E aí? Tudo certo."), "Tudo certo.");
});

test("depois dos essenciais vem o convite, e sem aceitar a conversa acaba", () => {
  const marcas = ESSENCIAIS.map((assunto) => ({ fase: "essencial", assunto }));
  const convite = montarFala(proximoPasso(situacao(marcas), { temRemedio: true }), null, "comi bem");
  assert.equal(convite.texto, CONVITE);
  assert.deepEqual(proximoPasso(situacao([...marcas, convite.marca]), { temRemedio: true }), { tipo: "despedida" });
});

test("quem quer parar não recebe outra pergunta", () => {
  const passo = proximoPasso(situacao([abertura]), { temRemedio: false });
  const fala = montarFala(passo, ia({ reacao: "Tudo bem.", quer_parar: true, pergunta: "Dormiu?" }), "estou cansado");
  assert.equal(fala.texto, `Tudo bem. ${DESPEDIDA}`);
  assert.equal(fala.marca.fase, "fim");
});

test("só estica com resposta de verdade, não com monossílabo", () => {
  const passo = { tipo: "esticar" };
  const resposta = ia({ pergunta: "E o que você fazia lá?" });
  assert.equal(montarFala(passo, resposta, "sim").marca.fase, "fim");
  assert.equal(montarFala(passo, resposta, "eu trabalhava numa padaria cedo").marca.fase, "extra");
  assert.equal(montarFala(passo, ia({ engajado: false, pergunta: "E aí?" }), "eu trabalhava numa padaria cedo").marca.fase, "fim");
});

test("para conhecer, começa pelo que menos sabemos", () => {
  assert.deepEqual(ordemDeConhecer({ trato: 4, gostos: 0, rotina: 2, historia: 0 }), ["gostos", "historia", "rotina", "trato"]);
});

test("reconhece quando a pessoa pede para parar", () => {
  for (const t of ["Chega por hoje", "chega!", "Agora não", "não quero mais conversar", "Tchau"]) assert.ok(pedeParaParar(t), t);
  for (const t of ["Não estou bem", "Estou cansado", "Ainda não comi"]) assert.ok(!pedeParaParar(t), t);
});

test("sem botão no convite, uma recusa escrita ou falada encerra", () => {
  for (const t of ["Não", "não, obrigado", "agora não quero", "Depois", "mais tarde", "estou cansado", "melhor não"]) assert.ok(recusouConvite(t), t);
  for (const t of ["Sim", "pode ser", "não dormi bem essa noite", "quero, sim", "depois do almoço eu caminhei"]) assert.ok(!recusouConvite(t), t);
});

test("sinais de urgência, sem confundir com a negação", () => {
  assert.equal(sinalDeUrgencia("Estou com uma dor no peito"), "saude");
  assert.equal(sinalDeUrgencia("caí e bati a cabeça"), "saude");
  assert.equal(sinalDeUrgencia("não consigo respirar direito"), "saude");
  assert.equal(sinalDeUrgencia("não estou com falta de ar"), null);
  assert.equal(sinalDeUrgencia("dormi sem dor no peito"), null);
  assert.equal(sinalDeUrgencia("meu joelho dói"), null);
  assert.equal(sinalDeUrgencia("hoje eu quero morrer"), "crise");
});

test("só diz que avisou a família quando o aviso foi criado", () => {
  assert.match(falaDeUrgencia("saude", true).texto, /Já avisei a sua família/);
  assert.doesNotMatch(falaDeUrgencia("saude", false).texto, /Já avisei/);
  assert.deepEqual(falaDeUrgencia("crise", true).marca.ligar, ["188", "192"]);
});

test("o limite configurado é o que ela pediu", () => {
  assert.deepEqual([LIMITE.essencial, LIMITE.conhecer, LIMITE.extra], [5, 3, 3]);
});
