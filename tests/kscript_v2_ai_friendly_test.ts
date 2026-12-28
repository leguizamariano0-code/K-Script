// Test Suite v3.1: "AI-friendly package" (descripcion, caption, resumen)
// Verifica parsing, evaluación, herencia INDICE -> MODULO, retrocompatibilidad,
// firmas ML-DSA-44 intactas, ejemplos oficiales actualizados y paridad public/examples.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MLDSA44Engine } from '../src/koko/crypto';
import { kScriptV2 } from '../src/kscript/index';

let passed = 0;

async function run(label: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

async function main() {
  console.log('🧪 K-Script v3.1 — AI-friendly package tests');

  await run('INDICE y MODULOS parsean Descripcion y heredan desde INDICE si falta en MODULO', () => {
    const hashRep = kScriptV2.computeModuleHash('ui:reproductor');
    const hashVis = kScriptV2.computeModuleHash('ui:visualizador');
    const src = `
RIMA: AiFriendlyModulos
VERSION: "3.1.0"
INDICE:
    modulo[Reproductor] = ${hashRep} | size:1KB | Descripcion["Descripción base desde INDICE"] | deps:[];
    modulo[Visualizador] = ${hashVis} | size:1KB | Descripcion["Visualizador de espectro heredado"] | deps:[Reproductor];
MODULOS:
    MODULO: Nombre["Reproductor"] | Tipo["app"] | Lazy[false] | Sandbox[false] | Z[0] | Descripcion["Reproductor de música con play/pause, carátula, barra de progreso"] | Recurso["ui:reproductor"];
    MODULO: Nombre["Visualizador"] | Tipo["app"] | Lazy[true] | Sandbox[false] | Z[1] | Recurso["ui:visualizador"];
`;
    const rima = kScriptV2.parse(src);
    const res = kScriptV2.evaluate(rima);

    assert.equal(res.indice.modules[0].descripcion, 'Descripción base desde INDICE');
    assert.equal(res.indice.modules[1].descripcion, 'Visualizador de espectro heredado');
    assert.equal(
      res.modulos?.[0].descripcion,
      'Reproductor de música con play/pause, carátula, barra de progreso'
    );
    assert.equal(res.modulos?.[1].descripcion, 'Visualizador de espectro heredado');
  });

  await run('RESIDUO parsea Caption["..."] sin romper decodificación de imagen', () => {
    const src = `
RIMA: AiFriendlyCaption
VERSION: "3.1.0"
RESIDUO: Tipo["image"] | Caption["Atardecer en la playa con nubes dispersas"] | Imagen["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasCX6QAAAABJRU5ErkJggg=="];
`;
    const res = kScriptV2.evaluate(kScriptV2.parse(src));
    assert.ok(res.residuo_renderizable?.startsWith('data:image/png;base64,'));
    assert.equal(res.residuo_caption, 'Atardecer en la playa con nubes dispersas');
    assert.equal(res.residuo_items?.length, 1);
    assert.equal(res.residuo_items?.[0].tipo, 'image');
    assert.equal(res.residuo_items?.[0].mime, 'image/png');
    assert.equal(res.residuo_items?.[0].caption, 'Atardecer en la playa con nubes dispersas');
    assert.equal(res.residuo_items?.[0].dataUrl, res.residuo_renderizable);
  });

  await run('RESIDUO soporta Caption-only sin payload binario', () => {
    const src = `
RIMA: AiFriendlyCaptionOnly
RESIDUO: Tipo["text"] | Caption["Nota descriptiva sin adjunto"];
`;
    const res = kScriptV2.evaluate(kScriptV2.parse(src));
    assert.equal(res.residuo_caption, 'Nota descriptiva sin adjunto');
    assert.equal(res.residuo_items?.length, 1);
    assert.equal(res.residuo_items?.[0].dataUrl, undefined);
    assert.equal(res.residuo_items?.[0].caption, 'Nota descriptiva sin adjunto');
  });

  await run('SEED y createSeed propagan Resumen fuera del payload firmado SEED_V1', () => {
    const modA = 'ui:player_v1';
    const hashA = kScriptV2.computeModuleHash(modA);
    const baseSrc = `
RIMA: BasePlayer
VERSION: "3.1.0"
INDICE:
    modulo[Reproductor] = ${hashA} | size:1KB | deps:[];
MODULOS:
    MODULO: Nombre["Reproductor"] | Tipo["app"] | Lazy[false] | Sandbox[false] | Z[0] | Recurso["${modA}"];
`;
    const keys = MLDSA44Engine.generateKeyPair(new Uint8Array(32).fill(0x31));
    const koko = kScriptV2.createKokoFromSource(baseSrc);
    const seed = kScriptV2.createSeed(
      koko,
      [{ module: 'Reproductor', patch: 'ui:player_v2_download' }],
      {
        id: 'seed_add_download',
        changelog: 'Agrega botón de descarga',
        resumen: 'Agrega botón de descarga al reproductor',
        privateKey: keys.privateKey,
        publicKey: keys.publicKey.encoded,
      }
    );

    assert.equal(seed.resumen, 'Agrega botón de descarga al reproductor');
    assert.equal(kScriptV2.verifySeedSignature(seed, keys.publicKey.encoded), true);

    // Mutar resumen no invalida la firma SEED_V1 (metadato opcional de accesibilidad/IA)
    const modifiedResumen = { ...seed, resumen: 'Resumen alternativo legible por IA' };
    assert.equal(kScriptV2.verifySeedSignature(modifiedResumen, keys.publicKey.encoded), true);

    // Pero mutar changelog sí invalida la firma
    const tamperedChangelog = { ...seed, changelog: 'Changelog alterado' };
    assert.throws(
      () => kScriptV2.verifySeedSignature(tamperedChangelog, keys.publicKey.encoded),
      (err: unknown) =>
        err instanceof kScriptV2.SeedError && err.code === 'SignatureInvalid'
    );
  });

  await run('Retrocompatibilidad total: .koko sin descripcion/caption/resumen sigue funcionando igual', () => {
    const legacySrc = fs.readFileSync(path.resolve('examples/merkle_tree.koko'), 'utf8');
    const res = kScriptV2.evaluate(kScriptV2.parse(legacySrc));
    assert.equal(res.invariantsPreserved, true);
    assert.ok(res.indice.modules.length > 0);
    assert.ok(res.indice.modules.every((m) => m.descripcion === undefined));
    assert.ok((res.modulos ?? []).every((m) => m.descripcion === undefined));
    assert.equal(res.residuo_caption, undefined);
    assert.equal(res.residuo_items, undefined);
  });

  await run('Ejemplos oficiales actualizados (ayni_reproductor, hello_image, seeds_test) + firmas válidas', () => {
    for (const file of ['ayni_reproductor.koko', 'hello_image.koko', 'seeds_test.koko']) {
      const a = fs.readFileSync(path.resolve('examples', file), 'utf8');
      const b = fs.readFileSync(path.resolve('public/examples', file), 'utf8');
      assert.equal(a, b, `examples/${file} y public/examples/${file} deben ser idénticos`);
    }

    const repSrc = fs.readFileSync(path.resolve('examples/ayni_reproductor.koko'), 'utf8');
    const repRes = kScriptV2.evaluate(kScriptV2.parse(repSrc));
    assert.equal(
      repRes.modulos?.[0].descripcion,
      'Reproductor de música con play/pause, carátula, barra de progreso, lista de canciones'
    );

    const imgSrc = fs.readFileSync(path.resolve('examples/hello_image.koko'), 'utf8');
    const imgRes = kScriptV2.evaluate(kScriptV2.parse(imgSrc));
    assert.equal(imgRes.residuo_caption, 'Fotografía de un atardecer en la playa');
    assert.equal(imgRes.residuo_items?.[0].caption, 'Fotografía de un atardecer en la playa');
    assert.ok(imgRes.residuo_renderizable?.startsWith('data:image/png;base64,'));

    const seedsSrc = fs.readFileSync(path.resolve('examples/seeds_test.koko'), 'utf8');
    const seedsRes = kScriptV2.evaluate(kScriptV2.parse(seedsSrc));
    const entries = seedsRes.historial?.seedEntries ?? [];
    assert.equal(entries.length, 2);
    assert.equal(entries[0].resumen, 'Corrige layout del HUD');
    assert.equal(entries[1].resumen, 'Sube el cubo a LOD2');
    assert.equal(kScriptV2.verifySeedSignature(entries[0]), true);
    assert.equal(kScriptV2.verifySeedSignature(entries[1]), true);

    const koko0 = kScriptV2.createKokoFromSource(seedsSrc);
    const koko1 = kScriptV2.aplicarSeed(koko0, entries[0]);
    const koko2 = kScriptV2.aplicarSeed(koko1, entries[1]);
    assert.equal(koko1.rootHash, entries[0].after_root);
    assert.equal(koko2.rootHash, entries[1].after_root);
  });

  await run('evaluateKokoWasm propaga los 3 campos v3.1 en fallback TS', async () => {
    const repSrc = fs.readFileSync(path.resolve('examples/ayni_reproductor.koko'), 'utf8');
    const repRes = await kScriptV2.evaluateKokoWasm(repSrc);
    assert.equal(
      repRes.modulos?.[0].descripcion,
      'Reproductor de música con play/pause, carátula, barra de progreso, lista de canciones'
    );

    const imgSrc = fs.readFileSync(path.resolve('examples/hello_image.koko'), 'utf8');
    const imgRes = await kScriptV2.evaluateKokoWasm(imgSrc);
    assert.equal(imgRes.residuo_caption, 'Fotografía de un atardecer en la playa');
    assert.equal(imgRes.residuo_items?.[0].caption, 'Fotografía de un atardecer en la playa');

    const seedsSrc = fs.readFileSync(path.resolve('examples/seeds_test.koko'), 'utf8');
    const seedsRes = await kScriptV2.evaluateKokoWasm(seedsSrc);
    assert.equal(
      seedsRes.historial?.seedEntries?.[0].resumen,
      'Corrige layout del HUD'
    );
  });

  console.log(`\n🎉 ${passed}/${passed} tests v3.1 AI-friendly pasaron.`);
}

main().catch((err) => {
  console.error('❌ Test falló:', err);
  process.exit(1);
});
