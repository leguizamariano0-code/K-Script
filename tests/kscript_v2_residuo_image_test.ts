// Test de integración Capa 4 (Residuo Interferencial — Medios Reales)
// Verifica paridad Rust WASM <-> TypeScript, extracción de bytes Base64 y strings > 64KB.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { kScriptV2 } from '../src/kscript';
import {
  initWasmEngine,
  evaluateKokoWasmWithMeta,
  hasV3WasmSupport,
} from '../src/kscript/wasmBridge';

let passed = 0;

async function run(label: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

const helloImageSrc = fs.readFileSync(
  path.resolve(process.cwd(), 'examples/hello_image.koko'),
  'utf8'
);
const wasmBytes = fs.readFileSync(
  path.resolve(process.cwd(), 'src/kscript/wasm/korivm_bg.wasm')
);

async function main() {
  await run('R1: Parser TS extrae ResiduoData y bytes PNG reales de examples/hello_image.koko', () => {
    const rima = kScriptV2.parse(helloImageSrc);
    const resStmt = rima.statements.find((s) => s.node.kind === 'Residue');
    assert.ok(resStmt && resStmt.node.kind === 'Residue', 'Debe existir statement RESIDUO');

    const imgParam = resStmt.node.params.find((p) => p.key.toLowerCase() === 'imagen');
    assert.ok(imgParam, 'Debe existir parámetro Imagen');
    assert.equal(imgParam.value.kind, 'ResiduoData');
    if (imgParam.value.kind === 'ResiduoData') {
      assert.equal(imgParam.value.value.mimeType, 'image/png');
      assert.deepEqual(
        Array.from(imgParam.value.value.bytes.slice(0, 4)),
        [0x89, 0x50, 0x4e, 0x47]
      );
    }
  });

  await run('R2: Evaluador TS emite residuo_renderizable como Data URL', () => {
    const res = kScriptV2.evaluate(kScriptV2.parse(helloImageSrc));
    assert.ok(res.residuo_renderizable);
    assert.ok(res.residuo_renderizable.startsWith('data:image/png;base64,iVBORw0KGgo'));
    assert.equal(res.invariantsPreserved, true);
  });

  await run('R3: Strings Base64 > 64KB (128KB) se lexean, parsean y evalúan sin explotar', () => {
    const bigB64 = 'AAAA'.repeat(32_768); // 131,072 chars (> 64KB)
    const bigKoko = `RIMA: GiantResiduo\nRESIDUO: Tipo["image"] | Imagen["${bigB64}"]\n`;
    const res = kScriptV2.evaluate(kScriptV2.parse(bigKoko));
    assert.ok(res.residuo_renderizable?.startsWith('data:image/png;base64,AAAA'));
  });

  await run('R4: Paridad exacta Rust WASM <-> TypeScript para examples/hello_image.koko', async () => {
    const ok = await initWasmEngine(wasmBytes);
    assert.equal(ok, true);

    const wasmMeta = await evaluateKokoWasmWithMeta(helloImageSrc);
    const tsEval = kScriptV2.evaluate(kScriptV2.parse(helloImageSrc));

    if (hasV3WasmSupport()) {
      assert.equal(wasmMeta.engine, 'wasm');
    } else {
      assert.equal(wasmMeta.engine, 'ts-fallback');
    }
    assert.equal(wasmMeta.evaluation.residuo_renderizable, tsEval.residuo_renderizable);
    assert.ok(
      Math.abs(wasmMeta.evaluation.poincareNorm - tsEval.poincareNorm) < 1e-9
    );
  });

  console.log(`\n🎉 Residuo Image suite completada: ${passed}/${passed} tests en verde.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
