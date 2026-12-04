// Test de paridad y fallback del puente WASM (korivm) ↔ TypeScript (evaluatorV2)

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { kScriptV2 } from '../src/kscript';
import {
  initWasmEngine,
  evaluateKokoWasm,
  evaluateKokoWasmWithMeta,
  getWasmEngineStats,
} from '../src/kscript/wasmBridge';

let passed = 0;

async function run(label: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

const wasmPath = path.resolve(process.cwd(), 'src/kscript/wasm/korivm_bg.wasm');
const wasmBytes = fs.readFileSync(wasmPath);
const demoSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'examples/integration_demo.koko'),
  'utf8'
);

async function main() {
  await run('W1: Fallback automático a TS si WASM falla al instanciar', async () => {
    const ok = await initWasmEngine(new Uint8Array([0, 1, 2, 3]));
    assert.equal(ok, false);
    const meta = await evaluateKokoWasmWithMeta(demoSrc);
    assert.equal(meta.engine, 'ts-fallback');
    assert.equal(meta.evaluation.invariantsPreserved, true);
    assert.equal(meta.evaluation.finalState.length, 8);
  });

  await run('W2: initWasmEngine carga korivm_bg.wasm y reporta versión', async () => {
    const ok = await initWasmEngine(wasmBytes);
    assert.equal(ok, true);
    const stats = getWasmEngineStats();
    assert.equal(stats.ready, true);
    assert.equal(stats.engine, 'wasm');
    assert.equal(stats.wasmVersion, '0.1.0');
    assert.ok(stats.initDurationMs !== null && stats.initDurationMs >= 0);
  });

  await run('W3: Paridad exacta Rust WASM vs TypeScript en integration_demo.koko', async () => {
    const wasmMeta = await evaluateKokoWasmWithMeta(demoSrc);
    const tsEval = kScriptV2.evaluate(kScriptV2.parse(demoSrc));

    assert.equal(wasmMeta.engine, 'wasm');
    assert.equal(wasmMeta.evaluation.invariantsPreserved, tsEval.invariantsPreserved);
    assert.ok(
      Math.abs(wasmMeta.evaluation.poincareNorm - tsEval.poincareNorm) < 1e-9,
      `poincareNorm mismatch: wasm=${wasmMeta.evaluation.poincareNorm}, ts=${tsEval.poincareNorm}`
    );
    for (let i = 0; i < 8; i++) {
      assert.ok(
        Math.abs(wasmMeta.evaluation.finalState[i] - tsEval.finalState[i]) < 1e-9,
        `dim ${i} mismatch`
      );
    }
    assert.equal(wasmMeta.evaluation.history.length, tsEval.history.length);
  });

  await run('W4: evaluateKokoWasm devuelve LayoutSection[] para UI dinámica', async () => {
    const src = `
RIMA: WasmLayoutCutover
INVARIANT: Etica >= 0.85
RESONANCIA: Vector[0.4, 0.15, 0.5, 0.2, 0.95, 0.1, 0.528, 0.08]
Cultivar: Micelio
🗺️[ Header / [ Sidebar / Body ] / Footer ]
`;
    const res = await evaluateKokoWasm(src);
    assert.equal(res.layout?.length, 3);
    assert.equal(res.layout?.[0].name, 'Header');
    assert.equal(res.layout?.[1].isLeaf, false);
    assert.deepEqual(
      res.layout?.[1].children.map((c) => c.name),
      ['Sidebar', 'Body']
    );
    assert.equal(res.layout?.[2].name, 'Footer');
  });

  await run('W5: Errores sintácticos y semánticos propagan etapa [parse]/[eval]', async () => {
    await assert.rejects(() => evaluateKokoWasm('RIMA:'), /\[parse\]/);
    await assert.rejects(
      () => evaluateKokoWasm('InventadoXYZ: Suelo_Biotico'),
      /\[eval\]/
    );
  });

  console.log(`\n🎉 WasmBridge suite completada: ${passed}/${passed} tests en verde.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
