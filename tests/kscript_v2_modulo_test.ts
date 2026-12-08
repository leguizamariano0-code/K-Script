// Tests de Capa de Módulos (MODULO: / MODULOS: con Lazy Loading y Sandbox)
// Verifica parsing en bloque y standalone, estado lazy/activo, flags de sandbox, ordenamiento Z-index y evaluación vía bridge.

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

  await run('M1: Parseo de MODULOS: con múltiples MODULO (Lazy + Sandbox + Z + Modo)', () => {
    const src = `
RIMA: TestModulosParser
MODULOS:
    MODULO: Nombre["Mapa 3D"] | Tipo["3d"] | Lazy[true] | Sandbox[true] | Z[5] | Recurso["map.glb"];
    MODULO: Nombre["Fondo Estático"] | Tipo["image"] | Lazy[false] | Sandbox[false] | Z[-2] | Modo["multiply"] | Recurso["bg.png"];
    MODULO: Nombre["App Interactiva"] | Tipo["app"] | Lazy[false] | Sandbox[true] | Z[1] | Recurso["ui"];
`;
    const rima = kScriptV2.parse(src);
    assert.equal(rima.name, 'TestModulosParser');
    assert.equal(rima.version, 'KokoV20');
    const modStmt = rima.statements.find((s) => s.node.kind === 'Modulos');
    assert.ok(modStmt, 'Debe existir un statement de tipo Modulos');
    if (modStmt && modStmt.node.kind === 'Modulos') {
      assert.equal(modStmt.node.modulos.length, 3);
      assert.equal(modStmt.node.modulos[0].nombre, 'Mapa 3D');
      assert.equal(modStmt.node.modulos[0].tipo, '3d');
      assert.equal(modStmt.node.modulos[0].lazy, true);
      assert.equal(modStmt.node.modulos[0].sandbox, true);
      assert.equal(modStmt.node.modulos[0].z, 5);
      assert.equal(modStmt.node.modulos[0].recurso, 'map.glb');
      assert.equal(modStmt.node.modulos[1].lazy, false);
      assert.equal(modStmt.node.modulos[1].sandbox, false);
      assert.equal(modStmt.node.modulos[1].modo, 'multiply');
    }
  });

  await run('M2: Parseo de statements MODULO: independientes (standalone sin bloque MODULOS:)', () => {
    const src = `
MODULO: Nombre["Mapa_3D"] | Tipo["3d"] | Lazy[true] | Sandbox[true] | Z[0] | Recurso["mapa.glb"];
MODULO: Nombre["LoginUI"] | Tipo["app"] | Lazy[false] | Sandbox[true] | Z[1];
`;
    const rima = kScriptV2.parse(src);
    assert.equal(rima.version, 'KokoV20');
    const res = kScriptV2.evaluate(rima);
    assert.ok(res.modulos, 'res.modulos debe existir');
    assert.equal(res.modulos!.length, 2);
    assert.equal(res.modulos![0].nombre, 'Mapa_3D');
    assert.equal(res.modulos![0].lazy, true);
    assert.equal(res.modulos![0].activo, false);
    assert.equal(res.modulos![0].estado, 'dormido_lazy');
    assert.equal(res.modulos![1].nombre, 'LoginUI');
    assert.equal(res.modulos![1].lazy, false);
    assert.equal(res.modulos![1].activo, true);
    assert.equal(res.modulos![1].estado, 'activo');
    assert.equal(res.modulos![1].sandbox, true);
  });

  await run('M3: Ordenamiento automático por Z-index ascendente y estado inicial Lazy en Evaluator', () => {
    const src = `
RIMA: TestZModulos
MODULOS:
    MODULO: Nombre["Delante"] | Tipo["3d"] | Lazy[true] | Sandbox[true] | Z[10];
    MODULO: Nombre["Fondo"] | Tipo["image"] | Lazy[true] | Sandbox[false] | Z[-5];
    MODULO: Nombre["Medio"] | Tipo["app"] | Lazy[false] | Sandbox[true] | Z[0];
`;
    const res = kScriptV2.evaluate(kScriptV2.parse(src));
    assert.ok(res.modulos, 'res.modulos debe estar presente');
    assert.equal(res.modulos?.length, 3);

    const zIndexes = res.modulos!.map((m) => m.z);
    assert.deepEqual(zIndexes, [-5, 0, 10]);

    assert.equal(res.modulos![0].nombre, 'Fondo');
    assert.equal(res.modulos![0].activo, false);
    assert.equal(res.modulos![1].nombre, 'Medio');
    assert.equal(res.modulos![1].activo, true);
    assert.equal(res.modulos![2].nombre, 'Delante');
    assert.equal(res.modulos![2].activo, false);
  });

  await run('M4: Evaluación completa de examples/hello_modules.koko (bridge + GLB válido)', async () => {
    const filePath = path.resolve(process.cwd(), 'examples/hello_modules.koko');
    const content = fs.readFileSync(filePath, 'utf-8');
    const res = await evaluateKokoWasm(content);
    assert.ok(res.modulos, 'hello_modules.koko debe evaluar modulos');
    assert.equal(res.modulos?.length, 3);

    assert.equal(res.modulos![0].nombre, 'Fondo Fractal');
    assert.equal(res.modulos![0].tipo, 'image');
    assert.equal(res.modulos![0].lazy, true);
    assert.equal(res.modulos![0].activo, false);

    assert.equal(res.modulos![1].nombre, 'Cubo Cuántico 3D');
    assert.equal(res.modulos![1].tipo, '3d');
    assert.equal(res.modulos![1].lazy, true);
    assert.equal(res.modulos![1].sandbox, true);
    assert.equal(res.modulos![1].activo, false);
    const glbB64 = res.modulos![1].recurso.split(',')[1];
    const glbBytes = Buffer.from(glbB64, 'base64');
    assert.equal(glbBytes.subarray(0, 4).toString('ascii'), 'glTF', 'El GLB debe tener magic bytes glTF válidos');

    assert.equal(res.modulos![2].nombre, 'HUD Sandbox');
    assert.equal(res.modulos![2].tipo, 'app');
    assert.equal(res.modulos![2].lazy, false);
    assert.equal(res.modulos![2].sandbox, true);
    assert.equal(res.modulos![2].activo, true);
  });

  console.log(`\n🎉 Todas las pruebas de MODULOS pasaron (${passed}/${passed}).\n`);
}

main().catch((err) => {
  console.error('❌ Error en test suite de MODULOS:', err);
  process.exit(1);
});
