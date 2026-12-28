// Test Suite: Codecs Modernos (AVIF, WebP, Opus, AAC)
// Verifica Magic Bytes, detección MIME, aceptación en MANIFIESTO.Formato,
// rechazo de archivos con magic bytes incorrectos y round-trip canónico.

import assert from 'node:assert/strict';
import { kScriptV2 } from '../src/kscript';
import {
  buildAudioManifiesto,
  buildImageManifiesto,
  buildManifestFromState,
  importKokoV2Canonical,
  serializeKokoV2Canonical,
  type State8D,
} from '../src/lib/kokoV2Canonical';

let passed = 0;

async function run(label: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

const AVIF_BYTES = new Uint8Array([
  0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0x00, 0x00, 0x00, 0x00,
]);
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);
const OPUS_BYTES = new Uint8Array([
  0x4f, 0x67, 0x67, 0x53, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00,
]);
const AAC_F1_BYTES = new Uint8Array([0xff, 0xf1, 0x50, 0x80, 0x02, 0x1f, 0xfc]);
const AAC_F9_BYTES = new Uint8Array([0xff, 0xf9, 0x50, 0x80, 0x02, 0x1f, 0xfc]);
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const BAD_BYTES = new TextEncoder().encode('archivo invalido sin magic bytes');

const BASE_STATE: State8D = {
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
  console.log('🧪 K-Script — Modern Codecs tests (AVIF, WebP, Opus, AAC)');

  await run('AVIF: magic bytes válidos -> image/avif; inválidos o PNG disfrazado -> falla', () => {
    assert.equal(kScriptV2.sniffImageMime(AVIF_BYTES), 'image/avif');
    assert.equal(kScriptV2.matchesMagicBytes('avif', AVIF_BYTES), true);
    assert.equal(kScriptV2.matchesMagicBytes('image', AVIF_BYTES), true);
    assert.equal(kScriptV2.matchesMagicBytes('avif', BAD_BYTES), false);
    assert.equal(kScriptV2.matchesMagicBytes('avif', PNG_BYTES), false);

    // Con box size incorrecto también debe fallar la firma exacta
    const wrongSizeAvif = new Uint8Array(AVIF_BYTES);
    wrongSizeAvif[3] = 0x18;
    assert.equal(kScriptV2.matchesMagicBytes('avif', wrongSizeAvif), false);

    const b64 = kScriptV2.encodeBase64(AVIF_BYTES);
    const okSrc = `
RIMA: AvifOk
MANIFIESTO: Tipo["image"] | Formato["avif"];
RESIDUO: Tipo["image"] | Formato["avif"] | Imagen["${b64}"];
`;
    const res = kScriptV2.evaluate(kScriptV2.parse(okSrc));
    assert.equal(res.manifiesto?.formato, 'avif');
    assert.equal(res.residuo_renderizable, `data:image/avif;base64,${b64}`);

    const badSrc = `
RIMA: AvifBad
MANIFIESTO: Tipo["image"] | Formato["avif"];
RESIDUO: Tipo["image"] | Formato["avif"] | Imagen["${kScriptV2.encodeBase64(BAD_BYTES)}"];
`;
    assert.throws(() => kScriptV2.evaluate(kScriptV2.parse(badSrc)), /Magic Bytes mismatch/i);

    const spoofPngSrc = `
RIMA: AvifSpoofPng
MANIFIESTO: Tipo["image"] | Formato["avif"];
RESIDUO: Tipo["image"] | Formato["avif"] | Imagen["${kScriptV2.encodeBase64(PNG_BYTES)}"];
`;
    assert.throws(() => kScriptV2.evaluate(kScriptV2.parse(spoofPngSrc)), /Magic Bytes mismatch/i);
  });

  await run('WebP: magic bytes válidos -> image/webp; inválidos o como audio -> falla', () => {
    assert.equal(kScriptV2.sniffImageMime(WEBP_BYTES), 'image/webp');
    assert.equal(kScriptV2.sniffAudioMime(WEBP_BYTES), null);
    assert.equal(kScriptV2.matchesMagicBytes('webp', WEBP_BYTES), true);
    assert.equal(kScriptV2.matchesMagicBytes('image', WEBP_BYTES), true);
    assert.equal(kScriptV2.matchesMagicBytes('webp', BAD_BYTES), false);
    assert.equal(kScriptV2.matchesMagicBytes('webp', PNG_BYTES), false);

    const b64 = kScriptV2.encodeBase64(WEBP_BYTES);
    const okSrc = `
RIMA: WebpOk
MANIFIESTO: Tipo["image"] | Formato["webp"];
RESIDUO: Tipo["image"] | Formato["webp"] | Imagen["${b64}"];
`;
    const res = kScriptV2.evaluate(kScriptV2.parse(okSrc));
    assert.equal(res.manifiesto?.formato, 'webp');
    assert.equal(res.residuo_renderizable, `data:image/webp;base64,${b64}`);

    const badSrc = `
RIMA: WebpBad
MANIFIESTO: Tipo["image"] | Formato["webp"];
RESIDUO: Tipo["image"] | Formato["webp"] | Imagen["${kScriptV2.encodeBase64(BAD_BYTES)}"];
`;
    assert.throws(() => kScriptV2.evaluate(kScriptV2.parse(badSrc)), /Magic Bytes mismatch/i);
  });

  await run('Opus: magic bytes válidos -> audio/opus; inválidos -> falla', () => {
    assert.equal(kScriptV2.sniffAudioMime(OPUS_BYTES), 'audio/opus');
    assert.equal(kScriptV2.matchesMagicBytes('opus', OPUS_BYTES), true);
    assert.equal(kScriptV2.matchesMagicBytes('audio', OPUS_BYTES), true);
    assert.equal(kScriptV2.matchesMagicBytes('opus', BAD_BYTES), false);

    const b64 = kScriptV2.encodeBase64(OPUS_BYTES);
    const okSrc = `
RIMA: OpusOk
MANIFIESTO: Tipo["audio"] | Formato["opus"];
RESIDUO: Tipo["audio"] | Formato["opus"] | Audio["${b64}"];
`;
    const res = kScriptV2.evaluate(kScriptV2.parse(okSrc));
    assert.equal(res.manifiesto?.formato, 'opus');
    assert.equal(res.residuo_audio, `data:audio/opus;base64,${b64}`);

    const badSrc = `
RIMA: OpusBad
MANIFIESTO: Tipo["audio"] | Formato["opus"];
RESIDUO: Tipo["audio"] | Formato["opus"] | Audio["${kScriptV2.encodeBase64(BAD_BYTES)}"];
`;
    assert.throws(() => kScriptV2.evaluate(kScriptV2.parse(badSrc)), /Magic Bytes mismatch/i);
  });

  await run('AAC: headers ADTS FF F1 y FF F9 válidos -> audio/aac; inválidos -> falla', () => {
    assert.equal(kScriptV2.sniffAudioMime(AAC_F1_BYTES), 'audio/aac');
    assert.equal(kScriptV2.sniffAudioMime(AAC_F9_BYTES), 'audio/aac');
    assert.equal(kScriptV2.matchesMagicBytes('aac', AAC_F1_BYTES), true);
    assert.equal(kScriptV2.matchesMagicBytes('aac', AAC_F9_BYTES), true);
    assert.equal(kScriptV2.matchesMagicBytes('audio', AAC_F1_BYTES), true);
    assert.equal(kScriptV2.matchesMagicBytes('aac', BAD_BYTES), false);

    for (const [label, sample] of [
      ['FF F1', AAC_F1_BYTES],
      ['FF F9', AAC_F9_BYTES],
    ] as const) {
      const b64 = kScriptV2.encodeBase64(sample);
      const okSrc = `
RIMA: AacOk
MANIFIESTO: Tipo["audio"] | Formato["aac"] | Descripcion["AAC ${label}"];
RESIDUO: Tipo["audio"] | Formato["aac"] | Audio["${b64}"];
`;
      const res = kScriptV2.evaluate(kScriptV2.parse(okSrc));
      assert.equal(res.manifiesto?.formato, 'aac');
      assert.equal(res.residuo_audio, `data:audio/aac;base64,${b64}`);
    }

    const badSrc = `
RIMA: AacBad
MANIFIESTO: Tipo["audio"] | Formato["aac"];
RESIDUO: Tipo["audio"] | Formato["aac"] | Audio["${kScriptV2.encodeBase64(BAD_BYTES)}"];
`;
    assert.throws(() => kScriptV2.evaluate(kScriptV2.parse(badSrc)), /Magic Bytes mismatch/i);
  });

  await run('Round-trip canónico de MANIFIESTO con Formato avif/webp/opus/aac', () => {
    const avifB64 = kScriptV2.encodeBase64(AVIF_BYTES);
    const imgManifest = buildManifestFromState(BASE_STATE, {
      manifiesto: buildImageManifiesto('avif', 'Banner AVIF'),
    });
    const imgKoko = `${serializeKokoV2Canonical(imgManifest)}\nRESIDUO: Tipo["image"] | Formato["avif"] | Imagen["data:image/avif;base64,${avifB64}"];\n`;
    const imgImported = importKokoV2Canonical(imgKoko);
    assert.ok(imgImported);
    assert.equal(imgImported.manifest.manifiesto?.formato, 'avif');
    assert.equal(imgImported.evaluation.residuo_renderizable, `data:image/avif;base64,${avifB64}`);

    const opusB64 = kScriptV2.encodeBase64(OPUS_BYTES);
    const audioManifest = buildManifestFromState(BASE_STATE, {
      manifiesto: buildAudioManifiesto('opus', 'Nota Opus'),
    });
    const audioKoko = `${serializeKokoV2Canonical(audioManifest)}\nRESIDUO: Tipo["audio"] | Formato["opus"] | Audio["data:audio/opus;base64,${opusB64}"];\n`;
    const audioImported = importKokoV2Canonical(audioKoko);
    assert.ok(audioImported);
    assert.equal(audioImported.manifest.manifiesto?.formato, 'opus');
    assert.equal(audioImported.evaluation.residuo_audio, `data:audio/opus;base64,${opusB64}`);
  });

  console.log(`\n🎉 ${passed}/${passed} tests de codecs modernos pasaron.`);
}

main().catch((err) => {
  console.error('❌ Test falló:', err);
  process.exit(1);
});
