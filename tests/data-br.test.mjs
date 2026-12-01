import test from "node:test";
import assert from "node:assert/strict";
import { dataBR, diaBR } from "../src/lib/data-br.ts";

test("registro feito à noite fica no dia em que aconteceu", () => {
  // 23/11 às 21h06 em Brasília já é dia 24 em UTC
  assert.equal(diaBR("2026-11-24T00:06:00+00:00"), "2026-11-23");
  assert.equal(diaBR("2026-10-12T02:40:00+00:00"), "2026-10-11");
});

test("registro feito de dia não muda", () => {
  assert.equal(diaBR("2026-11-22T22:11:00+00:00"), "2026-11-22");
  assert.equal(diaBR("2026-11-20T15:00:00+00:00"), "2026-11-20");
});

test("data sem horário fica como está", () => {
  assert.equal(diaBR("2026-11-20"), "2026-11-20");
  assert.equal(dataBR("2026-11-20"), "20/11/2026");
});

test("dataBR escreve do jeito que se lê", () => {
  assert.equal(dataBR("2026-11-24T00:06:00+00:00"), "23/11/2026");
});

test("idade conta pelo dia de Brasília, sem errar na véspera do aniversário", async () => {
  const { idadeEm } = await import("../src/lib/data-br.ts");
  assert.equal(idadeEm("1945-03-10", "2026-03-09"), 80);
  assert.equal(idadeEm("1945-03-10", "2026-03-10"), 81);
  assert.equal(idadeEm("1945-03-10", "2026-12-01"), 81);
  assert.equal(idadeEm("1944-12-31", "2026-01-01"), 81);
  assert.equal(idadeEm(null, "2026-12-01"), null);
});
