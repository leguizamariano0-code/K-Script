// Tests de Design System Enlazado (REFERENCIA:, SNAPSHOT: y rollback(ctx))
// Verifica parseo, importación granular vs total, snapshots automáticos/explícitos,
// rollback de estado 8D + TOPOLOGICOS, y evaluación de examples/master_brand.koko + examples/child_app.koko.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { kScriptV2 } from '../src/kscript';
import { initWasmEngine, evaluateKokoWasm } from '../src/kscript/wasmBridge';

let passed = 0;

async function run(label: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

function getStringParam(
  topo: Map<string, kScriptV2.Parametro>,
  key: string
): string | undefined {
  const p = topo.get(key);
  if (!p) return undefined;
  return p.kind === 'String' || p.kind === 'Identifier' ? p.value : undefined;
}

async function main() {
  const wasmPath = path.resolve(process.cwd(), 'src/kscript/wasm/korivm_bg.wasm');
  const wasmBytes = fs.readFileSync(wasmPath);
  const wasmOk = await initWasmEngine(wasmBytes);
  assert.equal(wasmOk, true, 'korivm_bg.wasm debe inicializar correctamente');

  const masterPath = path.resolve(process.cwd(), 'examples/master_brand.koko');
  const childPath = path.resolve(process.cwd(), 'examples/child_app.koko');
  const masterSource = fs.readFileSync(masterPath, 'utf-8');
  const childSource = fs.readFileSync(childPath, 'utf-8');

  await run('R1: Parseo de REFERENCIA (granular, vacío, ausente) y SNAPSHOT', () => {
    const src = `
RIMA: TestReferenciaParser
SNAPSHOT: "antes_de_marca";
REFERENCIA: Archivo["mi_marca.koko"] | Importar["Paleta", "Boton_Pastilla", "Fondo_Glass"];
REFERENCIA: Archivo["base_tokens.koko"];
`;
    const rima = kScriptV2.parse(src);
    assert.equal(rima.version, 'KokoV20');
    assert.equal(rima.statements.length, 3);

    const snap = rima.statements[0].node;
    assert.equal(snap.kind, 'Snapshot');
    if (snap.kind === 'Snapshot') {
      assert.equal(snap.snapshot.label, 'antes_de_marca');
    }

    const refGranular = rima.statements[1].node;
    assert.equal(refGranular.kind, 'Referencia');
    if (refGranular.kind === 'Referencia') {
      assert.equal(refGranular.referencia.archivo, 'mi_marca.koko');
      assert.deepEqual(refGranular.referencia.importar, [
        'Paleta',
        'Boton_Pastilla',
        'Fondo_Glass',
      ]);
    }

    const refAll = rima.statements[2].node;
    assert.equal(refAll.kind, 'Referencia');
    if (refAll.kind === 'Referencia') {
      assert.equal(refAll.referencia.archivo, 'base_tokens.koko');
      assert.deepEqual(refAll.referencia.importar, []);
    }
  });

  await run('R2: Importación granular en examples/child_app.koko -> examples/master_brand.koko', () => {
    const rima = kScriptV2.parse(childSource);
    const ctx = kScriptV2.Evaluator.evaluateToContext(rima, {
      references: { 'master_brand.koko': masterSource },
    });
    const res = kScriptV2.Evaluator.contextToResult(ctx);

    assert.equal(getStringParam(res.topology, 'Nombre'), 'Child App');
    // Hijo conserva su propia Paleta y Fuente
    assert.equal(getStringParam(res.topology, 'Paleta'), '#e94e5a');
    assert.equal(getStringParam(res.topology, 'Fuente'), 'Nunito');
    // Solo se inyectó Boton_Pastilla del maestro
    assert.ok(
      getStringParam(res.topology, 'Boton_Pastilla')?.includes('border-radius: 9999px'),
      'Debe haber importado Boton_Pastilla de master_brand.koko'
    );
    // Fondo_Glass NO fue solicitado, por lo tanto NO debe existir en el hijo
    assert.equal(res.topology.has('Fondo_Glass'), false);

    assert.ok(res.referencia, 'res.referencia debe estar poblado');
    assert.equal(res.referencia?.archivo, 'master_brand.koko');
    assert.deepEqual(res.referencia?.importedKeys, ['Boton_Pastilla']);
    assert.equal(res.canRollback, true);
    assert.equal(res.snapshotCount, 1);
    assert.ok(
      ctx.history.some((h) => h.startsWith('SNAPSHOT')),
      'ctx.history debe registrar el SNAPSHOT previo a REFERENCIA'
    );
    assert.ok(
      ctx.history.some((h) => h.startsWith('referencia:')),
      'ctx.history debe registrar la REFERENCIA aplicada'
    );
  });

  await run('R3: REFERENCIA sin Importar (o con Importar[]) importa todos los TOPOLOGICOS del maestro', () => {
    const srcAllOmitted = `
RIMA: ImportAllOmitted
TOPOLOGICOS: App["Demo"];
REFERENCIA: Archivo["master_brand.koko"];
`;
    const resOmitted = kScriptV2.evaluate(kScriptV2.parse(srcAllOmitted), {
      references: { 'master_brand.koko': masterSource },
    });
    assert.equal(getStringParam(resOmitted.topology, 'App'), 'Demo');
    assert.equal(getStringParam(resOmitted.topology, 'Paleta'), '#af9aca');
    assert.equal(getStringParam(resOmitted.topology, 'Fuente'), 'Inter');
    assert.ok(resOmitted.topology.has('Boton_Pastilla'));
    assert.ok(resOmitted.topology.has('Fondo_Glass'));
    assert.equal(resOmitted.referencia?.importedKeys.length, 4);

    const srcEmptyArr = `
RIMA: ImportAllEmpty
REFERENCIA: Archivo["master_brand.koko"] | Importar[];
`;
    const resEmpty = kScriptV2.evaluate(kScriptV2.parse(srcEmptyArr), {
      references: { 'master_brand.koko': masterSource },
    });
    assert.equal(resEmpty.topology.size, 4);
    assert.ok(resEmpty.topology.has('Fondo_Glass'));
  });

  await run('R4: rollback(ctx) deshace la importación de Design System y restaura 8D + TOPOLOGICOS', () => {
    const rima = kScriptV2.parse(childSource);
    const ctx = kScriptV2.Evaluator.evaluateToContext(rima, {
      references: { 'master_brand.koko': masterSource },
    });

    // Antes del rollback, Boton_Pastilla está presente
    assert.equal(ctx.topology.has('Boton_Pastilla'), true);
    assert.equal(ctx.snapshots.length, 1);

    // Mutar estado tras la importación (simulando edición posterior) y luego revertir
    ctx.state[0] = 0.77;
    ctx.topology.set('TemporalExtra', { kind: 'String', value: 'borrar' });

    const rolledBack = kScriptV2.rollback(ctx);
    assert.equal(rolledBack, true, 'El primer rollback(ctx) debe retornar true');

    const restored = kScriptV2.Evaluator.contextToResult(ctx);
    assert.equal(restored.topology.has('Boton_Pastilla'), false, 'Boton_Pastilla debe desaparecer');
    assert.equal(restored.topology.has('TemporalExtra'), false);
    assert.equal(getStringParam(restored.topology, 'Nombre'), 'Child App');
    assert.equal(getStringParam(restored.topology, 'Paleta'), '#e94e5a');
    assert.equal(getStringParam(restored.topology, 'Fuente'), 'Nunito');
    assert.equal(restored.referencia, undefined);
    assert.equal(restored.canRollback, false);
    // El estado 8D previo a REFERENCIA era el default [0, 0, 0, 0, 0.85, 0, 0.5, 0]
    assert.equal(restored.finalState[0], 0);
    assert.equal(restored.finalState[4], 0.85);

    // Un segundo rollback sin snapshots devuelve false
    assert.equal(kScriptV2.rollback(ctx), false);
  });

  await run('R5: SNAPSHOT explícito + mutaciones 8D/TOPOLOGICOS + rollback(ctx)', () => {
    const src = `
RIMA: ExplicitSnapshot
TOPOLOGICOS: Paleta["#e94e5a"] | Modo["claro"];
RESONANCIA: Vector[0.10, 0.20, 0.30, 0.10, 0.92, 0.40, 0.528, 0.05];
SNAPSHOT: "checkpoint_1";
TOPOLOGICOS: Paleta["#000000"] | Extra["temporal"];
RESONANCIA: Vector[0.50, 0.40, 0.20, 0.20, 0.97, 0.80, 0.741, 0.15];
`;
    const ctx = kScriptV2.Evaluator.evaluateToContext(kScriptV2.parse(src));
    assert.equal(getStringParam(ctx.topology, 'Paleta'), '#000000');
    assert.ok(Math.abs(ctx.state[0] - 0.5) < 1e-9);
    assert.equal(ctx.snapshots.length, 1);

    assert.equal(kScriptV2.rollback(ctx), true);
    assert.equal(getStringParam(ctx.topology, 'Paleta'), '#e94e5a');
    assert.equal(getStringParam(ctx.topology, 'Modo'), 'claro');
    assert.equal(ctx.topology.has('Extra'), false);
    assert.ok(Math.abs(ctx.state[0] - 0.1) < 1e-9);
    assert.ok(Math.abs(ctx.state[4] - 0.92) < 1e-9);
  });

  await run('R6: Evaluación vía bridge evaluateKokoWasm + error en referencia inexistente', async () => {
    const res = await evaluateKokoWasm(childSource, {
      references: { 'master_brand.koko': masterSource },
    });
    assert.equal(res.referencia?.archivo, 'master_brand.koko');
    assert.deepEqual(res.referencia?.importedKeys, ['Boton_Pastilla']);
    assert.equal(res.canRollback, true);
    assert.ok(getStringParam(res.topology, 'Boton_Pastilla'));
    assert.equal(getStringParam(res.topology, 'Paleta'), '#e94e5a');

    await assert.rejects(
      async () => {
        await evaluateKokoWasm(
          'RIMA: MissingRef\nREFERENCIA: Archivo["no_existe_404.koko"] | Importar["Paleta"];\n'
        );
      },
      /referencia a Design System no encontrada/i
    );
  });

  console.log(`\n🎉 Todas las pruebas de REFERENCIA / Design System pasaron (${passed}/${passed}).\n`);
}

main().catch((err) => {
  console.error('❌ Error en test suite de REFERENCIA:', err);
  process.exit(1);
});
