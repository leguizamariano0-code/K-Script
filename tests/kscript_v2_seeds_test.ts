// Test Suite Fase E.4: Seeds Aplicables (Delta Updates Incrementales)
// Verifica parsing de bloques SEED (anidados en HISTORIAL y standalone),
// verificación de firma ML-DSA-44 + BLAKE3, aplicación de delta patches,
// encadenamiento secuencial (R0 -> R1 -> R2), y rechazo de target/before_root/firma inválida.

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

function makeBaseKokoSource(): string {
  const modA = 'ui:hud_v1';
  const modB = 'mesh:cube_v1';
  const hashA = kScriptV2.computeModuleHash(modA);
  const hashB = kScriptV2.computeModuleHash(modB);
  return `
RIMA: BaseSeedApp
VERSION: "2.0.0"
MANIFIESTO: Tipo["modulos"] | Descripcion["Base para pruebas E.4"] | Formato["koko"];
INDICE:
    modulo[HUD] = ${hashA} | size:1KB | deps:[];
    modulo[Cube] = ${hashB} | size:2KB | deps:[HUD];
INVARIANT: Etica >= 0.85
FRECUENCIAS: 0.174 | 0.285 | 0.396 | 0.417 | 0.432 | 0.528 | 0.639 | 0.741 | 0.852 | 0.963
MODULOS:
    MODULO: Nombre["HUD"] | Tipo["app"] | Lazy[false] | Sandbox[false] | Z[1] | Recurso["${modA}"];
    MODULO: Nombre["Cube"] | Tipo["3d"] | Lazy[true] | Sandbox[false] | Z[0] | Recurso["${modB}"];
RESONANCIA: Vector[0.35, 0.20, 0.45, 0.18, 0.95, 0.12, 0.528, 0.08]
PESOS: Topologicos[0.30] | Causales[0.00] | Resonancia[0.70] | Interferencia[0.00]
`;
}

