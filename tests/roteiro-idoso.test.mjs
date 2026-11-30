import test from "node:test";
import assert from "node:assert/strict";
import {
  TETO, DE_CONHECER, PERGUNTA, DESPEDIDA,
  situacao, proximoPasso, montarFala, ordemDeConhecer, semPerguntas,
  pedeParaParar, sinalDeUrgencia, falaDeUrgencia,
} from "../src/lib/roteiro-idoso.ts";

const ia = (mais = {}) => ({ fala: "Que bom. Me conta mais?", descobertos: [], quer_parar: false, urgente: false, ...mais });
const abertura = { fase: "conversa" };
const passoDe = (marcas, temRemedio = true) => proximoPasso(situacao(marcas), { temRemedio });

/** A pessoa conversa sem parar; devolve as falas do Guardião no dia. */
function diaInteiro(resposta) {
  const marcas = [abertura];
  for (let i = 0; i < 60; i++) marcas.push(montarFala(passoDe(marcas), resposta()).marca);
  return marcas;
}

test("por mais que a conversa renda, o Guardião para no teto de falas do dia", () => {
  const marcas = diaInteiro(() => ia());
  const doDia = marcas.filter((m) => m.fase !== "solta");
  assert.equal(TETO, 20);
  assert.equal(doDia.length, TETO);
  assert.equal(doDia.at(-1).fase, "fim");
  assert.ok(doDia.slice(0, -1).every((m) => m.fase === "conversa"));
});

test("a última fala é uma despedida sem pergunta, mesmo que a IA pergunte", () => {
  const fala = montarFala({ tipo: "encerrar" }, ia({ fala: "Foi bom conversar. O que vai fazer agora?" }));
  assert.equal(fala.texto, "Foi bom conversar.");
  assert.equal(montarFala({ tipo: "encerrar" }, ia({ fala: "Quer mais um pouco?" })).texto, DESPEDIDA);
});

test("perto do teto, a IA é avisada para se despedir", () => {
  const com = (n) => passoDe(Array(n).fill(abertura));
  assert.equal(com(TETO - 4).despedindo, false);
  assert.equal(com(TETO - 3).despedindo, true);
  assert.equal(com(TETO - 2).despedindo, true);
  assert.equal(com(TETO - 1).tipo, "encerrar");
});

test("depois do fim, responde poucas vezes e sem puxar assunto", () => {
  const marcas = diaInteiro(() => ia({ fala: "Entendi. E o que mais?" }));
  const depois = marcas.slice(TETO);
  assert.ok(depois.every((m) => m.fase === "solta"));
  assert.deepEqual(passoDe(marcas), { tipo: "silencio" });
  assert.equal(montarFala({ tipo: "solta" }, ia({ fala: "Que bom. E aí?" })).texto, "Que bom.");
});

test("no meio da conversa, a fala da IA sai inteira, com ou sem pergunta", () => {
  const passo = passoDe([abertura]);
  for (const texto of ["Noite mal dormida cansa o dia inteiro. O que atrapalhou?", "Que história boa essa."]) {
    assert.equal(montarFala(passo, ia({ fala: texto })).texto, texto);
  }
});

test("o que a pessoa já contou sai da lista do que falta", () => {
  const fala = montarFala(passoDe([abertura]), ia({ descobertos: ["estado", "sono", "invencao"] }));
  assert.deepEqual(fala.marca.descobertos, ["estado", "sono"]);
  assert.deepEqual(passoDe([abertura, fala.marca], false).faltam, ["dor", "comida"]);
});

test("não há limite de informações sobre quem a pessoa é, e o que apareceu continua para aprofundar", () => {
  const marcas = [abertura, { fase: "conversa", descobertos: ["trato", "gostos", "rotina", "pessoas", "trabalho"] }];
  const passo = passoDe(marcas);
  assert.deepEqual(passo.aindaNao, ["sentimentos", "historia"]);
  assert.deepEqual(passo.jaApareceram, ["trato", "gostos", "rotina", "pessoas", "trabalho"]);
  marcas.push({ fase: "conversa", descobertos: [...DE_CONHECER] });
  assert.deepEqual(passoDe(marcas).jaApareceram, DE_CONHECER);
  assert.deepEqual(passoDe(marcas).aindaNao, []);
});

test("sem remédio atrasado, não se procura saber de remédio", () => {
  assert.deepEqual(passoDe([abertura], false).faltam, ["estado", "dor", "sono", "comida"]);
});

test("sem a IA a conversa segue com perguntas prontas, sem repetir, e termina", () => {
  const primeira = montarFala(passoDe([abertura], false), null);
  assert.equal(primeira.texto, PERGUNTA.estado);
  assert.equal(montarFala(passoDe([abertura, primeira.marca], false), null).texto, PERGUNTA.dor);
  const marcas = diaInteiro(() => null);
  assert.ok(marcas.some((m) => m.fase === "fim"));
});

test("quem quer parar não recebe outra pergunta", () => {
  const fala = montarFala(passoDe([abertura]), ia({ fala: "Tudo bem, descanse. Quer água?", quer_parar: true }));
  assert.equal(fala.texto, "Tudo bem, descanse.");
  assert.equal(fala.marca.fase, "fim");
});

test("para conhecer, começa pelo que menos sabemos", () => {
  assert.deepEqual(
    ordemDeConhecer({ trato: 4, gostos: 0, rotina: 2, historia: 1 }),
    ["gostos", "pessoas", "trabalho", "sentimentos", "historia", "rotina", "trato"],
  );
});

test("pedido para parar é a resposta inteira, não um pedaço de um relato", () => {
  for (const t of ["Chega por hoje", "chega!", "pode parar", "vamos parar por aqui", "não quero mais conversar", "Tchau, até amanhã"]) assert.ok(pedeParaParar(t), t);
  for (const t of ["Não estou bem", "Estou cansado", "chega a doer quando ando", "agora não sinto nada", "quero parar de tomar café"]) assert.ok(!pedeParaParar(t), t);
});

test("tira as perguntas e deixa o resto", () => {
  assert.equal(semPerguntas("E aí? Tudo certo. Vamos?"), "Tudo certo.");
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
