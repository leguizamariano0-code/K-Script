// Suite de Fase A (UI / K-CSS): Rosa de los Vientos + Aire por guiones + Bloques `Ui:`
// Cubre Lexer, Parser, Evaluator y WASM Bridge sin alterar los renderers React existentes.

import assert from 'node:assert/strict';
import { kScriptV2 } from '../src/kscript';

let passed = 0;

function run(label: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

run('A1: Lexer emite los 7 tokens de Rosa de los Vientos y AirDash(1|2|3)', () => {
  const toks = kScriptV2
    .tokenize('[^] [^S] [<|] [<|T] [□] [|>] [v]')
    .map((s) => s.token)
    .filter((t) => t.type !== 'eof' && t.type !== 'newline');

  assert.deepEqual(toks, [
    { type: 'windRoseNorth' },
    { type: 'windRoseNorthSub' },
    { type: 'windRoseWest' },
    { type: 'windRoseWestTotal' },
    { type: 'windRoseCenter' },
    { type: 'windRoseEast' },
    { type: 'windRoseSouth' },
  ]);

  const headerToks = kScriptV2
    .tokenize('[^]: -Back to start--Nombre de app---Remix-')
    .map((s) => s.token)
    .filter((t) => t.type !== 'eof' && t.type !== 'newline');

  assert.deepEqual(headerToks[0], { type: 'windRoseNorth' });
  assert.deepEqual(headerToks[1], { type: 'colon' });
  assert.deepEqual(headerToks[2], { type: 'airDash', count: 1 });
  assert.deepEqual(headerToks[6], { type: 'airDash', count: 2 });
  assert.deepEqual(headerToks[10], { type: 'airDash', count: 3 });
  assert.deepEqual(headerToks[12], { type: 'airDash', count: 1 });
});

run('A2: Lexer conserva negativos y resta fuera de contexto UI', () => {
  const arith = kScriptV2
    .tokenize('Z[-2] a - b 42 -1.5')
    .map((s) => s.token)
    .filter((t) => t.type !== 'eof' && t.type !== 'newline');

  assert.ok(arith.some((t) => t.type === 'integer' && t.value === -2));
  assert.ok(arith.some((t) => t.type === 'minus'));
  assert.ok(arith.some((t) => t.type === 'number' && t.value === -1.5));
});

run('A3: Parser parsea Ui:General con Rosa de los Vientos y modificadores ~aire:12 ~curva:8', () => {
  const src = `Ui:General\n🗺️[^] [^S] [<|T] [□] [|>] [v] ~aire:12 ~curva:8`;
  const rima = kScriptV2.parse(src);

  assert.equal(rima.version, 'KokoV20');
  assert.equal(rima.statements.length, 1);
  const stmt = rima.statements[0].node;
  assert.equal(stmt.kind, 'UiSection');
  if (stmt.kind === 'UiSection') {
    const sec = stmt.section;
    assert.equal(sec.name, 'General');
    assert.deepEqual(sec.windRose.declaredSlots, [
      'North',
      'NorthSub',
      'WestTotal',
      'Center',
      'East',
      'South',
    ]);
    assert.ok(sec.windRose.north !== undefined);
    assert.ok(sec.windRose.northSub !== undefined);
    assert.equal(sec.windRose.west, undefined);
    assert.ok(sec.windRose.westTotal !== undefined);
    assert.ok(sec.windRose.center !== undefined);
    assert.ok(sec.windRose.east !== undefined);
    assert.ok(sec.windRose.south !== undefined);
    assert.deepEqual(sec.airScale, { kind: 'Explicit', value: 12 });
    assert.deepEqual(sec.modifiers, [
      { key: 'aire', value: '12', numericValue: 12 },
      { key: 'curva', value: '8', numericValue: 8 },
    ]);
  }
});

run('A4: Parser parsea [^]: -Back to start--Nombre de app--Remix-Share-Publish-Bug-Ajustes- con AirScale exacto', () => {
  const src = `Ui:Header\n[^]: -Back to start--Nombre de app--Remix-Share-Publish-Bug-Ajustes-`;
  const rima = kScriptV2.parse(src);
  const stmt = rima.statements[0].node;
  assert.equal(stmt.kind, 'UiSection');

  if (stmt.kind === 'UiSection') {
    const north = stmt.section.windRose.north;
    assert.ok(north, 'slot north debe estar poblado');
    assert.deepEqual(kScriptV2.extractUiContentLabels(north), [
      'Back to start',
      'Nombre de app',
      'Remix',
      'Share',
      'Publish',
      'Bug',
      'Ajustes',
    ]);
    assert.deepEqual(kScriptV2.extractUiContentAirDashes(north), [1, 2, 2, 1, 1, 1, 1, 1]);
    assert.deepEqual(north.items[0], { kind: 'Air', scale: { kind: 'Zero' }, dashes: 1 });
    assert.deepEqual(north.items[2], { kind: 'Air', scale: { kind: 'Two' }, dashes: 2 });
  }
});

run('A5: Escala de aire 3 guiones (---) equivale a AirScale One y standalone [^]: funciona', () => {
  const src = `[^]: ---Titulo---`;
  const rima = kScriptV2.parse(src);
  const stmt = rima.statements[0].node;
  assert.equal(stmt.kind, 'UiSection');
  if (stmt.kind === 'UiSection') {
    const north = stmt.section.windRose.north;
    assert.ok(north);
    assert.deepEqual(kScriptV2.extractUiContentLabels(north), ['Titulo']);
    assert.deepEqual(north.items[0], { kind: 'Air', scale: { kind: 'One' }, dashes: 3 });
    assert.deepEqual(north.items[2], { kind: 'Air', scale: { kind: 'One' }, dashes: 3 });
  }
});

run('A6: Parser parsea Ui:BarraHerramientas con •|2:, widgets con sub-opciones y ~hover:iluminar', () => {
  const src = `Ui:BarraHerramientas\n•|2: Mover(Mesas) | Selección(Lazo, Varita) | Pincel(Lápiz, Aerógrafo) | Borrador ~hover:iluminar`;
  const rima = kScriptV2.parse(src);
  const stmt = rima.statements[0].node;
  assert.equal(stmt.kind, 'UiSection');

  if (stmt.kind === 'UiSection') {
    const sec = stmt.section;
    assert.equal(sec.name, 'BarraHerramientas');
    assert.equal(sec.glyphLayouts.length, 1);
    const gl = sec.glyphLayouts[0];
    assert.equal(gl.orientation, 'Vertical');
    assert.equal(gl.columns, 2);
    assert.equal(gl.items.length, 4);
    assert.deepEqual(gl.items[0], {
      kind: 'Widget',
      label: 'Mover',
      options: ['Mesas'],
      modifiers: [],
    });
    assert.deepEqual(gl.items[1], {
      kind: 'Widget',
      label: 'Selección',
      options: ['Lazo', 'Varita'],
      modifiers: [],
    });
    assert.deepEqual(gl.items[2], {
      kind: 'Widget',
      label: 'Pincel',
      options: ['Lápiz', 'Aerógrafo'],
      modifiers: [],
    });
    assert.deepEqual(gl.items[3], {
      kind: 'Widget',
      label: 'Borrador',
      options: [],
      modifiers: [{ key: 'hover', value: 'iluminar' }],
    });
    assert.deepEqual(gl.modifiers, [{ key: 'hover', value: 'iluminar' }]);
  }
});

run('A7: Parser soporta todos los presets Ui:* de KokoLayoutDesigner sin errores', () => {
  const src = `
RIMA: PresetsUI_PhaseA
Ui:General
🗺️[^] [^S] [<|T] [□] [|>] [v] ~aire:12 ~curva:8

Ui:Header
[^]: -Back to start--Nombre de app--Remix-Share-Publish-Bug-Ajustes-

Ui:Mutación
[<|T] > móvil > [v] ~aire:8

Ui:BarraHerramientas
•|2: Mover(Mesas) | Selección(Lazo, Varita) | Pincel(Lápiz, Aerógrafo) | Borrador ~hover:iluminar

Ui:Lienzo
🗺️[ BarraContexto / CanvasPrincipal / PanelFlotante~capa:10 ]

Ui:PanelCapas[- ▢ X]
•|1: Capa Humus | Capa Micelio | Capa Calcita ~flotante ~origen:derecha-arriba

RESONANCIA: Vector[0.4, 0.15, 0.5, 0.2, 0.95, 0.1, 0.528, 0.08]
`;
  const rima = kScriptV2.parse(src);
  const res = kScriptV2.evaluate(rima);

  assert.ok(res.uiTree, 'EvaluationResult debe incluir uiTree');
  assert.equal(res.uiTree.sections.length, 6);
  assert.equal(res.uiTree.sections[4].name, 'Lienzo');
  assert.equal(res.uiTree.sections[4].mapSections.length, 3);
  assert.equal(res.uiTree.sections[5].name, 'PanelCapas');
  assert.equal(res.uiTree.sections[5].windowControls, '- ▢ X');
  assert.equal(res.uiTree.sections[5].glyphLayouts[0].columns, 1);
  assert.deepEqual(res.uiTree.sections[5].glyphLayouts[0].modifiers, [
    { key: 'flotante' },
    { key: 'origen', value: 'derecha-arriba' },
  ]);
  assert.equal(res.uiTree.responsive.length, 1);
  assert.deepEqual(res.uiTree.responsive[0], {
    sourceSlot: 'WestTotal',
    condition: 'móvil',
    targetSlot: 'South',
    modifiers: [{ key: 'aire', value: '8', numericValue: 8 }],
  });
  assert.equal(res.layout, undefined, 'Ui: no debe alterar res.layout de KokoDynamicLayout');
});

run('A8: wasmBridge.evaluateKokoWasmWithMeta devuelve uiTree sin romper compatibilidad', async () => {
  const src = `RIMA: BridgePhaseA\nUi:General\n🗺️[^] [□] [v] ~aire:12\n[^]: -Inicio--Proyecto-`;
  const meta = await kScriptV2.evaluateKokoWasmWithMeta(src);
  assert.equal(meta.rimaName, 'BridgePhaseA');
  assert.ok(meta.evaluation.uiTree);
  assert.equal(meta.evaluation.uiTree.sections[0].windRose.declaredSlots.length, 3);
});

console.log(`\nUI_PHASE_A_TESTS: ${passed}/${passed} passed`);
