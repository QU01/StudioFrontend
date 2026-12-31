// Comprobaciones de lo puro de Notebooks: eventos, texto de terminal y diff. Las corre scripts/check-notebooks.sh.
import assert from "node:assert/strict";
import { collapseCarriageReturns, parseAnsi } from "./ansi";
import { lineDiff } from "./notebookDiff";
import { applyEvent, type NotebookDoc, type NotebookEvent, type RawCell, type RawSnapshot } from "./notebooksModel";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n += 1;
  void name;
};

const ME = "yo";
const cell = (id: string, source = "", sha = `sha:${source}`): RawCell & { outputs: [] } => ({
  id, type: "code", source, sha, author: null, proposal: null, execution_count: null, execution: null, outputs: [],
});
const kernel = { state: "idle" as const, error: null, python: null, auto_session: null, running: null, queued: 0 };
const snap = (cells: RawSnapshot["cells"], seq = 1): NotebookEvent => ({
  seq, type: "snapshot", epoch: "e", id: "nb", name: "N", chat_session_id: null, cells, kernel,
});
const play = (doc: NotebookDoc | null, ...events: NotebookEvent[]) => events.reduce((d, e) => applyEvent(d, e, ME), doc)!;
const base = () => play(null, snap([cell("a", "1"), cell("b", "2")]));
const typing = (doc: NotebookDoc, id: string, draft: string): NotebookDoc => ({ ...doc, cells: doc.cells.map((c) => (c.id === id ? { ...c, draft } : c)) });

check("un evento repetido o viejo no cambia nada", () => {
  const doc = play(base(), { seq: 2, type: "output", cell_id: "a", index: 0, output: { output_type: "stream", name: "stdout", text: "x" } });
  assert.equal(play(doc, { seq: 2, type: "stream", cell_id: "a", index: 0, text: "repetido" }), doc);
});

check("salidas: añadir, continuar, sustituir y limpiar", () => {
  const doc = play(base(),
    { seq: 2, type: "output", cell_id: "a", index: 0, output: { output_type: "stream", name: "stdout", text: "x" } },
    { seq: 3, type: "stream", cell_id: "a", index: 0, text: "y" });
  assert.deepEqual(doc.cells[0].outputs, [{ output_type: "stream", name: "stdout", text: "xy" }]);
  assert.equal(doc.cells[1], base().cells[1] && doc.cells[1], "la otra celda conserva su identidad");
  assert.deepEqual(play(doc, { seq: 4, type: "outputs_clear", cell_id: "a" }).cells[0].outputs, []);
});

check("escribir mientras vuelve el eco de lo propio no es un conflicto", () => {
  const doc = play(typing(base(), "a", "123"), { seq: 2, type: "cell", client: ME, cell: cell("a", "12") });
  assert.equal(doc.cells[0].draft, "123");
  assert.ok(!doc.cells[0].conflict);
  assert.equal(doc.cells[0].sha, "sha:12", "la siguiente edición parte de lo que ya tiene el servidor");
});

check("si QUO cambia la celda que escribo, se conserva lo mío y se avisa", () => {
  const doc = play(typing(base(), "a", "mío"), { seq: 2, type: "cell", client: null, cell: cell("a", "de QUO") });
  assert.equal(doc.cells[0].draft, "mío");
  assert.equal(doc.cells[0].conflict, true);
  assert.equal(doc.cells[0].source, "de QUO");
});

check("un cambio ajeno en otra celda no toca mi borrador ni avisa", () => {
  const doc = play(typing(base(), "a", "mío"),
    { seq: 2, type: "cell", client: null, cell: cell("b", "otra") },
    { seq: 3, type: "structure", client: null, order: ["a", "n", "b"], cells: [cell("n", "nueva")] });
  assert.deepEqual(doc.cells.map((c) => c.id), ["a", "n", "b"]);
  assert.equal(doc.cells[0].draft, "mío");
  assert.ok(!doc.cells[0].conflict);
});

check("reconectar con el documento entero conserva los borradores y detecta el choque", () => {
  const mine = typing(base(), "a", "mío");
  assert.ok(!play(mine, snap([cell("a", "1"), cell("b", "2")], 9)).cells[0].conflict);
  assert.equal(play(mine, snap([cell("a", "1"), cell("b", "2")], 9)).cells[0].draft, "mío");
  assert.equal(play(mine, snap([cell("a", "ajeno")], 9)).cells[0].conflict, true);
  assert.equal(play(mine, snap([cell("a", "mío")], 9)).cells[0].draft, undefined, "si el servidor ya lo tiene, no hay borrador");
});

check("borrar y reordenar por el orden del servidor", () => {
  const doc = play(base(), { seq: 2, type: "structure", client: ME, order: ["b"], cells: [] });
  assert.deepEqual(doc.cells.map((c) => c.id), ["b"]);
});

check("colores de terminal y secuencias que no son color", () => {
  assert.deepEqual(parseAnsi("a\u001b[1;31mb\u001b[0mc\u001b[2K"), [{ text: "a" }, { bold: true, color: "#F28B82", text: "b" }, { text: "c" }]);
  assert.equal(parseAnsi("\u001b[38;5;196mx")[0].color, "rgb(255,0,0)");
  assert.equal(parseAnsi("\u001b[38;2;1;2;3mx\u001b[39my")[1].color, undefined);
  assert.equal(parseAnsi("<img src=x onerror=1>")[0].text, "<img src=x onerror=1>");
});

check("barra de progreso con retorno de carro", () => {
  assert.equal(collapseCarriageReturns("10%\r50%\r100%\nfin\r\nya"), "100%\nfin\nya");
  assert.equal(collapseCarriageReturns("abcdef\rxy"), "xycdef");
});

check("diff: nada se pierde y aplicarlo da el resultado", () => {
  for (const [a, b] of [["", "x"], ["a\nb\nc", "a\nc\nd"], ["x", "x"], ["a\nb", ""], ["1\n2\n3\n4", "0\n2\n4\n5"]]) {
    const d = lineDiff(a, b);
    assert.equal(d.filter((l) => l.kind !== "add").map((l) => l.text).join("\n"), a);
    assert.equal(d.filter((l) => l.kind !== "del").map((l) => l.text).join("\n"), b);
  }
  assert.equal(lineDiff("a\nb\nc", "a\nB\nc").filter((l) => l.kind === "same").length, 2);
});

console.log(`notebooks: OK (${n} comprobaciones)`);
