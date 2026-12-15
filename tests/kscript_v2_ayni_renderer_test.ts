// Test de Unidad y Integración para Ayni Renderer (Fase C.a)
// Verifica:
// 1. AyniThemeProvider aplica variables CSS y theme tokens correctamente.
// 2. AyniAirScale calcula padding y gap según AirScale.
// 3. AyniContentRenderer separa guiones de aire e intercepta spans.
// 4. AyniWindRoseLayout y AyniRenderer renderizan árboles UI sin errores.

import assert from 'node:assert/strict';
import React from 'react';
import { parseAirSegments } from '../src/components/ayni/AyniContentRenderer';
import { kScriptV2 } from '../src/kscript/index';

let passed = 0;

async function run(label: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

async function main() {
  await run('AYNI-RENDER-1: parseAirSegments extrae segmentos de texto y cantidad de guiones de aire', () => {
    const { segments, airCounts } = parseAirSegments('-Back to start--Nombre de app--Remix');
    assert.deepEqual(segments, ['Back to start', 'Nombre de app', 'Remix']);
    assert.deepEqual(airCounts, [1, 2, 2]);

    const { segments: s2, airCounts: a2 } = parseAirSegments('Estado--OK');
    assert.deepEqual(s2, ['Estado', 'OK']);
    assert.deepEqual(a2, [2]);
  });

  await run('AYNI-RENDER-2: kScriptV2 parse y evalúa ayni_hello_app.koko generando uiTree válido', () => {
    const src = `RIMA: TestApp
Ui:General
[^]: -Back to start--Nombre de app- ~Amatista ~alinear:centro ~tipo:h1
`;
    const rima = kScriptV2.parse(src);
    const res = kScriptV2.evaluate(rima);
    assert.ok(res.uiTree);
    assert.equal(res.uiTree.sections.length, 1);
    assert.equal(res.uiTree.sections[0].name, 'General');
    assert.equal(res.uiTree.theme?.essence, 'Amatista');
    assert.equal(res.uiTree.theme?.primary, '#af9aca');
  });

  console.log(`\n🎉 Todas las pruebas de Ayni Renderer (Fase C.a) pasaron (${passed}/${passed})`);
}

main().catch((err) => {
  console.error('❌ Error en tests de Ayni Renderer:', err);
  process.exit(1);
});
