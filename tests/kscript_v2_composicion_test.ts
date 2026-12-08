// Tests de Capa 0 COMPOSICION / CAPAS (Sistema Gráfico Multicapa de .koko v2.0)
// Verifica parsing de COMPOSICION y CAPA, ordenamiento por Z-index,
// modos de fusión, opacidades y paridad total entre TypeScript (evaluatorV2) y Rust WASM.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { kScriptV2 } from '../src/kscript';
import { initWasmEngine, evaluateKokoWasm } from '../src/kscript/wasmBridge';

let passed = 0;

async function run(label: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

async function main() {
  const wasmPath = path.resolve(process.cwd(), 'src/kscript/wasm/korivm_bg.wasm');
  const wasmBytes = fs.readFileSync(wasmPath);
  const wasmOk = await initWasmEngine(wasmBytes);
  assert.equal(wasmOk, true, 'korivm_bg.wasm debe inicializar correctamente');

  await run('C1: Parseo de COMPOSICION con múltiples CAPA en TypeScript', () => {
    const src = `
RIMA: TestComposicionParser
COMPOSICION:
    CAPA: Nombre["Overlay HUD"] | Z[10] | Modo["screen"] | Opacidad[0.85] | Recurso["hud.png"];
    CAPA: Nombre["Fondo Estrellas"] | Z[-1] | Modo["normal"] | Opacidad[1.0] | Recurso["sky.jpg"];
    CAPA: Nombre["Nave 3D"] | Z[0] | Modo["multiply"] | Opacidad[0.9] | Recurso["ship.glb"];
`;
    const rima = kScriptV2.parse(src);
    assert.equal(rima.name, 'TestComposicionParser');
    const compStmt = rima.statements.find((s) => s.node.kind === 'Composicion');
    assert.ok(compStmt, 'Debe existir un statement de tipo Composicion');
    if (compStmt && compStmt.node.kind === 'Composicion') {
      assert.equal(compStmt.node.capas.length, 3);
      assert.equal(compStmt.node.capas[0].nombre, 'Overlay HUD');
      assert.equal(compStmt.node.capas[0].z, 10);
      assert.equal(compStmt.node.capas[0].modo, 'screen');
      assert.equal(compStmt.node.capas[0].opacidad, 0.85);
      assert.equal(compStmt.node.capas[0].recurso, 'hud.png');
    }
  });

  await run('C2: Ordenamiento por Z-index ascendente en TypeScript evaluator', () => {
    const src = `
RIMA: TestZOrdering
COMPOSICION:
    CAPA: Nombre["Capa Delante"] | Z[5] | Modo["overlay"] | Opacidad[0.7] | Recurso["front.png"];
    CAPA: Nombre["Capa Fondo"] | Z[-10] | Modo["normal"] | Opacidad[1.0] | Recurso["bg.png"];
    CAPA: Nombre["Capa Media"] | Z[0] | Modo["multiply"] | Opacidad[0.5] | Recurso["mid.png"];
`;
    const res = kScriptV2.evaluate(kScriptV2.parse(src));
    assert.ok(res.composicion, 'res.composicion debe estar presente');
    assert.ok(res.capas, 'res.capas (alias) debe estar presente');
    assert.equal(res.composicion?.length, 3);

    // Debe ordenar: -10, 0, 5
    const zIndexes = res.composicion!.map((c) => c.z);
    assert.deepEqual(zIndexes, [-10, 0, 5]);

    assert.equal(res.composicion![0].nombre, 'Capa Fondo');
    assert.equal(res.composicion![1].nombre, 'Capa Media');
    assert.equal(res.composicion![2].nombre, 'Capa Delante');
  });

  await run('C3: Valores por defecto en CAPA cuando se omiten campos', () => {
    const src = `
RIMA: TestDefaults
COMPOSICION:
    CAPA: Nombre["Base"];
    CAPA: Z[3];
`;
    const res = kScriptV2.evaluate(kScriptV2.parse(src));
    assert.equal(res.composicion?.length, 2);

    // Primera capa: Nombre["Base"], Z por defecto 0, Modo "normal", Opacidad 1.0, Recurso ""
    const capa0 = res.composicion![0];
    assert.equal(capa0.nombre, 'Base');
    assert.equal(capa0.z, 0);
    assert.equal(capa0.modo, 'normal');
    assert.equal(capa0.opacidad, 1.0);
    assert.equal(capa0.recurso, '');

    // Segunda capa: Z[3], Nombre por defecto "Capa"
    const capa1 = res.composicion![1];
    assert.equal(capa1.nombre, 'Capa');
    assert.equal(capa1.z, 3);
  });

  await run('C4: Paridad completa con evaluación TS y WASM', async () => {
    const src = `RIMA: TestWasmComposicion
COMPOSICION: CAPA: Nombre["Capa Superior"] | Z[20] | Modo["screen"] | Opacidad[0.65] | Recurso["light.png"]; CAPA: Nombre["Capa Inferior"] | Z[-5] | Modo["normal"] | Opacidad[1.0] | Recurso["landscape.jpg"]; CAPA: Nombre["Objeto Central"] | Z[1] | Modo["source-over"] | Opacidad[0.9] | Recurso["crystal.glb"];`;
    const tsRes = kScriptV2.evaluate(kScriptV2.parse(src));
    const wasmRes = await evaluateKokoWasm(src);

    assert.ok(wasmRes.composicion, 'wasmRes debe tener composicion');
    assert.equal(wasmRes.composicion?.length, 3);
    assert.equal(tsRes.composicion?.length, wasmRes.composicion?.length);

    for (let i = 0; i < 3; i++) {
      const tsC = tsRes.composicion![i];
      const wasmC = wasmRes.composicion![i];
      assert.equal(tsC.nombre, wasmC.nombre);
      assert.equal(tsC.z, wasmC.z);
      assert.equal(tsC.modo, wasmC.modo);
      assert.equal(Number(tsC.opacidad.toFixed(2)), Number(wasmC.opacidad.toFixed(2)));
      assert.equal(tsC.recurso, wasmC.recurso);
    }
  });

  console.log(`\n🎉 Todas las pruebas de COMPOSICION / CAPA pasaron (${passed}/${passed}).\n`);
}

main().catch((err) => {
  console.error('❌ Error en test suite de COMPOSICION:', err);
  process.exit(1);
});
