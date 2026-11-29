import test from "node:test";
import assert from "node:assert/strict";
import { filaDeConsultas, linhaDosExames, linhaDosRemedios } from "../src/lib/proxima-consulta.ts";

const HOJE = "2026-11-29";
const consulta = (id, status, dia = null, desde = "2026-11-01") => ({
  id,
  quem: id,
  status,
  dia,
  hora: null,
  local: null,
  falta_desde: desde,
  criado_por: null,
  created_at: `${desde}T12:00:00Z`,
});
const nomes = (fila) => fila.map((p) => (p.tipo === "volta" ? `volta:${p.volta.quem}` : p.consulta.id));

test("o que tem data vem antes do que falta marcar, pela data mais perto", () => {
  const fila = filaDeConsultas(
    [consulta("falta", "falta_marcar"), consulta("dezembro", "marcada", "2026-12-20"), consulta("amanha", "marcada", "2026-11-30")],
    [{ consultaId: "x", quem: "cardio", dia: "2026-12-05" }],
    HOJE,
  );
  assert.deepEqual(nomes(fila), ["amanha", "volta:cardio", "dezembro", "falta"]);
});

test("a que passou da data e ninguém confirmou vem primeiro", () => {
  const fila = filaDeConsultas([consulta("futura", "marcada", "2026-12-01"), consulta("ontem", "marcada", "2026-11-28")], [], HOJE);
  assert.equal(fila[0].consulta.id, "ontem");
  assert.equal(fila[0].situacao, "passou");
});

test("hoje ainda não passou", () => {
  assert.equal(filaDeConsultas([consulta("hoje", "marcada", HOJE)], [], HOJE)[0].situacao, "marcada");
});

test("entre as que faltam marcar, a mais antiga primeiro; sem dia fica por último", () => {
  const fila = filaDeConsultas(
    [consulta("semdia", "marcada"), consulta("nova", "falta_marcar", null, "2026-11-20"), consulta("velha", "falta_marcar", null, "2026-10-01")],
    [],
    HOJE,
  );
  assert.deepEqual(nomes(fila), ["velha", "nova", "semdia"]);
});

test("feita, apagada e volta que já passou ficam de fora", () => {
  const fila = filaDeConsultas(
    [consulta("feita", "feita", "2026-11-01"), consulta("apagada", "cancelada")],
    [{ consultaId: "x", quem: "antiga", dia: "2026-11-01" }],
    HOJE,
  );
  assert.deepEqual(fila, []);
});

test("linhas curtas de remédios e exames", () => {
  const r = (mudanca) => ({ nome: "A", dosagem: null, mudanca, detalhe: null });
  assert.equal(linhaDosRemedios([]), null);
  assert.equal(linhaDosRemedios([r("manter")]), "1 remédio, sem mudança");
  assert.equal(linhaDosRemedios([r("ajustar"), r("manter")]), "2 remédios, 1 mudou");
  assert.equal(linhaDosRemedios([r("iniciar"), r("suspender"), r("mencionado")]), "3 remédios, 2 mudaram");
  assert.equal(linhaDosExames([]), null);
  assert.equal(linhaDosExames([{ nome: "x", motivo: null }]), "1 exame pedido");
});
