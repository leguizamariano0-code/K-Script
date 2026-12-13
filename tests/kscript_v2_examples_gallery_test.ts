// Test de Integración de Galería Pública .koko + Especificación v3.0
// Verifica paridad entre examples/ y public/examples/, documentación SPEC_v3.0.md,
// y ejecución completa en KScriptV2 + puente WASM de los 8 ejemplos oficiales.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { kScriptV2 } from '../src/kscript/index';
import { initWasmEngine, evaluateKokoWasmWithMeta } from '../src/kscript/wasmBridge';

let passed = 0;

async function run(label: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

const EXPECTED_GALLERY_FILES = [
  'hello_image.koko',
  'hello_audio.koko',
  'hello_3d.koko',
  'hello_composicion.koko',
  'hello_modules.koko',
  'ayni_master_brand.koko',
  'recursos.koko',
  'merkle_tree.koko',
  'banking_secure.koko',
  'sandbox_test.koko',
  'seeds_test.koko',
  'telemetria_test.koko',
  'ayni_hello_app.koko',
  'ayni_reproductor.koko',
  'ayni_galeria.koko',
  'ayni_sinesthesia.koko',
  'master_brand.koko',
  'child_app.koko',
  'integration_demo.koko',
] as const;

async function main() {
  const rootDir = process.cwd();
  const examplesDir = path.resolve(rootDir, 'examples');
  const publicExamplesDir = path.resolve(rootDir, 'public/examples');
  const wasmPath = path.resolve(rootDir, 'src/kscript/wasm/korivm_bg.wasm');

  await initWasmEngine(fs.readFileSync(wasmPath));

  await run('GALLERY-1: docs/SPEC_v3.0.md y examples/README.md existen con secciones requeridas', () => {
    const specPath = path.resolve(rootDir, 'docs/SPEC_v3.0.md');
    const readmePath = path.resolve(examplesDir, 'README.md');
    assert.equal(fs.existsSync(specPath), true, 'Debe existir docs/SPEC_v3.0.md');
    assert.equal(fs.existsSync(readmePath), true, 'Debe existir examples/README.md');

    const spec = fs.readFileSync(specPath, 'utf8');
    assert.ok(spec.includes('EBNF'), 'SPEC_v3.0.md debe contener gramática EBNF');
    assert.ok(spec.includes('Magic Bytes'), 'SPEC_v3.0.md debe incluir tabla de Magic Bytes');
    assert.ok(spec.includes('ML-DSA-44'), 'SPEC_v3.0.md debe documentar seguridad ML-DSA-44');
    assert.ok(spec.includes('Extensibilidad'), 'SPEC_v3.0.md debe documentar reglas de extensibilidad');

    const readme = fs.readFileSync(readmePath, 'utf8');
    for (const file of EXPECTED_GALLERY_FILES) {
      assert.ok(readme.includes(file), `examples/README.md debe documentar ${file}`);
    }
  });

  await run('GALLERY-2: Todos los ejemplos están presentes y sincronizados entre examples/ y public/examples/', () => {
    for (const file of EXPECTED_GALLERY_FILES) {
      const repoFile = path.join(examplesDir, file);
      const publicFile = path.join(publicExamplesDir, file);
      assert.equal(fs.existsSync(repoFile), true, `Falta examples/${file}`);
      assert.equal(fs.existsSync(publicFile), true, `Falta public/examples/${file}`);
      assert.equal(
        fs.readFileSync(repoFile, 'utf8'),
        fs.readFileSync(publicFile, 'utf8'),
        `${file} difiere entre examples/ y public/examples/`
      );
    }
  });

  await run('GALLERY-3: hello_image.koko, hello_audio.koko y hello_3d.koko evalúan sus medios', async () => {
    const imgSrc = fs.readFileSync(path.join(examplesDir, 'hello_image.koko'), 'utf8');
    const imgBridge = await evaluateKokoWasmWithMeta(imgSrc);
    assert.ok(imgBridge.evaluation.residuo_renderizable?.startsWith('data:image/png;base64,'));
    assert.ok(imgBridge.evaluation.finalState[4] >= 0.85);
    assert.ok(imgBridge.evaluation.poincareNorm < 0.999);

    const audSrc = fs.readFileSync(path.join(examplesDir, 'hello_audio.koko'), 'utf8');
    const audBridge = await evaluateKokoWasmWithMeta(audSrc);
    assert.equal(audBridge.evaluation.manifiesto?.tipo, 'audio');
    assert.ok(audBridge.evaluation.residuo_audio?.startsWith('data:audio/wav;base64,'));

    const d3Src = fs.readFileSync(path.join(examplesDir, 'hello_3d.koko'), 'utf8');
    const d3Bridge = await evaluateKokoWasmWithMeta(d3Src);
    assert.equal(d3Bridge.evaluation.manifiesto?.tipo, '3d');
    assert.ok(d3Bridge.evaluation.residuo_3d?.startsWith('data:model/gltf-binary;base64,'));
  });

  await run('GALLERY-4: hello_composicion.koko y hello_modules.koko preservan Z-Index, Lazy y Sandbox', async () => {
    const compSrc = fs.readFileSync(path.join(examplesDir, 'hello_composicion.koko'), 'utf8');
    const compRes = (await evaluateKokoWasmWithMeta(compSrc)).evaluation;
    assert.equal(compRes.manifiesto?.tipo, 'composicion');
    assert.equal(compRes.composicion?.length, 3);
    assert.deepEqual(
      compRes.composicion?.map((c) => c.z),
      [-1, 0, 1]
    );

    const modSrc = fs.readFileSync(path.join(examplesDir, 'hello_modules.koko'), 'utf8');
    const modRes = (await evaluateKokoWasmWithMeta(modSrc)).evaluation;
    assert.equal(modRes.manifiesto?.tipo, 'modulos');
    assert.equal(modRes.modulos?.length, 3);
    assert.equal(modRes.modulos?.[0]?.lazy, true);
    assert.equal(modRes.modulos?.[0]?.activo, false);
    assert.equal(modRes.modulos?.[1]?.sandbox, true);
    assert.equal(modRes.modulos?.[2]?.lazy, false);
    assert.equal(modRes.modulos?.[2]?.activo, true);
  });

  await run('GALLERY-5: master_brand.koko, child_app.koko e integration_demo.koko evalúan sin errores', async () => {
    const getTopoStr = (topo: Map<string, kScriptV2.Parametro>, key: string): string | undefined => {
      const p = topo.get(key);
      return p && (p.kind === 'String' || p.kind === 'Identifier') ? p.value : undefined;
    };

    const ayniSrc = fs.readFileSync(path.join(examplesDir, 'ayni_master_brand.koko'), 'utf8');
    const ayniRes = (await evaluateKokoWasmWithMeta(ayniSrc)).evaluation;
    assert.equal(ayniRes.manifiesto?.tipo, 'design-system');
    assert.equal(getTopoStr(ayniRes.topology, 'Sistema'), 'Ayni');
    assert.equal(getTopoStr(ayniRes.topology, 'Paleta'), '#af9aca');
    assert.equal(ayniRes.uiTree?.sections.length, 2);

    const recSrc = fs.readFileSync(path.join(examplesDir, 'recursos.koko'), 'utf8');
    const recRes = (await evaluateKokoWasmWithMeta(recSrc)).evaluation;
    assert.equal(recRes.recursos_declarados?.memoriaMax, '128MB');
    assert.equal(recRes.recursos_declarados?.gpuMax, '64MB');
    assert.equal(recRes.recursos_declarados?.cpuMax, '50%');

    const merkleSrc = fs.readFileSync(path.join(examplesDir, 'merkle_tree.koko'), 'utf8');
    const merkleRes = (await evaluateKokoWasmWithMeta(merkleSrc)).evaluation;
    assert.equal(merkleRes.indice.modules.length, 3);
    assert.equal(merkleRes.historial?.seeds.length, 3);
    assert.equal(merkleRes.modulos?.length, 3);

    const bankSrc = fs.readFileSync(path.join(examplesDir, 'banking_secure.koko'), 'utf8');
    const bankRes = (await evaluateKokoWasmWithMeta(bankSrc)).evaluation;
    assert.equal(bankRes.modulos?.length, 3);
    assert.equal(bankRes.modulos?.[0]?.restringido, true);
    assert.deepEqual(bankRes.modulos?.[0]?.capacidades, ['datos_receptor:read']);

    const sandboxSrc = fs.readFileSync(path.join(examplesDir, 'sandbox_test.koko'), 'utf8');
    const sandboxRes = (await evaluateKokoWasmWithMeta(sandboxSrc)).evaluation;
    assert.equal(sandboxRes.modulos?.length, 3);
    assert.equal(sandboxRes.modulos?.[0]?.estado, 'activo');
    assert.equal(sandboxRes.modulos?.[1]?.estado, 'activo');
    assert.equal(sandboxRes.modulos?.[2]?.estado, 'failed');

    const seedsSrc = fs.readFileSync(path.join(examplesDir, 'seeds_test.koko'), 'utf8');
    const seedsRes = (await evaluateKokoWasmWithMeta(seedsSrc)).evaluation;
    assert.equal(seedsRes.indice.modules.length, 3);
    assert.equal(seedsRes.historial?.seedEntries?.length, 2);
    const koko0 = kScriptV2.createKokoFromSource(seedsSrc);
    const koko1 = kScriptV2.aplicarSeed(koko0, seedsRes.historial!.seedEntries![0]);
    const koko2 = kScriptV2.aplicarSeed(koko1, seedsRes.historial!.seedEntries![1]);
    assert.equal(koko2.rootHash, seedsRes.historial!.seedEntries![1].after_root);

    const telSrc = fs.readFileSync(path.join(examplesDir, 'telemetria_test.koko'), 'utf8');
    const telRes = (await evaluateKokoWasmWithMeta(telSrc)).evaluation;
    assert.ok(telRes.telemetria, 'telemetria_test.koko debe exponer telemetria');
    assert.equal(telRes.telemetria.destinos.length, 2);
    assert.equal(telRes.telemetria.datos_permitidos.length, 3);
    assert.equal(telRes.telemetria.whitelist.length, 6);
    assert.ok(
      (telRes.historial_telemetria?.length ?? 0) >= 1 &&
        telRes.historial_telemetria?.[0]?.permitido === true
    );

    const ayniAppSrc = fs.readFileSync(path.join(examplesDir, 'ayni_hello_app.koko'), 'utf8');
    const ayniAppRes = (await evaluateKokoWasmWithMeta(ayniAppSrc)).evaluation;
    assert.ok(ayniAppRes.uiTree, 'ayni_hello_app.koko debe exponer uiTree (Fase C.a)');
    assert.equal(ayniAppRes.uiTree.sections.length, 1);
    assert.equal(ayniAppRes.uiTree.sections[0].name, 'General');
    assert.ok(ayniAppRes.uiTree.sections[0].windRose);
    assert.equal(ayniAppRes.uiTree.theme?.essence, 'Amatista');

    const repSrc = fs.readFileSync(path.join(examplesDir, 'ayni_reproductor.koko'), 'utf8');
    const repRes = (await evaluateKokoWasmWithMeta(repSrc)).evaluation;
    assert.ok(repRes.uiTree, 'ayni_reproductor.koko debe exponer uiTree (Fase C.b)');
    assert.equal(repRes.uiTree.sections[0].componente, 'Reproductor');
    assert.equal(repRes.uiTree.theme?.essence, 'Amatista');

    const galSrc = fs.readFileSync(path.join(examplesDir, 'ayni_galeria.koko'), 'utf8');
    const galRes = (await evaluateKokoWasmWithMeta(galSrc)).evaluation;
    assert.ok(galRes.uiTree, 'ayni_galeria.koko debe exponer uiTree (Fase C.b)');
    assert.equal(galRes.uiTree.sections[0].componente, 'Galeria');
    assert.equal(galRes.uiTree.theme?.essence, 'Cósmica');

    const synSrc = fs.readFileSync(path.join(examplesDir, 'ayni_sinesthesia.koko'), 'utf8');
    const synRes = (await evaluateKokoWasmWithMeta(synSrc)).evaluation;
    assert.ok(synRes.uiTree, 'ayni_sinesthesia.koko debe exponer uiTree (Fase C.c)');
    assert.equal(synRes.uiTree.sections.length, 2);
    assert.equal(synRes.uiTree.sections[0].componente, 'Reproductor');
    assert.equal(synRes.uiTree.sections[1].componente, 'Chat');

    const masterSrc = fs.readFileSync(path.join(examplesDir, 'master_brand.koko'), 'utf8');
    const masterRes = kScriptV2.evaluate(kScriptV2.parse(masterSrc));
    assert.equal(masterRes.manifiesto?.tipo, 'design-system');
    assert.equal(getTopoStr(masterRes.topology, 'Paleta'), '#af9aca');
    assert.ok(getTopoStr(masterRes.topology, 'Boton_Pastilla'));

    const childSrc = fs.readFileSync(path.join(examplesDir, 'child_app.koko'), 'utf8');
    const childRes = (await evaluateKokoWasmWithMeta(childSrc)).evaluation;
    assert.equal(childRes.manifiesto?.tipo, 'app');
    assert.equal(childRes.referencia?.archivo, 'master_brand.koko');
    assert.equal(childRes.canRollback, true);
    assert.deepEqual(childRes.referencia?.importedKeys, ['Boton_Pastilla']);
    assert.equal(getTopoStr(childRes.topology, 'Paleta'), '#e94e5a');
    assert.ok(getTopoStr(childRes.topology, 'Boton_Pastilla'));

    const intSrc = fs.readFileSync(path.join(examplesDir, 'integration_demo.koko'), 'utf8');
    const intRes = (await evaluateKokoWasmWithMeta(intSrc)).evaluation;
    assert.equal(intRes.invariantsPreserved, true);
    assert.ok(intRes.finalState[4] >= 0.85);
    assert.ok(intRes.poincareNorm < 0.999);
    assert.ok(intRes.history.length >= 10);
  });

  console.log(`\n🎉 Todas las pruebas de la galería pública pasaron (${passed}/${passed})`);
}

main().catch((err) => {
  console.error('❌ Error en tests de galería:', err);
  process.exit(1);
});
