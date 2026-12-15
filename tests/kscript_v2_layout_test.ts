// Suite de Layout AST + Renderizado React para K-Script / .koko v2.0

import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { kScriptV2 } from '../src/kscript';
import { importKokoV2Canonical } from '../src/lib/kokoV2Canonical';
import KoriHelloWorldStudio, { KokoDynamicLayout } from '../src/components/KoriHelloWorldStudio';

let passed = 0;

function run(label: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

run('L1: LayoutMap plano 🗺️[ Header / Body / Footer ]', () => {
  const src = `RIMA: LayoutPlano\n🗺️[ Header / Body / Footer ]\n`;
  const rima = kScriptV2.parse(src);
  const res = kScriptV2.evaluate(rima);

  assert.ok(res.layout, 'layout debe estar definido');
  assert.equal(res.layout.length, 3);
  assert.deepEqual(
    res.layout.map((s) => s.name),
    ['Header', 'Body', 'Footer']
  );
  assert.ok(res.layoutTrees && res.layoutTrees.length === 1);
  assert.equal(res.layoutTrees[0].kind, 'Map');
});

run('L2: LayoutMap anidado 🗺️[ Header / [ Sidebar / Canvas ] / Footer ]', () => {
  const src = `RIMA: LayoutAnidado\n🗺️[ Header / [ Sidebar / Canvas ] / Footer ]\n`;
  const res = kScriptV2.evaluate(kScriptV2.parse(src));

  assert.ok(res.layout);
  assert.equal(res.layout.length, 3);
  assert.equal(res.layout[0].isLeaf, true);
  assert.equal(res.layout[1].isLeaf, false);
  assert.equal(res.layout[1].children.length, 2);
  assert.deepEqual(
    res.layout[1].children.map((c) => c.name),
    ['Sidebar', 'Canvas']
  );
  assert.equal(res.layout[2].name, 'Footer');
});

run('L3: Layout grid •|2 ejecuta comandos internos y genera LayoutTree', () => {
  const src = `•|2: Visualizar: Lienzo | Guardar: Estado`;
  const res = kScriptV2.evaluate(kScriptV2.parse(src));

  assert.ok(res.layout && res.layout.length === 1);
  assert.equal(res.layout[0].name, 'Grid(2)');
  assert.deepEqual(
    res.layout[0].children.map((c) => c.name),
    ['Visualizar:Lienzo', 'Guardar:Estado']
  );
  assert.ok(res.layoutTrees && res.layoutTrees[0].kind === 'Grid');
  if (res.layoutTrees[0].kind === 'Grid') {
    assert.equal(res.layoutTrees[0].orientation, 'WithColumns');
    assert.equal(res.layoutTrees[0].columns, 2);
    assert.equal(res.layoutTrees[0].cells.length, 2);
  }
  assert.equal(res.lastValue.kind, 'Effect');
  if (res.lastValue.kind === 'Effect') {
    assert.equal(res.lastValue.effectType, 'persist');
  }
});

run('L4: KokoDynamicLayout monta Header, Body, Footer y grupos anidados desde .koko', () => {
  const kokoSrc = `RIMA: DemoUI
RESONANCIA: Vector[0.4, 0.15, 0.5, 0.2, 0.95, 0.1, 0.528, 0.08]
🗺️[ Header / [ Sidebar / Body ] / Footer ]
`;
  const imported = importKokoV2Canonical(kokoSrc);
  assert.ok(imported, 'importKokoV2Canonical debe resolver el manifiesto');
  assert.ok(imported.evaluation.layout, 'debe incluir layout evaluado');

  const html = renderToStaticMarkup(
    React.createElement(KokoDynamicLayout, {
      sections: imported.evaluation.layout,
      state8D: imported.manifest.state8D,
      lyapunovData: {
        estable: true,
        traza: -0.92,
        spectrum: [-0.1, -0.1, -0.1, -0.1, -0.1, -0.1, -0.1, -0.1],
        norma: imported.evaluation.poincareNorm,
      },
      manifestName: imported.manifest.name,
      closestSolfeggio: '528 Hz — Reparación',
    })
  );

  assert.ok(html.includes('data-testid="koko-dynamic-layout"'));
  assert.ok(html.includes('data-layout-section="Header"'));
  assert.ok(html.includes('data-layout-group="(grupo)"'));
  assert.ok(html.includes('data-layout-section="Sidebar"'));
  assert.ok(html.includes('data-layout-section="Body"'));
  assert.ok(html.includes('data-layout-section="Footer"'));
  assert.ok(html.includes('DemoUI'));
});

run('L5: KoriHelloWorldStudio mantiene sliders 8D por retrocompatibilidad sin layout', () => {
  const html = renderToStaticMarkup(React.createElement(KoriHelloWorldStudio));
  assert.ok(html.includes('Espacio Semántico 8D'));
  assert.ok(!html.includes('data-testid="koko-dynamic-layout"'));
  assert.ok(typeof kScriptV2.ParseError === 'function');
});

console.log(`\nLAYOUT_V2_TESTS: ${passed}/${passed} passed`);