async function main() {
  const seedKeyBytes = new Uint8Array(32).fill(0x2a);
  const authorKeys = MLDSA44Engine.generateKeyPair(seedKeyBytes);
  const intruderKeys = MLDSA44Engine.generateKeyPair(new Uint8Array(32).fill(0x7f));

  await run('E4-1: Seed firmado aplica fix de módulo y produce after_root exacto + evaluación limpia', () => {
    const baseKoko = kScriptV2.createKokoFromSource(makeBaseKokoSource());
    const patchedHud = 'ui:hud_v2_hotfix';
    const seed = kScriptV2.createSeed(
      baseKoko,
      [{ module: 'HUD', patch: patchedHud }],
      {
        id: 'seed_hotfix_01',
        changelog: 'Aplica hotfix al módulo HUD',
        privateKey: authorKeys.privateKey,
        publicKey: authorKeys.publicKey.encoded,
      }
    );

    const updated = kScriptV2.aplicarSeed(baseKoko, seed, authorKeys.publicKey.encoded);
    assert.equal(updated.rootHash, seed.after_root);
    assert.notEqual(updated.rootHash, baseKoko.rootHash);
    assert.equal(updated.modulos.find((m) => m.nombre === 'HUD')?.recurso, patchedHud);
    assert.equal(updated.modulos.find((m) => m.nombre === 'Cube')?.recurso, 'mesh:cube_v1');
    assert.ok(updated.historial.seeds.includes('seed_hotfix_01'));
    assert.equal(updated.historial.seedEntries?.length, 1);

    const evalRes = kScriptV2.evaluate(updated.rima);
    assert.equal(evalRes.invariantsPreserved, true);
    assert.equal(evalRes.modulos?.find((m) => m.nombre === 'HUD')?.recurso, patchedHud);
    assert.equal(
      evalRes.indice.modules.find((m) => m.name === 'HUD')?.hash,
      kScriptV2.computeModuleHash(patchedHud)
    );
  });

  await run('E4-2: Seed con before_root equivocado falla con BeforeRootMismatch', () => {
    const baseKoko = kScriptV2.createKokoFromSource(makeBaseKokoSource());
    const altKoko = kScriptV2.createKokoFromSource(
      makeBaseKokoSource().replace('ui:hud_v1', 'ui:hud_other').replace(
        kScriptV2.computeModuleHash('ui:hud_v1'),
        kScriptV2.computeModuleHash('ui:hud_other')
      )
    );

    // Seed apunta al target correcto (baseKoko.rootHash), pero declara before_root de otro estado
    const wrongBeforeSeed: kScriptV2.Seed = {
      id: 'seed_wrong_before',
      target: baseKoko.rootHash,
      before_root: altKoko.rootHash,
      after_root: altKoko.rootHash,
      changes: [
        {
          module: 'HUD',
          hash_old: kScriptV2.computeModuleHash('ui:hud_v1'),
          hash_new: kScriptV2.computeModuleHash('ui:hud_other'),
          patch: 'ui:hud_other',
        },
      ],
      changelog: 'before_root mismatch',
    };

    assert.throws(
      () => kScriptV2.aplicarSeed(baseKoko, wrongBeforeSeed),
      (err: unknown) =>
        err instanceof kScriptV2.SeedError && err.code === 'BeforeRootMismatch'
    );
  });

  await run('E4-3: Seed con firma ML-DSA-44 inválida o adulterada falla con SignatureInvalid', () => {
    const baseKoko = kScriptV2.createKokoFromSource(makeBaseKokoSource());
    const validSeed = kScriptV2.createSeed(
      baseKoko,
      [{ module: 'HUD', patch: 'ui:hud_v2_signed' }],
      {
        id: 'seed_signed_tamper',
        changelog: 'Firma válida antes de adulterar',
        privateKey: authorKeys.privateKey,
        publicKey: authorKeys.publicKey.encoded,
      }
    );

    // 3a) Adulterar changelog invalida hash BLAKE3 + firma ML-DSA-44
    const tamperedChangelog: kScriptV2.Seed = {
      ...validSeed,
      changelog: 'Changelog adulterado por atacante',
    };
    assert.throws(
      () => kScriptV2.aplicarSeed(baseKoko, tamperedChangelog),
      (err: unknown) => err instanceof kScriptV2.SeedError && err.code === 'SignatureInvalid'
    );

    // 3b) Firmado con otra llave pública distinta a la esperada
    assert.throws(
      () => kScriptV2.aplicarSeed(baseKoko, validSeed, intruderKeys.publicKey.encoded),
      (err: unknown) => err instanceof kScriptV2.SeedError && err.code === 'SignatureInvalid'
    );
  });

  await run('E4-4: Seed aplicado a un .koko que no es el target falla con TargetMismatch', () => {
    const kokoA = kScriptV2.createKokoFromSource(makeBaseKokoSource());
    const kokoB = kScriptV2.createKokoFromSource(`
RIMA: CompletelyDifferentApp
VERSION: "2.0.0"
INDICE:
    modulo[Audio] = ${kScriptV2.computeModuleHash('audio:ping')} | size:1KB | deps:[];
MODULOS:
    MODULO: Nombre["Audio"] | Tipo["audio"] | Lazy[false] | Sandbox[false] | Z[0] | Recurso["audio:ping"];
INVARIANT: Etica >= 0.85
RESONANCIA: Vector[0.1, 0.2, 0.3, 0.1, 0.9, 0.1, 0.528, 0.05]
`);

    const seedForA = kScriptV2.createSeed(
      kokoA,
      [{ module: 'HUD', patch: 'ui:hud_v2' }],
      {
        id: 'seed_for_a',
        changelog: 'Solo válido para BaseSeedApp',
        privateKey: authorKeys.privateKey,
        publicKey: authorKeys.publicKey.encoded,
      }
    );

    assert.throws(
      () => kScriptV2.aplicarSeed(kokoB, seedForA),
      (err: unknown) => err instanceof kScriptV2.SeedError && err.code === 'TargetMismatch'
    );
  });

  await run('E4-5: Parsing y aplicación secuencial de examples/seeds_test.koko (R0 -> R1 -> R2)', () => {
    const seedsPath = path.resolve(process.cwd(), 'examples/seeds_test.koko');
    const source = fs.readFileSync(seedsPath, 'utf8');
    const rima = kScriptV2.parse(source);
    const evalR0 = kScriptV2.evaluate(rima);

    assert.equal(evalR0.historial?.seedEntries?.length, 2);
    assert.deepEqual(evalR0.historial?.seeds, ['seed_01_fix_hud', 'seed_02_malla_lod']);

    const kokoR0 = kScriptV2.createKokoFromRima(rima);
    const seed1 = evalR0.historial!.seedEntries![0];
    const seed2 = evalR0.historial!.seedEntries![1];

    assert.equal(kScriptV2.verifySeedSignature(seed1), true);
    assert.equal(kScriptV2.verifySeedSignature(seed2), true);

    const kokoR1 = kScriptV2.aplicarSeed(kokoR0, seed1);
    assert.equal(kokoR1.rootHash, seed1.after_root);
    assert.equal(
      kokoR1.modulos.find((m) => m.nombre === 'HUD_Panel')?.recurso,
      'ui:hud_overlay_v2_ayni_fix'
    );

    const kokoR2 = kScriptV2.aplicarSeed(kokoR1, seed2);
    assert.equal(kokoR2.rootHash, seed2.after_root);
    assert.equal(
      kokoR2.modulos.find((m) => m.nombre === 'Malla_Cubo')?.recurso,
      'data:model/gltf-binary;base64,Z2xURgIAAABkAAAASlNPTnsiYXNzZXQiOnsidmVyc2lvbiI6IjIuMCIsImxvZCI6Mn19'
    );

    const evalR2 = kScriptV2.evaluate(kokoR2.rima);
    assert.equal(evalR2.invariantsPreserved, true);
    assert.equal(evalR2.poincareNorm < 0.999, true);
  });

  await run('E4-6: Bloque SEED standalone también se parsea y evalúa en KScriptV2', () => {
    const baseKoko = kScriptV2.createKokoFromSource(makeBaseKokoSource());
    const standaloneSeed = kScriptV2.createSeed(
      baseKoko,
      [{ module: 'Cube', patch: 'mesh:cube_v2' }],
      {
        id: 'seed_standalone_01',
        changelog: 'Actualiza geometría del cubo',
      }
    );
    const standaloneDoc = `
RIMA: StandaloneSeedDoc
VERSION: "2.0.0"
INVARIANT: Etica >= 0.85
SEED:
    Id["${standaloneSeed.id}"] |
    Target["${standaloneSeed.target}"] |
    Before_Root["${standaloneSeed.before_root}"] |
    After_Root["${standaloneSeed.after_root}"] |
    Cambio: Modulo["Cube"] | Hash_Old["${standaloneSeed.changes[0].hash_old}"] | Hash_New["${standaloneSeed.changes[0].hash_new}"] | Patch["mesh:cube_v2"] |
    Changelog["${standaloneSeed.changelog}"];
RESONANCIA: Vector[0.2, 0.2, 0.2, 0.1, 0.9, 0.1, 0.528, 0.05]
`;
    const rima = kScriptV2.parse(standaloneDoc);
    const res = kScriptV2.evaluate(rima);
    assert.equal(res.historial?.seedEntries?.length, 1);
    assert.equal(res.historial?.seedEntries?.[0]?.id, 'seed_standalone_01');

    const applied = kScriptV2.aplicarSeed(baseKoko, res.historial!.seedEntries![0]);
    assert.equal(applied.rootHash, standaloneSeed.after_root);
  });

  console.log(`\n🎉 Todas las pruebas de Fase E.4 (Seeds aplicables) pasaron (${passed}/${passed})`);
}

main().catch((err) => {
  console.error('❌ Error en tests Fase E.4:', err);
  process.exit(1);
});
