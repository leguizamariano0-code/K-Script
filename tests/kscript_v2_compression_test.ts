// Tests de Compresión Transparente Gzip (Codificacion["gzip+base64"] / Codificacion["gzip"])
// Cubre PNG, WAV, GLB/OBJ, seguridad Magic Bytes post-descompresión, firma ML-DSA-44 y CompressionStream/pako.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { decodeBase64, encodeBase64 } from '../src/kscript/ast';
import { kScriptV2 } from '../src/kscript/index';
import { initWasmEngine, evaluateKokoWasmWithMeta } from '../src/kscript/wasmBridge';
import {
  compressBytesGzipAsync,
  compressBytesGzipSync,
  decompressBytesGzipAsync,
  decompressBytesGzipSync,
  isGzipCodificacion,
  isGzipMagicBytes,
  prepareCompressedMediaPayload,
} from '../src/lib/kokoCompression';
import {
  build3DManifiesto,
  buildAudioManifiesto,
  buildImageManifiesto,
  buildManifestFromState,
  serializeKokoV2Canonical,
  signKokoV2Source,
} from '../src/lib/kokoV2Canonical';

let passed = 0;

async function run(label: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

const DEFAULT_STATE = {
  conceptual: 0.4,
  temporal: 0.15,
  espacial: 0.5,
  causal: 0.2,
  etica: 0.95,
  energetica: 0.5,
  resonancia: 0.528,
  incertidumbre: 0.08,
};

async function main() {
  const wasmPath = path.resolve(process.cwd(), 'src/kscript/wasm/korivm_bg.wasm');
  const wasmBytes = fs.readFileSync(wasmPath);
  await initWasmEngine(wasmBytes);

  await run('GZIP-1: Round-trip síncrono/asíncrono con CompressionStream y pako', async () => {
    assert.equal(isGzipCodificacion('gzip+base64'), true);
    assert.equal(isGzipCodificacion('gzip'), true);
    assert.equal(isGzipCodificacion('gzip-base64'), true);
    assert.equal(isGzipCodificacion('base64'), false);
    assert.equal(isGzipCodificacion(undefined), false);

    const payload = new TextEncoder().encode('Kori Neural OS '.repeat(80));
    const gzSync = compressBytesGzipSync(payload);
    assert.equal(isGzipMagicBytes(gzSync), true);
    assert.ok(gzSync.length < payload.length, 'gzip debe reducir datos repetitivos');
    assert.deepEqual(decompressBytesGzipSync(gzSync), payload);

    const { compressed } = await compressBytesGzipAsync(payload);
    assert.equal(isGzipMagicBytes(compressed), true);
    const { decompressed } = await decompressBytesGzipAsync(compressed);
    assert.deepEqual(decompressed, payload);
  });

  await run('GZIP-2: PNG con Codificacion["gzip+base64"] descomprime y renderiza data:image/png', async () => {
    const pngB64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    const pngBytes = decodeBase64(pngB64);
    const gzPng = compressBytesGzipSync(pngBytes);
    const gzPngB64 = encodeBase64(gzPng);

    const src = [
      serializeKokoV2Canonical(
        buildManifestFromState(DEFAULT_STATE, {
          manifiesto: buildImageManifiesto('png', 'Pixel PNG comprimido', 'gzip+base64'),
        })
      ),
      `RESIDUO: Tipo["image"] | Imagen["data:application/gzip;base64,${gzPngB64}"];`,
    ].join('\n');

    const res = kScriptV2.evaluate(kScriptV2.parse(src));
    assert.equal(res.manifiesto?.codificacion, 'gzip+base64');
    assert.equal(res.residuo_renderizable, `data:image/png;base64,${pngB64}`);
    assert.ok(res.compressionStats, 'debe reportar compressionStats');
    assert.equal(res.compressionStats.decompressedBytes, pngBytes.length);
    assert.equal(res.compressionStats.compressedBytes, gzPng.length);

    // También vía wasmBridge (incluye bypass temporal hasta reconstruir korivm_bg.wasm)
    const viaBridge = await evaluateKokoWasmWithMeta(src);
    assert.equal(viaBridge.evaluation.residuo_renderizable, `data:image/png;base64,${pngB64}`);
    assert.equal(viaBridge.evaluation.manifiesto?.codificacion, 'gzip+base64');
  });

  await run('GZIP-3: Audio WAV con Codificacion["gzip"] reduce peso y pasa Magic Bytes', () => {
    const wavBytes = new Uint8Array(512);
    // Cabecera RIFF....WAVEfmt
    wavBytes.set([0x52, 0x49, 0x46, 0x46, 0x00, 0x02, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20], 0);
    const gzWav = compressBytesGzipSync(wavBytes);
    assert.ok(gzWav.length < wavBytes.length, 'WAV silencioso debe comprimirse drásticamente');

    const src = [
      serializeKokoV2Canonical(
        buildManifestFromState(DEFAULT_STATE, {
          manifiesto: buildAudioManifiesto('wav', 'WAV silencioso comprimido', 'gzip'),
        })
      ),
      `RESIDUO: Tipo["audio"] | Audio["data:application/gzip;base64,${encodeBase64(gzWav)}"];`,
    ].join('\n');

    const res = kScriptV2.evaluate(kScriptV2.parse(src));
    assert.equal(res.residuo_audio, `data:audio/wav;base64,${encodeBase64(wavBytes)}`);
    assert.ok((res.compressionStats?.ratioPct ?? 0) > 70);
  });

  await run('GZIP-4: Modelo 3D GLB y OBJ con Codificacion["gzip+base64"] + prepareCompressedMediaPayload', async () => {
    const objText = [
      '# Kori Cube OBJ',
      ...Array.from({ length: 40 }, () => 'v 1.0 0.0 -1.0\nv -1.0 0.0 1.0\nf 1 2 1'),
    ].join('\n');
    const objBytes = new TextEncoder().encode(objText);
    const rawDataUrl = `data:model/obj;base64,${encodeBase64(objBytes)}`;

    const { payloadDataUrl, summary } = await prepareCompressedMediaPayload(
      objBytes,
      rawDataUrl,
      'OBJ',
      'auto'
    );
    assert.equal(summary.usedGzip, true);
    assert.equal(summary.codificacion, 'gzip+base64');
    assert.ok(summary.ratioPct > 50, `OBJ repetitivo debe ahorrar >50%, obtuvo ${summary.ratioPct}%`);
    assert.ok(payloadDataUrl.startsWith('data:application/gzip;base64,'));

    const src = [
      serializeKokoV2Canonical(
        buildManifestFromState(DEFAULT_STATE, {
          manifiesto: build3DManifiesto('obj', 'Cubo OBJ comprimido', 'gzip+base64'),
        })
      ),
      `RESIDUO: Tipo["3d"] | Modelo["${payloadDataUrl}"];`,
    ].join('\n');

    const res = kScriptV2.evaluate(kScriptV2.parse(src));
    assert.equal(res.residuo_3d, rawDataUrl);
  });

  await run('GZIP-5: Seguridad Magic Bytes post-descompresión rechaza texto plano dentro de gzip', () => {
    const fakeBytes = new TextEncoder().encode('esto no es un png aunque venga comprimido en gzip');
    const gzFake = compressBytesGzipSync(fakeBytes);
    const src = `
RIMA: LiarGzip
MANIFIESTO: Tipo["image"] | Formato["png"] | Codificacion["gzip+base64"];
RESIDUO: Tipo["image"] | Imagen["data:application/gzip;base64,${encodeBase64(gzFake)}"];
`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(src)),
      (err: unknown) =>
        err instanceof Error && err.message.includes('Magic Bytes mismatch: el archivo no es un image válido')
    );
  });

  await run('GZIP-6: Flujo gzip corrupto lanza error InvalidCompression', () => {
    const corruptB64 = encodeBase64(new TextEncoder().encode('corrupt-not-gzip-data'));
    const src = `
RIMA: CorruptGzip
MANIFIESTO: Tipo["image"] | Formato["png"] | Codificacion["gzip+base64"];
RESIDUO: Tipo["image"] | Imagen["data:application/gzip;base64,${corruptB64}"];
`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(src)),
      (err: unknown) => err instanceof Error && err.message.includes('Compresión inválida')
    );
  });

  await run('GZIP-7: .koko comprimido + firma post-cuántica BLAKE3/ML-DSA-44 verifica intacto', async () => {
    const glbBytes = new Uint8Array(264);
    glbBytes.set([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0], 0);
    const gzGlb = compressBytesGzipSync(glbBytes);
    const unsigned = [
      serializeKokoV2Canonical(
        buildManifestFromState(DEFAULT_STATE, {
          manifiesto: build3DManifiesto('glb', 'GLB comprimido firmado', 'gzip+base64'),
        })
      ),
      `RESIDUO: Tipo["3d"] | Modelo["data:application/gzip;base64,${encodeBase64(gzGlb)}"];`,
    ].join('\n');

    const signed = signKokoV2Source(unsigned);
    const verified = await evaluateKokoWasmWithMeta(
      signed.signedSource,
      signed.keyPair.publicKey.encoded
    );
    assert.equal(verified.evaluation.firmaVerificada, true);
    assert.equal(
      verified.evaluation.residuo_3d,
      `data:model/gltf-binary;base64,${encodeBase64(glbBytes)}`
    );
  });

  console.log(`\n🎉 Todas las pruebas de compresión gzip pasaron (${passed}/${passed})`);
}

main().catch((err) => {
  console.error('❌ Error en tests de compresión gzip:', err);
  process.exit(1);
});
