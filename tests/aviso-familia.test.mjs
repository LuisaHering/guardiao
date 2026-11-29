import test from "node:test";
import assert from "node:assert/strict";
import { fraseDeAviso } from "../src/lib/aviso-familia.ts";

test("quem cuida: a família é avisada", () => {
  const f = fraseDeAviso({ role: "cuidador", admin: false });
  assert.equal(f.antes, "Quando você salvar, a família é avisada.");
  assert.match(f.depois, /^A família foi avisada\./);
});

test("da família: não promete aviso a quem pode não existir", () => {
  const f = fraseDeAviso({ role: "familiar", admin: true });
  assert.match(f.antes, /se houver/);
  assert.match(f.depois, /^Se houver outros familiares/);
});

test("alguém da família cuidando hoje continua sendo da família", () => {
  const m = { role: "cuidador", admin: false, modoCuidar: { vista: "cuidar", dia: "2026-11-29", real: { role: "familiar", admin: true } } };
  assert.match(fraseDeAviso(m).depois, /^Se houver outros familiares/);
});
