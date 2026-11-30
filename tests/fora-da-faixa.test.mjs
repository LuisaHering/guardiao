import test from "node:test";
import assert from "node:assert/strict";
import { dataCurta, porItem, foraDaFaixaAgora } from "../src/lib/tendencia.ts";

const m = (nome, data, valor, refMin, refMax, criadoEm) => ({ nome, data, valor, unidade: "mg/dL", refMin, refMax, criadoEm });
const emAberto = (lista) => foraDaFaixaAgora(lista).map((x) => `${x.nome} ${x.data}`);

const colesterolAcima = m("Colesterol", "2026-09-20", 201, null, 190);
const glicoseAcima = m("Glicose", "2026-11-20", 130, 70, 99);

test("exame novo que não mediu o item não apaga o resultado anterior", () => {
  assert.deepEqual(emAberto([glicoseAcima, colesterolAcima]), ["Glicose 2026-11-20", "Colesterol 2026-09-20"]);
});

test("sai quando um resultado mais recente do mesmo item está na faixa", () => {
  assert.deepEqual(emAberto([colesterolAcima, m("Colesterol", "2026-11-24", 180, null, 190)]), []);
});

test("resultado mais novo sem faixa no laudo não diz que voltou", () => {
  assert.deepEqual(emAberto([m("Colesterol", "2026-11-23", 170, null, null), colesterolAcima]), ["Colesterol 2026-09-20"]);
});

test("exame antigo, mesmo conferido depois, não vale mais que um recente", () => {
  const antigoAcima = m("Glicose", "2026-01-05", 150, 70, 99, "2026-11-29T10:00:00Z");
  const recenteDentro = m("Glicose", "2026-11-22", 90, 70, 99, "2026-11-22T10:00:00Z");
  assert.deepEqual(emAberto([antigoAcima, recenteDentro]), []);
});

test("no mesmo dia, vale o que foi guardado por último", () => {
  const primeiro = m("Glicose", "2026-11-20", 130, 70, 99, "2026-11-20T09:00:00Z");
  const depois = m("Glicose", "2026-11-20", 95, 70, 99, "2026-11-20T18:00:00Z");
  assert.deepEqual(emAberto([primeiro, depois]), []);
});

test("abaixo da faixa também fica em aberto", () => {
  assert.deepEqual(emAberto([m("Hemoglobina", "2026-03-10", 11, 12, 16)]), ["Hemoglobina 2026-03-10"]);
});

test("cada item vem com os resultados do mais novo para o mais antigo", () => {
  const itens = porItem([m("Glicose", "2026-03-10", 92, 70, 99), glicoseAcima]);
  assert.deepEqual(itens.get("Glicose").map((x) => x.data), ["2026-11-20", "2026-03-10"]);
});

test("uma data sem horário aparece no próprio dia", () => {
  assert.equal(dataCurta("2026-11-23"), "23/11/2026");
});
