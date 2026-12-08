// Test de integración del Manifiesto Semántico (Capa 0) en .koko v2.0
// Verifica AST/Parser/Evaluator en TypeScript, seguridad MANIFIESTO <-> RESIDUO,
// generación canónica con descripción por defecto y paridad exacta Rust WASM <-> TS.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { kScriptV2 } from '../src/kscript';
import {
  buildImageManifiesto,
  buildManifestFromState,
  importKokoV2Canonical,
  serializeKokoV2Canonical,
  type State8D,
} from '../src/lib/kokoV2Canonical';
import {
  evaluateKokoWasmWithMeta,
  hasV3WasmSupport,
  initWasmEngine,
} from '../src/kscript/wasmBridge';

let passed = 0;

async function run(label: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

const wasmBytes = fs.readFileSync(
  path.resolve(process.cwd(), 'src/kscript/wasm/korivm_bg.wasm')
);

async function main() {
  await run('M1: Parser TS parsea MANIFIESTO completo en Capa 0', () => {
    const src = `
RIMA: AtardecerPlaya
MANIFIESTO: Tipo["image"] | Descripcion["Atardecer en la playa"] | Icono["mountain"] | Formato["png"];
RESONANCIA: Vector[0.4, 0.15, 0.5, 0.2, 0.95, 0.1, 0.528, 0.08];
`;
    const rima = kScriptV2.parse(src);
    const stmt = rima.statements.find((s) => s.node.kind === 'Manifiesto');
    assert.ok(stmt && stmt.node.kind === 'Manifiesto');
    assert.deepEqual(stmt.node.manifiesto, {
      tipo: 'image',
      descripcion: 'Atardecer en la playa',
      icono: 'mountain',
      formato: 'png',
    });
  });

  await run('M2: Evaluador TS expone result.manifiesto y valida Tipo["image"] coherente', () => {
    const src = `
RIMA: FotoValida
MANIFIESTO: Tipo["image"] | Descripcion["Cielo azul"] | Icono["mountain"] | Formato["png"];
RESIDUO: Tipo["image"] | Imagen["${TINY_PNG}"];
`;
    const res = kScriptV2.evaluate(kScriptV2.parse(src));
    assert.deepEqual(res.manifiesto, {
      tipo: 'image',
      descripcion: 'Cielo azul',
      icono: 'mountain',
      formato: 'png',
    });
    assert.equal(res.residuo_renderizable, TINY_PNG);
  });

  await run('M3: Seguridad TS rechaza mismatch MANIFIESTO Tipo["image"] vs RESIDUO distinto o sin Tipo', () => {
    const spoofed = `
RIMA: SpoofedPayload
MANIFIESTO: Tipo["image"] | Descripcion["Un gatito"];
RESIDUO: Tipo["script"] | Payload["alert(1)"];
`;
    assert.throws(() => kScriptV2.evaluate(kScriptV2.parse(spoofed)), /inconsistencia de seguridad/i);

    const missingTipo = `
RIMA: MissingResiduoTipo
MANIFIESTO: Tipo["image"] | Descripcion["Foto sin tipo"];
RESIDUO: Imagen["${TINY_PNG}"];
`;
    assert.throws(() => kScriptV2.evaluate(kScriptV2.parse(missingTipo)), /no declara Tipo/i);
  });

  await run('M4: serializeKokoV2Canonical emite MANIFIESTO con Descripcion por defecto y hace round-trip', () => {
    const state: State8D = {
      conceptual: 0.4,
      temporal: 0.15,
      espacial: 0.5,
      causal: 0.2,
      etica: 0.95,
      energetica: 0.1,
      resonancia: 0.528,
      incertidumbre: 0.08,
    };
    const manifest = buildManifestFromState(state, {
      manifiesto: buildImageManifiesto('png'),
    });
    const kokoText = `${serializeKokoV2Canonical(manifest)}\nRESIDUO: Tipo["image"] | Imagen["${TINY_PNG}"];\n`;
    assert.ok(kokoText.includes('MANIFIESTO: Tipo["image"] | Descripcion["Imagen subida por el usuario"]'));

    const imported = importKokoV2Canonical(kokoText);
    assert.ok(imported);
    assert.deepEqual(imported.manifest.manifiesto, {
      tipo: 'image',
      descripcion: 'Imagen subida por el usuario',
      icono: 'image',
      formato: 'png',
    });
  });

  await run('M5: Paridad Rust WASM <-> TS para MANIFIESTO válido, mismatch y retrocompatibilidad', async () => {
    const ok = await initWasmEngine(wasmBytes);
    assert.equal(ok, true);

    const validSrc = `
RIMA: ParityManifiesto
MANIFIESTO: Tipo["image"] | Descripcion["Atardecer en la playa"] | Icono["mountain"] | Formato["png"];
RESONANCIA: Vector[0.42, 0.18, 0.48, 0.22, 0.95, 0.15, 0.528, 0.08];
RESIDUO: Tipo["image"] | Imagen["${TINY_PNG}"];
`;
    const wasmMeta = await evaluateKokoWasmWithMeta(validSrc);
    const tsEval = kScriptV2.evaluate(kScriptV2.parse(validSrc));
    assert.equal(wasmMeta.engine, hasV3WasmSupport() ? 'wasm' : 'ts-fallback');
    assert.deepEqual(wasmMeta.evaluation.manifiesto, tsEval.manifiesto);
    assert.equal(wasmMeta.evaluation.residuo_renderizable, tsEval.residuo_renderizable);

    const spoofedSrc = `
RIMA: ParitySpoof
MANIFIESTO: Tipo["image"] | Descripcion["Engaño"];
RESIDUO: Tipo["audio"] | Payload["AAAA"];
`;
    await assert.rejects(() => evaluateKokoWasmWithMeta(spoofedSrc), /inconsistencia de seguridad/i);

    const legacySrc = fs.readFileSync(
      path.resolve(process.cwd(), 'examples/hello_image.koko'),
      'utf8'
    );
    const legacyMeta = await evaluateKokoWasmWithMeta(legacySrc);
    assert.equal(legacyMeta.evaluation.manifiesto, undefined);
    assert.ok(legacyMeta.evaluation.residuo_renderizable?.startsWith('data:image/png;base64,'));
  });

  await run('M6: Magic Bytes TS rechaza texto plano disfrazado de Tipo["image"] y acepta PNG/JPG reales', () => {
    // Texto plano en Base64 ("texto plano") disfrazado como image
    const liarBase64 = `
RIMA: LiarImageBase64
MANIFIESTO: Tipo["image"] | Descripcion["Un gatito"];
RESIDUO: Tipo["image"] | Imagen["dGV4dG8gcGxhbm8="];
`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(liarBase64)),
      /Magic Bytes mismatch: el archivo no es un image válido/i
    );

    // Texto plano con prefijo data:image/png forjado
    const liarForgedDataUrl = `
RIMA: LiarForgedDataUrl
MANIFIESTO: Tipo["image"] | Descripcion["Foto falsa"];
RESIDUO: Tipo["image"] | Imagen["data:image/png;base64,SG9sYSBtdW5kbyE="];
`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(liarForgedDataUrl)),
      /Magic Bytes mismatch: el archivo no es un image válido/i
    );

    // Texto plano literal (no Base64) en Imagen[...]
    const liarRawText = `
RIMA: LiarRawText
MANIFIESTO: Tipo["image"] | Descripcion["Script escondido"];
RESIDUO: Tipo["image"] | Imagen["alert(1); console.log('pwn');"];
`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(liarRawText)),
      /Magic Bytes mismatch: el archivo no es un image válido/i
    );

    // PNG válido -> pasa
    const validPng = `
RIMA: ValidPng
MANIFIESTO: Tipo["image"] | Descripcion["PNG real"];
RESIDUO: Tipo["image"] | Imagen["${TINY_PNG}"];
`;
    const pngRes = kScriptV2.evaluate(kScriptV2.parse(validPng));
    assert.equal(pngRes.residuo_renderizable, TINY_PNG);

    // JPG válido (FF D8 FF) -> pasa
    const validJpg = `
RIMA: ValidJpg
MANIFIESTO: Tipo["image"] | Descripcion["JPG real"];
RESIDUO: Tipo["image"] | Imagen["/9j/4AAQSkZJRg=="];
`;
    const jpgRes = kScriptV2.evaluate(kScriptV2.parse(validJpg));
    assert.ok(jpgRes.residuo_renderizable?.startsWith('data:image/jpeg;base64,'));
  });

  await run('M7: Magic Bytes TS valida audio (RIFF/OGG/ID3) y 3D (glTF/OBJ)', () => {
    for (const [label, b64] of [
      ['WAV', 'UklGRgAAAABXQVZF'],
      ['OGG', 'T2dnUwACAAAAAAAAAAA='],
      ['MP3', 'SUQzAwAAAAA='],
    ]) {
      const okAudio = `
RIMA: Audio_${label}
MANIFIESTO: Tipo["audio"] | Descripcion["Pista ${label}"];
RESIDUO: Tipo["audio"] | Audio["${b64}"];
`;
      const res = kScriptV2.evaluate(kScriptV2.parse(okAudio));
      assert.equal(res.manifiesto?.tipo, 'audio');
    }

    const liarAudio = `
RIMA: LiarAudio
MANIFIESTO: Tipo["audio"] | Descripcion["Audio falso"];
RESIDUO: Tipo["audio"] | Audio["dGV4dG8gcGxhbm8="];
`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(liarAudio)),
      /Magic Bytes mismatch: el archivo no es un audio válido/i
    );

    for (const [label, b64] of [
      ['glTF', 'Z2xURgIAAAA='],
      ['OBJ', 'T2JqAAAAAA=='],
    ]) {
      const ok3d = `
RIMA: Model_${label}
MANIFIESTO: Tipo["3d"] | Descripcion["Modelo ${label}"];
RESIDUO: Tipo["3d"] | Modelo["${b64}"];
`;
      const res = kScriptV2.evaluate(kScriptV2.parse(ok3d));
      assert.equal(res.manifiesto?.tipo, '3d');
    }

    const liar3d = `
RIMA: Liar3d
MANIFIESTO: Tipo["3d"] | Descripcion["Modelo falso"];
RESIDUO: Tipo["3d"] | Modelo["dGV4dG8gcGxhbm8="];
`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(liar3d)),
      /Magic Bytes mismatch: el archivo no es un 3d válido/i
    );
  });

  await run('M8: Paridad Rust WASM <-> TS para Magic Bytes (rechaza mentiroso y acepta PNG/Audio/3D)', async () => {
    const ok = await initWasmEngine(wasmBytes);
    assert.equal(ok, true);

    const liarWasm = `
RIMA: WasmLiar
MANIFIESTO: Tipo["image"] | Descripcion["Engaño"];
RESIDUO: Tipo["image"] | Imagen["dGV4dG8gcGxhbm8="];
`;
    await assert.rejects(
      () => evaluateKokoWasmWithMeta(liarWasm),
      /Magic Bytes mismatch: el archivo no es un image válido/i
    );

    const validPngWasm = `
RIMA: WasmValidPng
MANIFIESTO: Tipo["image"] | Descripcion["PNG real"];
RESIDUO: Tipo["image"] | Imagen["${TINY_PNG}"];
`;
    const pngMeta = await evaluateKokoWasmWithMeta(validPngWasm);
    assert.equal(pngMeta.engine, hasV3WasmSupport() ? 'wasm' : 'ts-fallback');
    assert.equal(pngMeta.evaluation.residuo_renderizable, TINY_PNG);

    const validWavWasm = `
RIMA: WasmValidAudio
MANIFIESTO: Tipo["audio"] | Descripcion["WAV real"];
RESIDUO: Tipo["audio"] | Audio["UklGRgAAAABXQVZF"];
`;
    const wavMeta = await evaluateKokoWasmWithMeta(validWavWasm);
    assert.equal(wavMeta.engine, hasV3WasmSupport() ? 'wasm' : 'ts-fallback');
    assert.equal(wavMeta.evaluation.manifiesto?.tipo, 'audio');

    const liar3dWasm = `
RIMA: WasmLiar3d
MANIFIESTO: Tipo["3d"] | Descripcion["3D falso"];
RESIDUO: Tipo["3d"] | Modelo["dGV4dG8gcGxhbm8="];
`;
    await assert.rejects(
      () => evaluateKokoWasmWithMeta(liar3dWasm),
      /Magic Bytes mismatch: el archivo no es un 3d válido/i
    );
  });

  console.log(`\n🎉 Manifiesto Semántico suite completada: ${passed}/${passed} tests en verde.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
