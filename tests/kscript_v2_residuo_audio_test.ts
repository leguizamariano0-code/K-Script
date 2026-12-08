// Test de integración de Residuo Audio (Capa 4) en .koko v2.0
// Verifica extracción de `residuo_audio` (`data:audio/...;base64,...`), Magic Bytes
// (RIFF/WAV, ID3 + FFFB MP3, OggS), rechazo de archivos mentirosos, round-trip
// canónico con `buildAudioManifiesto` y paridad exacta Rust WASM <-> TypeScript.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { kScriptV2 } from '../src/kscript';
import {
  buildAudioManifiesto,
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

const wasmBytes = fs.readFileSync(
  path.resolve(process.cwd(), 'src/kscript/wasm/korivm_bg.wasm')
);

async function main() {
  await run('A1: examples/hello_audio.koko evalúa en TS con residuo_audio WAV válido y MANIFIESTO audio', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'examples/hello_audio.koko'),
      'utf8'
    );
    const res = kScriptV2.evaluate(kScriptV2.parse(src));
    assert.equal(res.manifiesto?.tipo, 'audio');
    assert.equal(res.manifiesto?.icono, 'audio');
    assert.equal(res.manifiesto?.formato, 'wav');
    assert.ok(res.residuo_audio?.startsWith('data:audio/wav;base64,UklGR'));
    assert.equal(res.residuo_renderizable, undefined);
    assert.ok(Math.abs(res.finalState[5] - 0.65) < 1e-6);
  });

  await run('A2: TS extrae residuo_audio para WAV (RIFF), OGG (OggS) y MP3 (ID3 y FFFB frame sync)', () => {
    const cases: Array<{ label: string; formato?: string; input: string; expectedPrefix: string }> = [
      {
        label: 'WAV RIFF crudo + Formato wav',
        formato: 'wav',
        input: 'UklGRgAAAABXQVZF',
        expectedPrefix: 'data:audio/wav;base64,UklGRgAAAABXQVZF',
      },
      {
        label: 'OGG OggS crudo + Formato ogg',
        formato: 'ogg',
        input: 'T2dnUwACAAAAAAAAAAA=',
        expectedPrefix: 'data:audio/ogg;base64,T2dnUwACAAAAAAAAAAA=',
      },
      {
        label: 'MP3 ID3 crudo + Formato mp3',
        formato: 'mp3',
        input: 'SUQzAwAAAAA=',
        expectedPrefix: 'data:audio/mpeg;base64,SUQzAwAAAAA=',
      },
      {
        label: 'MP3 frame sync FFFB sin prefijo',
        input: '//sAAAAAAAAAAAAAAAA=',
        expectedPrefix: 'data:audio/mpeg;base64,//sAAAAAAAAAAAAAAAA=',
      },
    ];

    for (const c of cases) {
      const formatoSeg = c.formato ? ` | Formato["${c.formato}"]` : '';
      const src = `
RIMA: AudioCase
MANIFIESTO: Tipo["audio"] | Descripcion["${c.label}"];
RESIDUO: Tipo["audio"]${formatoSeg} | Audio["${c.input}"];
`;
      const res = kScriptV2.evaluate(kScriptV2.parse(src));
      assert.equal(res.residuo_audio, c.expectedPrefix, `Fallo en ${c.label}`);
      assert.equal(res.residuo_renderizable, undefined, `No debe marcar imagen en ${c.label}`);
    }
  });

  await run('A3: TS rechaza archivo mentiroso (texto plano o PNG disfrazado de Tipo["audio"])', () => {
    const fakePlain = `
RIMA: LiarAudioPlain
MANIFIESTO: Tipo["audio"] | Descripcion["Canción falsa"];
RESIDUO: Tipo["audio"] | Audio["dGV4dG8gcGxhbm8="];
`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(fakePlain)),
      /Magic Bytes mismatch: el archivo no es un audio válido/i
    );

    const fakePngAsAudio = `
RIMA: LiarPngAsAudio
MANIFIESTO: Tipo["audio"] | Descripcion["PNG disfrazado de MP3"];
RESIDUO: Tipo["audio"] | Audio["data:audio/mp3;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="];
`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(fakePngAsAudio)),
      /Magic Bytes mismatch: el archivo no es un audio válido/i
    );
  });

  await run('A4: buildAudioManifiesto + serializeKokoV2Canonical + importKokoV2Canonical round-trip', () => {
    const state: State8D = {
      conceptual: 0.4,
      temporal: 0.15,
      espacial: 0.5,
      causal: 0.2,
      etica: 0.95,
      energetica: 0.65,
      resonancia: 0.528,
      incertidumbre: 0.08,
    };
    const manifest = buildManifestFromState(state, {
      manifiesto: buildAudioManifiesto('mp3', 'Ritmo Solfeggio'),
    });
    const kokoText = `${serializeKokoV2Canonical(manifest)}\nRESIDUO: Tipo["audio"] | Audio["data:audio/mp3;base64,SUQzAwAAAAA="];\n`;
    const imported = importKokoV2Canonical(kokoText);
    assert.ok(imported);
    assert.deepEqual(imported.manifest.manifiesto, {
      tipo: 'audio',
      descripcion: 'Ritmo Solfeggio',
      icono: 'audio',
      formato: 'mp3',
    });
    assert.equal(imported.evaluation.residuo_audio, 'data:audio/mp3;base64,SUQzAwAAAAA=');
  });

  await run('A5: Paridad Rust WASM <-> TS para hello_audio.koko, MP3 FFFB y rechazo de audio mentiroso', async () => {
    const ok = await initWasmEngine(wasmBytes);
    assert.equal(ok, true);

    const helloAudioSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'examples/hello_audio.koko'),
      'utf8'
    );
    const tsHello = kScriptV2.evaluate(kScriptV2.parse(helloAudioSrc));
    const wasmHello = await evaluateKokoWasmWithMeta(helloAudioSrc);
    assert.equal(wasmHello.engine, hasV3WasmSupport() ? 'wasm' : 'ts-fallback');
    assert.equal(wasmHello.evaluation.residuo_audio, tsHello.residuo_audio);
    assert.deepEqual(wasmHello.evaluation.manifiesto, tsHello.manifiesto);
    assert.equal(wasmHello.evaluation.residuo_renderizable, undefined);

    const mp3SyncSrc = `
RIMA: Mp3SyncParity
MANIFIESTO: Tipo["audio"] | Descripcion["MP3 Frame Sync"];
RESIDUO: Tipo["audio"] | Audio["//sAAAAAAAAAAAAAAAA="];
`;
    const tsMp3 = kScriptV2.evaluate(kScriptV2.parse(mp3SyncSrc));
    const wasmMp3 = await evaluateKokoWasmWithMeta(mp3SyncSrc);
    assert.equal(wasmMp3.engine, hasV3WasmSupport() ? 'wasm' : 'ts-fallback');
    assert.equal(wasmMp3.evaluation.residuo_audio, tsMp3.residuo_audio);
    assert.equal(wasmMp3.evaluation.residuo_audio, 'data:audio/mpeg;base64,//sAAAAAAAAAAAAAAAA=');

    const liarAudioWasm = `
RIMA: WasmLiarAudio
MANIFIESTO: Tipo["audio"] | Descripcion["Texto falso"];
RESIDUO: Tipo["audio"] | Audio["dGV4dG8gcGxhbm8="];
`;
    await assert.rejects(
      () => evaluateKokoWasmWithMeta(liarAudioWasm),
      /Magic Bytes mismatch: el archivo no es un audio válido/i
    );
  });

  console.log(`\n🎉 Residuo Audio suite completada: ${passed}/${passed} tests en verde.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
