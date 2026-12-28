// Tests de Navegación Fractal NODO (v3.2.a)
// Paridad con Rust:
// 1. Árbol jerárquico (1 padre, 2 hijos) con auto-asignación de hijos.
// 2. Rechazo de ciclo A -> B -> A.
// 3. Rechazo de referencia a Residuo inexistente.
// 4. Evaluación y paridad de examples/fractal_history.koko <-> public/examples/.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { kScriptV2 } from '../src/kscript/index';

let passed = 0;

async function run(label: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

async function main() {
  await run('NAV-1: 3 nodos jerárquicos (1 padre, 2 hijos) con auto-asignación de hijos', () => {
    const src = `
RIMA: NavHierarchyTest
NODO: Raiz
    Posicion: [0.0, 0.0, 0.0]
    Icono: "🏛️"
    Descripcion: "Nodo raíz"
    Contenido: Texto["Inicio"]
;
NODO: Hijo_A | Padre: Raiz | Posicion: [0.3, -0.2, 1.0] | Icono: "⚔️" | Editable: false;
NODO: Hijo_B | Padre: Raiz | Posicion: [0.5, 0.1, 1.0] | Contenido: Vacio;
`;
    const rima = kScriptV2.parse(src);
    const res = kScriptV2.evaluate(rima);
    assert.ok(res.nav_tree, 'Debe construir nav_tree');
    assert.equal(res.nav_tree.root_node, 'Raiz');
    assert.equal(res.nav_tree.nodes.length, 3);

    const root = res.nav_tree.nodes.find((n) => n.id === 'Raiz');
    assert.ok(root);
    assert.deepEqual(root.hijos, ['Hijo_A', 'Hijo_B']);

    const childA = res.nav_tree.nodes.find((n) => n.id === 'Hijo_A');
    assert.ok(childA);
    assert.deepEqual(childA.posicion, { x: 0.3, y: -0.2, zoom: 1.0 });
    assert.equal(childA.editable, false);
    assert.equal(childA.icono, '⚔️');

    const childB = res.nav_tree.nodes.find((n) => n.id === 'Hijo_B');
    assert.ok(childB);
    assert.deepEqual(childB.contenido, { kind: 'Vacio' });
    assert.equal(childB.editable, true);
  });

  await run('NAV-2: ciclo A -> B -> A es rechazado por el evaluador', () => {
    const src = `
RIMA: NavCycleTest
NODO: A | Padre: B;
NODO: B | Padre: A;
`;
    const rima = kScriptV2.parse(src);
    assert.throws(
      () => kScriptV2.evaluate(rima),
      (err: unknown) =>
        err instanceof kScriptV2.EvalError && err.detail.kind === 'NavCycleDetected'
    );
  });

  await run('NAV-3: referencia a Residuo inexistente es rechazada', () => {
    const src = `
RIMA: NavMissingResiduoTest
NODO: Mapa | Contenido: Residuo["no_existe"];
`;
    const rima = kScriptV2.parse(src);
    assert.throws(
      () => kScriptV2.evaluate(rima),
      (err: unknown) =>
        err instanceof kScriptV2.EvalError &&
        err.detail.kind === 'NavReferenceNotFound' &&
        err.detail.refKind === 'Residuo' &&
        err.detail.target === 'no_existe'
    );
  });

  await run('NAV-4: examples/fractal_history.koko + paridad public/examples + wasmBridge fallback', async () => {
    const exPath = path.resolve(process.cwd(), 'examples/fractal_history.koko');
    const pubPath = path.resolve(process.cwd(), 'public/examples/fractal_history.koko');
    const exSrc = fs.readFileSync(exPath, 'utf8');
    const pubSrc = fs.readFileSync(pubPath, 'utf8');
    assert.equal(exSrc, pubSrc, 'examples/ y public/examples/ deben ser idénticos');

    const res = await kScriptV2.evaluateKokoWasm(exSrc);
    assert.ok(res.nav_tree, 'evaluateKokoWasm debe devolver nav_tree');
    assert.equal(res.nav_tree.root_node, 'Historia_Buenos_Aires');
    assert.equal(res.nav_tree.nodes.length, 4);

    const invasions = res.nav_tree.nodes.find((n) => n.id === 'Invasiones_Inglesas');
    assert.ok(invasions);
    assert.deepEqual(invasions.hijos, ['Primera_Invasion', 'Segunda_Invasion']);

    const firstInv = res.nav_tree.nodes.find((n) => n.id === 'Primera_Invasion');
    assert.ok(firstInv);
    assert.deepEqual(firstInv.contenido, { kind: 'Residuo', id: 'mapa_primera_invasion' });
    assert.equal(firstInv.editable, false);
  });

  console.log(`\n🎉 Todas las pruebas de Navegación Fractal (v3.2.a) pasaron (${passed}/${passed})`);
}

main().catch((err) => {
  console.error('❌ Error en tests de Navegación Fractal:', err);
  process.exit(1);
});
