// Test de Fase E.1: Índice Merkle DAG (INDICE:), HISTORIAL y verificación BLAKE3
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { kScriptV2 } from '../src/kscript/index';
import { evaluateKokoWasmWithMeta, initWasmEngine } from '../src/kscript/wasmBridge';

let passed = 0;

async function run(label: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

async function main() {
  const rootDir = process.cwd();
  const wasmPath = path.resolve(rootDir, 'src/kscript/wasm/korivm_bg.wasm');
  await initWasmEngine(fs.readFileSync(wasmPath));

  await run('INDICE-1: Parser lee INDICE y HISTORIAL sin decodificar los módulos', () => {
    // Recurso no es Base64 ni payload decodificable, pero el parser no debe decodificarlo.
    const rawPayload = 'raw:not_base64_payload!@#';
    const expectedHash = kScriptV2.computeModuleHash(rawPayload);
    const src = `
RIMA: IndiceParserOnly
MANIFIESTO: Tipo["modulos"];
INDICE:
    modulo[Fondo] = blake3:00abcd1234 | size:2KB | deps:[];
    modulo[Escena] = "${expectedHash}" | size:4KB | deps:[Fondo, Luz];
HISTORIAL: Seeds["seed_alpha", "seed_beta"];
MODULOS:
    MODULO: Nombre["Escena"] | Tipo["3d"] | Lazy[true] | Sandbox[true] | Z[0] | Recurso["${rawPayload}"];
`;
    const rima = kScriptV2.parse(src);
    assert.equal(rima.version, 'KokoV20');

    const idxStmt = rima.statements.find((s) => s.node.kind === 'Index');
    assert.ok(idxStmt && idxStmt.node.kind === 'Index');
    assert.equal(idxStmt.node.index.modules.length, 2);
    assert.deepEqual(idxStmt.node.index.modules[0], {
      name: 'Fondo',
      hash: 'blake3:00abcd1234',
      size_bytes: 2 * 1024,
      deps: [],
      capacidades: [],
      puede_llamar: [],
      no_puede_llamar: [],
    });
    assert.deepEqual(idxStmt.node.index.modules[1], {
      name: 'Escena',
      hash: expectedHash,
      size_bytes: 4 * 1024,
      deps: ['Fondo', 'Luz'],
      capacidades: [],
      puede_llamar: [],
      no_puede_llamar: [],
    });

    const histStmt = rima.statements.find((s) => s.node.kind === 'Historial');
    assert.ok(histStmt && histStmt.node.kind === 'Historial');
    assert.deepEqual(histStmt.node.historial.seeds, ['seed_alpha', 'seed_beta']);

    const modStmt = rima.statements.find((s) => s.node.kind === 'Modulos');
    assert.ok(modStmt && modStmt.node.kind === 'Modulos');
    assert.equal(modStmt.node.modulos[0].hash, expectedHash);
  });

  await run('INDICE-2: Evaluador lee INDICE primero, expone EvaluationResult.indice y valida hashes de merkle_tree.koko', async () => {
    const src = fs.readFileSync(path.resolve(rootDir, 'examples/merkle_tree.koko'), 'utf8');
    const rima = kScriptV2.parse(src);
    const res = kScriptV2.evaluate(rima);

    assert.equal(res.indice.modules.length, 3);
    assert.deepEqual(
      res.indice.modules.map((m) => m.name),
      ['Fondo_Base', 'Malla_Cubo', 'HUD_Panel']
    );
    assert.deepEqual(res.indice.modules[2].deps, ['Fondo_Base', 'Malla_Cubo']);
    assert.deepEqual(res.historial?.seeds, [
      'seed_00_fondo_base',
      'seed_01_malla_cubo',
      'seed_02_hud_ayni',
    ]);
    assert.ok(res.history[0]?.startsWith('indice:'), 'INDICE debe leerse antes que el resto');

    for (const entry of res.indice.modules) {
      const mod = res.modulos?.find((m) => m.nombre === entry.name);
      assert.ok(mod, `Falta módulo ${entry.name}`);
      assert.equal(mod.hash, entry.hash);
      assert.equal(kScriptV2.computeModuleHash(mod.recurso), entry.hash);
    }

    // Incluso si INDICE aparece al final del archivo, el evaluador lo lee primero
    const lateIndiceSrc = `
RIMA: LateIndice
MODULOS:
    MODULO: Nombre["Alpha"] | Tipo["app"] | Lazy[false] | Sandbox[false] | Z[0] | Recurso["alpha_body"];
INDICE:
    modulo[Alpha] = ${kScriptV2.computeModuleHash('alpha_body')} | size:1KB | deps:[];
`;
    const lateRes = kScriptV2.evaluate(kScriptV2.parse(lateIndiceSrc));
    assert.ok(lateRes.history[0]?.startsWith('indice:'));

    // Archivo sin INDICE expone { modules: [] } por defecto
    const emptyRes = kScriptV2.evaluate(kScriptV2.parse('RIMA: SinIndice\n'));
    assert.deepEqual(emptyRes.indice, { modules: [] });

    // Puente WASM devuelve indice y historial completos
    const bridgeMeta = await evaluateKokoWasmWithMeta(src);
    assert.equal(bridgeMeta.evaluation.indice.modules.length, 3);
    assert.equal(bridgeMeta.evaluation.historial?.seeds.length, 3);
  });

  await run('INDICE-3: Adulteración de módulo o módulo faltante produce error claro', async () => {
    const src = fs.readFileSync(path.resolve(rootDir, 'examples/merkle_tree.koko'), 'utf8');
    const tampered = src.replace('ui:hud_overlay_v1', 'ui:hud_overlay_tampered');

    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(tampered)),
      (err: unknown) =>
        err instanceof Error &&
        err.message.includes("hash BLAKE3 de módulo 'HUD_Panel' no coincide con INDICE")
    );

    await assert.rejects(
      () => evaluateKokoWasmWithMeta(tampered),
      (err: unknown) =>
        err instanceof Error &&
        err.message.includes("hash BLAKE3 de módulo 'HUD_Panel' no coincide con INDICE")
    );

    const missingMod = `
RIMA: MissingModule
INDICE:
    modulo[Fantasma] = ${kScriptV2.computeModuleHash('fantasma')} | size:1KB | deps:[];
`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(missingMod)),
      (err: unknown) =>
        err instanceof Error &&
        err.message === "módulo 'Fantasma' declarado en INDICE no existe en el archivo"
    );
  });

  await run('INDICE-4: Dependencias inexistentes o cíclicas en el Merkle DAG son rechazadas', () => {
    const missingDep = `
RIMA: MissingDep
INDICE:
    modulo[A] = ${kScriptV2.computeModuleHash('a')} | size:1KB | deps:[NoExiste];
MODULOS:
    MODULO: Nombre["A"] | Tipo["app"] | Lazy[false] | Sandbox[false] | Z[0] | Recurso["a"];
`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(missingDep)),
      (err: unknown) =>
        err instanceof Error &&
        err.message === "dependencia 'NoExiste' del módulo 'A' en INDICE no existe"
    );

    const cyclicDag = `
RIMA: CyclicDag
INDICE:
    modulo[A] = ${kScriptV2.computeModuleHash('a')} | size:1KB | deps:[B];
    modulo[B] = ${kScriptV2.computeModuleHash('b')} | size:1KB | deps:[A];
MODULOS:
    MODULO: Nombre["A"] | Tipo["app"] | Lazy[false] | Sandbox[false] | Z[0] | Recurso["a"];
    MODULO: Nombre["B"] | Tipo["app"] | Lazy[false] | Sandbox[false] | Z[1] | Recurso["b"];
`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(cyclicDag)),
      (err: unknown) =>
        err instanceof Error &&
        err.message.includes('ciclo detectado en grafo de dependencias INDICE')
    );
  });

  console.log(`\n🎉 Todas las pruebas de Fase E.1 (INDICE Merkle DAG) pasaron (${passed}/${passed})`);
}

main().catch((err) => {
  console.error('❌ Error en tests de Fase E.1:', err);
  process.exit(1);
});
