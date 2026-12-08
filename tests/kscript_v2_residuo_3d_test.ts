// Test de integración de Residuo 3D (Capa 4) en .koko v2.0
// Verifica extracción de `residuo_3d` (`data:model/...;base64,...`), Magic Bytes
// (GLB "glTF", glTF JSON, Wavefront OBJ "v "/"f "), rechazo de archivos mentirosos,
// round-trip canónico con `build3DManifiesto` y paridad Rust WASM <-> TypeScript.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { kScriptV2 } from '../src/kscript';
import {
  build3DManifiesto,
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

const SAMPLE_OBJ_B64 = Buffer.from(
  'v 0.0 0.0 0.0\nv 1.0 0.0 0.0\nv 0.0 1.0 0.0\nf 1 2 3\n',
  'utf8'
).toString('base64');

const SAMPLE_GLTF_JSON_B64 = Buffer.from(
  '{"asset":{"version":"2.0"},"meshes":[]}',
  'utf8'
).toString('base64');

async function main() {
  await run('D1: examples/hello_3d.koko evalúa en TS con residuo_3d GLB válido y MANIFIESTO 3d', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'examples/hello_3d.koko'),
      'utf8'
    );
    const res = kScriptV2.evaluate(kScriptV2.parse(src));
    assert.equal(res.manifiesto?.tipo, '3d');
    assert.equal(res.manifiesto?.icono, '3d');
    assert.equal(res.manifiesto?.formato, 'glb');
    assert.ok(res.residuo_3d?.startsWith('data:model/gltf-binary;base64,Z2xURg'));
    assert.equal(res.residuo_renderizable, undefined);
    assert.equal(res.residuo_audio, undefined);
    assert.ok(Math.abs(res.finalState[5] - 0.65) < 1e-6);
  });

  await run('D2: TS extrae residuo_3d para GLB ("glTF"), Wavefront OBJ ("v "/"f ") y glTF JSON', () => {
    const cases: Array<{ label: string; formato?: string; input: string; expectedPrefix: string }> = [
      {
        label: 'GLB crudo + Formato glb',
        formato: 'glb',
        input: 'Z2xURgIAAAA=',
        expectedPrefix: 'data:model/gltf-binary;base64,Z2xURgIAAAA=',
      },
      {
        label: 'Wavefront OBJ texto + Formato obj',
        formato: 'obj',
        input: SAMPLE_OBJ_B64,
        expectedPrefix: `data:model/obj;base64,${SAMPLE_OBJ_B64}`,
      },
      {
        label: 'glTF JSON sin prefijo',
        input: SAMPLE_GLTF_JSON_B64,
        expectedPrefix: `data:model/gltf+json;base64,${SAMPLE_GLTF_JSON_B64}`,
      },
    ];

    for (const c of cases) {
      const formatoSeg = c.formato ? ` | Formato["${c.formato}"]` : '';
      const src = `
RIMA: Model3DCase
MANIFIESTO: Tipo["3d"] | Descripcion["${c.label}"];
RESIDUO: Tipo["3d"]${formatoSeg} | Modelo["${c.input}"];
`;
      const res = kScriptV2.evaluate(kScriptV2.parse(src));
      assert.equal(res.residuo_3d, c.expectedPrefix, `Fallo en ${c.label}`);
      assert.equal(res.residuo_renderizable, undefined, `No debe marcar imagen en ${c.label}`);
      assert.equal(res.residuo_audio, undefined, `No debe marcar audio en ${c.label}`);
    }
  });

  await run('D3: TS rechaza archivo mentiroso (texto plano, "v algo falso" o PNG disfrazado de Tipo["3d"])', () => {
    const fakePlain = `
RIMA: Liar3DPlain
MANIFIESTO: Tipo["3d"] | Descripcion["Modelo falso"];
RESIDUO: Tipo["3d"] | Modelo["dGV4dG8gcGxhbm8="];
`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(fakePlain)),
      /Magic Bytes mismatch: el archivo no es un 3d válido/i
    );

    const fakeVText = Buffer.from('v esto no es un vertice 3d real', 'utf8').toString('base64');
    const fakeObjSentence = `
RIMA: LiarFakeVSentence
MANIFIESTO: Tipo["3d"] | Descripcion["Oración con v "];
RESIDUO: Tipo["3d"] | Modelo["${fakeVText}"];
`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(fakeObjSentence)),
      /Magic Bytes mismatch: el archivo no es un 3d válido/i
    );

    const fakePngAs3D = `
RIMA: LiarPngAs3D
MANIFIESTO: Tipo["3d"] | Descripcion["PNG disfrazado de GLB"];
RESIDUO: Tipo["3d"] | Modelo["data:model/gltf-binary;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="];
`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(fakePngAs3D)),
      /Magic Bytes mismatch: el archivo no es un 3d válido/i
    );
  });

  await run('D4: build3DManifiesto + serializeKokoV2Canonical + importKokoV2Canonical round-trip', () => {
    const state: State8D = {
      conceptual: 0.4,
      temporal: 0.25,
      espacial: 0.5,
      causal: 0.35,
      etica: 0.95,
      energetica: 0.65,
      resonancia: 0.528,
      incertidumbre: 0.08,
    };
    const manifest = buildManifestFromState(state, {
      manifiesto: build3DManifiesto('obj', 'Geometría Kori'),
    });
    const kokoText = `${serializeKokoV2Canonical(manifest)}\nRESIDUO: Tipo["3d"] | Modelo["data:model/obj;base64,${SAMPLE_OBJ_B64}"];\n`;
    const imported = importKokoV2Canonical(kokoText);
    assert.ok(imported);
    assert.deepEqual(imported.manifest.manifiesto, {
      tipo: '3d',
      descripcion: 'Geometría Kori',
      icono: '3d',
      formato: 'obj',
    });
    assert.equal(imported.evaluation.residuo_3d, `data:model/obj;base64,${SAMPLE_OBJ_B64}`);
  });

  await run('D5: Paridad Rust WASM <-> TS para hello_3d.koko, Wavefront OBJ y rechazo de 3D mentiroso', async () => {
    const ok = await initWasmEngine(wasmBytes);
    assert.equal(ok, true);

    const hello3dSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'examples/hello_3d.koko'),
      'utf8'
    );
    const tsHello = kScriptV2.evaluate(kScriptV2.parse(hello3dSrc));
    const wasmHello = await evaluateKokoWasmWithMeta(hello3dSrc);
    assert.equal(wasmHello.engine, hasV3WasmSupport() ? 'wasm' : 'ts-fallback');
    assert.equal(wasmHello.evaluation.residuo_3d, tsHello.residuo_3d);
    assert.deepEqual(wasmHello.evaluation.manifiesto, tsHello.manifiesto);
    assert.equal(wasmHello.evaluation.residuo_renderizable, undefined);
    assert.equal(wasmHello.evaluation.residuo_audio, undefined);

    const objParitySrc = `
RIMA: ObjParity
MANIFIESTO: Tipo["3d"] | Descripcion["Triángulo Wavefront OBJ"];
RESIDUO: Tipo["3d"] | Modelo["${SAMPLE_OBJ_B64}"];
`;
    const tsObj = kScriptV2.evaluate(kScriptV2.parse(objParitySrc));
    const wasmObj = await evaluateKokoWasmWithMeta(objParitySrc);
    assert.equal(wasmObj.engine, hasV3WasmSupport() ? 'wasm' : 'ts-fallback');
    assert.equal(wasmObj.evaluation.residuo_3d, tsObj.residuo_3d);
    assert.equal(wasmObj.evaluation.residuo_3d, `data:model/obj;base64,${SAMPLE_OBJ_B64}`);

    const liar3dWasm = `
RIMA: WasmLiar3D
MANIFIESTO: Tipo["3d"] | Descripcion["Texto falso"];
RESIDUO: Tipo["3d"] | Modelo["dGV4dG8gcGxhbm8="];
`;
    await assert.rejects(
      () => evaluateKokoWasmWithMeta(liar3dWasm),
      /Magic Bytes mismatch: el archivo no es un 3d válido/i
    );
  });

  console.log(`\n🎉 Residuo 3D suite completada: ${passed}/${passed} tests en verde.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
