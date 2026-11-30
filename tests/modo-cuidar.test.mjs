import test from "node:test";
import assert from "node:assert/strict";
import { aplicarModo, estaCuidando, semModo, textoDoModo } from "../src/lib/modo-cuidar.ts";

const HOJE = "2026-11-29";
const admin = { role: "familiar", admin: true, usuarioId: "ana", idosoId: "i" };

test("vale para a própria pessoa e no mesmo dia", () => {
  const guardado = textoDoModo("ana", HOJE);
  assert.equal(estaCuidando(guardado, "ana", HOJE), true);
  assert.equal(estaCuidando(guardado, "ana", "2026-11-30"), false, "acaba à meia-noite");
  assert.equal(estaCuidando(guardado, "bia", HOJE), false, "outra conta no mesmo aparelho não herda");
});

test("valor estranho é ignorado", () => {
  assert.equal(estaCuidando(undefined, "ana", HOJE), false);
  assert.equal(estaCuidando("", "ana", HOJE), false);
  assert.equal(estaCuidando(`ana.${HOJE}.admin`, "ana", HOJE), false);
  assert.equal(estaCuidando(`ana.${HOJE}.familia`, "ana", HOJE), false, "formato que deixou de existir");
});

test("cuidando, a tela é a de quem cuida, sem os botões de administrador", () => {
  const m = aplicarModo(admin, true, HOJE);
  assert.equal(m.role, "cuidador");
  assert.equal(m.admin, false);
  assert.deepEqual(m.modoCuidar.real, { role: "familiar", admin: true });
});

test("sem modo, ou para quem não é da família, nada muda", () => {
  assert.equal(aplicarModo(admin, false, HOJE), admin);
  for (const role of ["cuidador", "idoso"]) {
    const m = { role, admin: false };
    assert.equal(aplicarModo(m, true, HOJE), m);
  }
});

test("o modo nunca dá permissão que a pessoa não tem", () => {
  const comum = { role: "familiar", admin: false };
  assert.equal(aplicarModo(comum, true, HOJE).admin, false);
  assert.equal(semModo(aplicarModo(comum, true, HOJE)).admin, false);
});

test("semModo devolve a pessoa como ela é", () => {
  assert.deepEqual(semModo(aplicarModo(admin, true, HOJE)), admin);
  assert.equal(semModo(admin), admin);
});
