// Tests de Capa 0 FIRMA Post-Cuántica (BLAKE3 + NIST FIPS 204 ML-DSA-44)
// Verifica firma canónica, firma con RESIDUO multimedia, rechazo ante adulteración
// y paridad 100% entre TypeScript (evaluatorV2) y Rust WASM (korivm).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { kScriptV2 } from '../src/kscript';
import {
  build3DManifiesto,
  buildImageManifiesto,
  buildManifestFromState,
  serializeKokoV2Canonical,
  signKokoV2Source,
  type State8D,
} from '../src/lib/kokoV2Canonical';
import {
  initWasmEngine,
  evaluateKokoWasm,
  evaluateKokoWasmWithMeta,
  hasV3WasmSupport,
} from '../src/kscript/wasmBridge';
import { MLDSA44Engine } from '../src/koko/crypto';

let passed = 0;

async function run(label: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

const SAMPLE_STATE: State8D = {
  conceptual: 0.4,
  temporal: 0.15,
  espacial: 0.5,
  causal: 0.2,
  etica: 0.95,
  energetica: 0.1,
  resonancia: 0.528,
  incertidumbre: 0.08,
};

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

async function main() {
  const wasmPath = path.resolve(process.cwd(), 'src/kscript/wasm/korivm_bg.wasm');
  const wasmBytes = fs.readFileSync(wasmPath);
  const wasmOk = await initWasmEngine(wasmBytes);
  assert.equal(wasmOk, true, 'korivm_bg.wasm debe inicializar correctamente');

  const keyPair = MLDSA44Engine.generateKeyPair();

  await run('F1: Firma ML-DSA-44 + BLAKE3 de archivo canónico verifica en TS y Rust WASM', async () => {
    const unsigned = serializeKokoV2Canonical(buildManifestFromState(SAMPLE_STATE));
    const signed = signKokoV2Source(unsigned, keyPair);

    assert.match(signed.firmaLine, /^FIRMA: Algoritmo\["ML-DSA-44"\] \| Hash\["blake3:[0-9a-f]{64}"\]/);

    const tsRes = kScriptV2.evaluate(kScriptV2.parse(signed.signedSource));
    assert.equal(tsRes.firmaVerificada, true);
    assert.equal(tsRes.firma?.algoritmo, 'ML-DSA-44');
    assert.equal(tsRes.firma?.hash, `blake3:${signed.hashHex}`);

    const wasmMeta = await evaluateKokoWasmWithMeta(signed.signedSource);
    assert.equal(wasmMeta.engine, hasV3WasmSupport() ? 'wasm' : 'ts-fallback');
    assert.equal(wasmMeta.evaluation.firmaVerificada, true);
    assert.equal(wasmMeta.evaluation.firma?.hash, `blake3:${signed.hashHex}`);
  });

  await run('F2: Firma ML-DSA-44 con RESIDUO multimedia (Imagen + 3D GLB) verifica en TS y WASM', async () => {
    const imgDoc = `${serializeKokoV2Canonical(
      buildManifestFromState(SAMPLE_STATE, {
        manifiesto: buildImageManifiesto('png', 'Pixel firmado'),
      })
    )}\nRESIDUO: Tipo["image"] | Imagen["${TINY_PNG_DATA_URL}"];\n`;

    const signedImg = signKokoV2Source(imgDoc, keyPair);
    const tsImg = kScriptV2.evaluate(kScriptV2.parse(signedImg.signedSource));
    const wasmImg = await evaluateKokoWasm(signedImg.signedSource);
    assert.equal(tsImg.firmaVerificada, true);
    assert.equal(wasmImg.firmaVerificada, true);
    assert.equal(wasmImg.residuo_renderizable, TINY_PNG_DATA_URL);

    const glbDoc = `${serializeKokoV2Canonical(
      buildManifestFromState(SAMPLE_STATE, {
        manifiesto: build3DManifiesto('glb', 'Cubo GLB firmado'),
      })
    )}\nRESIDUO: Tipo["3d"] | Modelo["data:model/gltf-binary;base64,Z2xURgIAAAA="];\n`;

    const signed3d = signKokoV2Source(glbDoc, keyPair);
    const wasm3d = await evaluateKokoWasm(signed3d.signedSource);
    assert.equal(wasm3d.firmaVerificada, true);
    assert.equal(wasm3d.residuo_3d, 'data:model/gltf-binary;base64,Z2xURgIAAAA=');
  });

  await run('F3: Adulterar 1 carácter en contenido semántico o RESIDUO falla con "Archivo adulterado o firma inválida"', async () => {
    const doc = `${serializeKokoV2Canonical(
      buildManifestFromState(SAMPLE_STATE, {
        manifiesto: buildImageManifiesto('png', 'Pixel original'),
      })
    )}\nRESIDUO: Tipo["image"] | Imagen["${TINY_PNG_DATA_URL}"];\n`;

    const signed = signKokoV2Source(doc, keyPair);

    const tamperedResonancia = signed.signedSource.replace('0.5280', '0.5281');
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(tamperedResonancia)),
      /Archivo adulterado o firma inválida/
    );
    await assert.rejects(
      () => evaluateKokoWasm(tamperedResonancia),
      /Archivo adulterado o firma inválida/
    );

    const tamperedDesc = signed.signedSource.replace('Pixel original', 'Pixel alterado');
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(tamperedDesc)),
      /Archivo adulterado o firma inválida/
    );
    await assert.rejects(
      () => evaluateKokoWasm(tamperedDesc),
      /Archivo adulterado o firma inválida/
    );
  });

  await run('F4: Adulterar Hash, Sello o PublicKey externa falla en TS y WASM', async () => {
    const unsigned = serializeKokoV2Canonical(buildManifestFromState(SAMPLE_STATE));
    const signed = signKokoV2Source(unsigned, keyPair);

    const badHash = signed.signedSource.replace(
      `blake3:${signed.hashHex}`,
      `blake3:${'f'.repeat(64)}`
    );
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(badHash)),
      /Archivo adulterado o firma inválida/
    );
    await assert.rejects(
      () => evaluateKokoWasm(badHash),
      /Archivo adulterado o firma inválida/
    );

    const badSello = signed.signedSource.replace(
      signed.firma.sello!,
      'AAAA' + signed.firma.sello!.slice(4)
    );
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(badSello)),
      /Archivo adulterado o firma inválida/
    );
    await assert.rejects(
      () => evaluateKokoWasm(badSello),
      /Archivo adulterado o firma inválida/
    );

    const foreignKeys = MLDSA44Engine.generateKeyPair();
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(signed.signedSource), foreignKeys.publicKey.encoded),
      /Archivo adulterado o firma inválida/
    );
    await assert.rejects(
      () => evaluateKokoWasm(signed.signedSource, foreignKeys.publicKey.encoded),
      /Archivo adulterado o firma inválida/
    );
  });

  await run('F5: Firma sin PublicKey embebida valida únicamente con expectedPublicKey', async () => {
    const unsigned = serializeKokoV2Canonical(buildManifestFromState(SAMPLE_STATE));
    const signedNoPk = signKokoV2Source(unsigned, keyPair, { embedPublicKey: false });

    assert.equal(signedNoPk.firma.publicKey, undefined);
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(signedNoPk.signedSource)),
      /Archivo adulterado o firma inválida/
    );
    await assert.rejects(
      () => evaluateKokoWasm(signedNoPk.signedSource),
      /Archivo adulterado o firma inválida/
    );

    const tsWithPk = kScriptV2.evaluate(
      kScriptV2.parse(signedNoPk.signedSource),
      keyPair.publicKey.encoded
    );
    const wasmWithPk = await evaluateKokoWasm(signedNoPk.signedSource, keyPair.publicKey.encoded);
    assert.equal(tsWithPk.firmaVerificada, true);
    assert.equal(wasmWithPk.firmaVerificada, true);
  });

  await run('F6: Compatibilidad legacy con FIRMA: "ML-DSA-65-TEST" y rechazo de doble FIRMA', async () => {
    const legacy = `
RIMA: LegacyFirmaTest
FIRMA: "ML-DSA-65-TEST"
RESONANCIA: Vector[0.4, 0.15, 0.5, 0.2, 0.95, 0.1, 0.528, 0.08]
`;
    const tsLegacy = kScriptV2.evaluate(kScriptV2.parse(legacy));
    const wasmLegacy = await evaluateKokoWasm(legacy);
    assert.equal(tsLegacy.firmaVerificada, false);
    assert.equal(wasmLegacy.firmaVerificada, false);

    const unsigned = serializeKokoV2Canonical(buildManifestFromState(SAMPLE_STATE));
    const signed = signKokoV2Source(unsigned, keyPair);
    const dupFirma = `${signed.signedSource}\n${signed.firmaLine}\n`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(dupFirma)),
      /Archivo adulterado o firma inválida/
    );
    await assert.rejects(
      () => evaluateKokoWasm(dupFirma),
      /Archivo adulterado o firma inválida/
    );
  });

  console.log(`\n🎉 FIRMA Post-Cuántica suite completada: ${passed}/${passed} tests en verde.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
