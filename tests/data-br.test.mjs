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
