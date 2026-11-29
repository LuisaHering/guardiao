import test from "node:test";
import assert from "node:assert/strict";
import { aplicarModo, lerModo, semModo, textoDoModo } from "../src/lib/modo-cuidar.ts";

const HOJE = "2026-11-29";
const admin = { role: "familiar", admin: true, usuarioId: "ana", idosoId: "i" };

test("vale para a própria pessoa e no mesmo dia", () => {
  const guardado = textoDoModo("ana", HOJE, "cuidar");
  assert.equal(lerModo(guardado, "ana", HOJE), "cuidar");
  assert.equal(lerModo(guardado, "ana", "2026-11-30"), null, "acaba à meia-noite");
  assert.equal(lerModo(guardado, "bia", HOJE), null, "outra conta no mesmo aparelho não herda");
});

test("valor estranho é ignorado", () => {
  assert.equal(lerModo(undefined, "ana", HOJE), null);
  assert.equal(lerModo("", "ana", HOJE), null);
  assert.equal(lerModo(`ana.${HOJE}.admin`, "ana", HOJE), null);
});

test("na vista de cuidar a tela é a de quem cuida, sem os botões de administrador", () => {
  const m = aplicarModo(admin, "cuidar", HOJE);
  assert.equal(m.role, "cuidador");
  assert.equal(m.admin, false);
  assert.deepEqual(m.modoCuidar.real, { role: "familiar", admin: true });
});

test("espiando como família, nada muda além de lembrar que está cuidando", () => {
  const m = aplicarModo(admin, "familia", HOJE);
  assert.equal(m.role, "familiar");
  assert.equal(m.admin, true);
  assert.equal(m.modoCuidar.vista, "familia");
});

test("sem modo, ou para quem não é da família, nada muda", () => {
  assert.equal(aplicarModo(admin, null, HOJE), admin);
  for (const role of ["cuidador", "idoso"]) {
    const m = { role, admin: false };
    assert.equal(aplicarModo(m, "cuidar", HOJE), m);
  }
});

test("o modo nunca dá permissão que a pessoa não tem", () => {
  const comum = { role: "familiar", admin: false };
  assert.equal(aplicarModo(comum, "cuidar", HOJE).admin, false);
  assert.equal(semModo(aplicarModo(comum, "cuidar", HOJE)).admin, false);
});

test("semModo devolve a pessoa como ela é", () => {
  assert.deepEqual(semModo(aplicarModo(admin, "cuidar", HOJE)), admin);
  assert.equal(semModo(admin), admin);
});
