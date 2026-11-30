import test from "node:test";
import assert from "node:assert/strict";
import { deDuasPessoas, jaConferida, lerRegistro, montarDivergencias, paraConferir, registrosDa } from "../src/lib/divergencias.ts";

const citavel = (registro, autor, quem) => ({ registro, autor, quem, papel: "familiar", data: "2026-11-22" });
const citaveis = new Map([
  ["S1", citavel("sintoma:s1", "ana", "Ana")],
  ["D1", citavel("diario:d1", "bia", "Bia")],
  ["D2", citavel("diario:d2", "ana", "Ana")],
]);
const bruta = (...codigos) => ({ tema: "dia 22", observacao: "diferem", relatos: codigos.map((c) => ({ registro: c, relato: `relato ${c}` })) });

test("pessoas diferentes viram divergência, com nome e data vindos do banco", () => {
  const [d] = montarDivergencias([bruta("S1", "[d1]")], citaveis);
  assert.deepEqual(d.relatos.map((r) => [r.quem, r.registro]), [["Ana", "sintoma:s1"], ["Bia", "diario:d1"]]);
});

test("dois registros da mesma pessoa não são divergência", () => {
  assert.deepEqual(montarDivergencias([bruta("S1", "D2")], citaveis), []);
});

test("código inventado ou repetido não conta", () => {
  assert.deepEqual(montarDivergencias([bruta("S1", "X9")], citaveis), []);
  assert.deepEqual(montarDivergencias([bruta("S1", "S1")], citaveis), []);
});

test("visão antiga, sem códigos: vale o nome", () => {
  const antiga = (a, b) => ({ tema: "t", observacao: "o", relatos: [{ quem: a, papel: "familiar", relato: "x", data: null }, { quem: b, papel: "familiar", relato: "y", data: null }] });
  assert.equal(deDuasPessoas(antiga("Ana", "Ana")), false);
  assert.equal(deDuasPessoas(antiga("Ana", "Bia")), true);
  assert.deepEqual(registrosDa(antiga("Ana", "Bia")), ["Ana||x", "Bia||y"]);
});

test("conferida não volta; com um registro novo, volta", () => {
  const [d] = montarDivergencias([bruta("S1", "D1")], citaveis);
  assert.ok(jaConferida(d, [{ registros: ["diario:d1", "sintoma:s1"] }]));
  assert.ok(jaConferida(d, [{ registros: ["diario:d1", "humor:h1", "sintoma:s1"] }]), "menos registros do que o conferido");
  assert.equal(jaConferida(d, [{ registros: ["diario:d1", "humor:h1"] }]), undefined);
});

test("some quando é conferida ou quando um registro é removido", () => {
  const lista = montarDivergencias([bruta("S1", "D1")], citaveis);
  assert.equal(paraConferir(lista, [], new Set()).length, 1);
  assert.equal(paraConferir(lista, [{ registros: registrosDa(lista[0]) }], new Set()).length, 0);
  assert.equal(paraConferir(lista, [], new Set(["diario:d1"])).length, 0);
});

test("lê o tipo e o id do registro", () => {
  assert.deepEqual(lerRegistro("sintoma:abc"), { tipo: "sintoma", id: "abc" });
  assert.equal(lerRegistro("Ana||x"), null);
  assert.equal(lerRegistro("outra:abc"), null);
});
