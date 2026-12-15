// Test de Catálogo de Componentes Semánticos Ayni (Fase C.b)
// Verifica AyniReproductor, AyniGaleria y el binding del modificador `~componente:`

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { kScriptV2 } from '../src/kscript/index';

let passed = 0;

function run(label: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

run('AYNI-CATALOG-1: ayni_reproductor.koko se parsea con componente: "Reproductor" y tema Amatista', () => {
  const filePath = path.resolve(process.cwd(), 'examples/ayni_reproductor.koko');
  const src = fs.readFileSync(filePath, 'utf8');
  const rima = kScriptV2.parse(src);
  const res = kScriptV2.evaluate(rima);

  assert.ok(res.uiTree, 'Debe generar uiTree');
  assert.equal(res.uiTree.sections.length, 1);
  const sec = res.uiTree.sections[0];
  assert.equal(sec.name, 'Reproductor');
  assert.equal(sec.componente, 'Reproductor');
  assert.equal(sec.vibe?.name, 'Amatista');
});

run('AYNI-CATALOG-2: ayni_galeria.koko se parsea con componente: "Galeria" y tema Cósmica', () => {
  const filePath = path.resolve(process.cwd(), 'examples/ayni_galeria.koko');
  const src = fs.readFileSync(filePath, 'utf8');
  const rima = kScriptV2.parse(src);
  const res = kScriptV2.evaluate(rima);

  assert.ok(res.uiTree, 'Debe generar uiTree');
  assert.equal(res.uiTree.sections.length, 1);
  const sec = res.uiTree.sections[0];
  assert.equal(sec.name, 'Galeria');
  assert.equal(sec.componente, 'Galeria');
  assert.equal(sec.vibe?.name, 'Cósmica');
});

console.log(`\n🎉 Todas las pruebas del Catálogo de Componentes Ayni (Fase C.b) pasaron (${passed}/${passed})`);
