// Test de Aislamiento Físico con Web Workers Reales (FASE E.3)
// Verifica:
// 1. spawnModuleWorker + WebAssembly.compile (módulo WASM aislado sin SharedArrayBuffer).
// 2. sendToWorker con Transferable (ownership transferido: byteLength === 0).
// 3. Aislamiento de errores (worker.onerror / worker.on('error')) sin tumbar otros Workers ni el runtime principal.
// 4. Evaluación paralela de examples/sandbox_test.koko (Modulo_A main, Modulo_B worker paralelo, Modulo_C crash aislado).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { kScriptV2 } from '../src/kscript/index';
import {
  IsolatedWorkerCrashError,
  compileWasmModule,
  getActiveWorkerIds,
  getWorkerMetrics,
  killAllWorkers,
  killWorker,
  sendToWorker,
  spawnModuleWorker,
} from '../src/kscript/workerRuntime';
import {
  evaluateKokoWasmWithMeta,
  getCompiledWasmModule,
  initWasmEngine,
} from '../src/kscript/wasmBridge';

let passed = 0;

async function run(label: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

async function main() {
  const rootDir = process.cwd();
  const wasmPath = path.resolve(rootDir, 'src/kscript/wasm/korivm_bg.wasm');
  const wasmBytes = fs.readFileSync(wasmPath);

  await run('WORKERS-1: spawnModuleWorker instancia WebAssembly.Module aislado y sendToWorker transfiere ArrayBuffer', async () => {
    const compiled = await compileWasmModule(wasmBytes);
    const metrics = await spawnModuleWorker('unit_worker_1', compiled, [0.1, 0.2, 0.3, 0.1, 0.92, 0.4, 0.528, 0.05]);

    assert.equal(metrics.status, 'ready');
    assert.equal(metrics.hasWasm, true);
    assert.ok(metrics.wasmVersion && metrics.wasmVersion.length > 0);
    assert.equal(metrics.isolatedHeap, true);
    assert.equal(metrics.usesSharedArrayBuffer, false);

    const payload = new Uint8Array([10, 20, 30, 40]);
    const rawBuffer = payload.buffer;
    assert.equal(rawBuffer.byteLength, 4);

    const pong = await sendToWorker('unit_worker_1', {
      type: 'PING',
      payloadBuffer: rawBuffer,
    });

    // El ArrayBuffer fue transferido (zero-copy ownership transfer), no compartido
    assert.equal(rawBuffer.byteLength, 0, 'ArrayBuffer original debe quedar detached (byteLength === 0)');
    assert.equal(pong.type, 'PONG');
    assert.ok(pong.transferBuffer instanceof ArrayBuffer);
    assert.deepEqual(Array.from(new Uint8Array(pong.transferBuffer)), [10, 20, 30, 40]);

    const killed = await killWorker('unit_worker_1');
    assert.equal(killed, true);
    assert.equal(getWorkerMetrics('unit_worker_1'), undefined);
  });

  await run('WORKERS-2: SharedArrayBuffer es rechazado explícitamente para garantizar aislamiento sin memoria compartida', async () => {
    await spawnModuleWorker('unit_sab_guard', null);
    try {
      const sab = new SharedArrayBuffer(16);
      await assert.rejects(
        () =>
          sendToWorker('unit_sab_guard', {
            type: 'CUSTOM',
            data: sab,
          }),
        /SharedArrayBuffer no está permitido/
      );
    } finally {
      await killWorker('unit_sab_guard');
    }
  });

  await run('WORKERS-3: Crash no capturado en un Worker se aísla por onerror sin afectar Workers hermanos', async () => {
    const errorReports: Array<{ moduleId: string; message: string; isolated: true }> = [];

    await spawnModuleWorker('sibling_alive', null);
    await spawnModuleWorker('crashing_worker', null, undefined, {
      onError: (rep) => {
        errorReports.push({
          moduleId: rep.moduleId,
          message: rep.message,
          isolated: rep.isolated,
        });
      },
    });

    try {
      await assert.rejects(
        () =>
          sendToWorker('crashing_worker', {
            type: 'EXEC_MODULE',
            module: {
              nombre: 'CrashingMod',
              tipo: 'app',
              lazy: false,
              sandbox: true,
              z: 1,
              recurso: 'worker:crash:Boom inside worker',
              capacidades: [],
              puede_llamar: [],
              no_puede_llamar: [],
              restringido: false,
            },
          }),
        (err: unknown) =>
          err instanceof IsolatedWorkerCrashError &&
          err.isolated === true &&
          err.message.includes('Boom inside worker')
      );

      assert.equal(errorReports.length, 1);
      assert.equal(errorReports[0].moduleId, 'crashing_worker');
      assert.equal(errorReports[0].isolated, true);
      assert.equal(getWorkerMetrics('crashing_worker')?.status, 'failed');

      // El Worker hermano sigue vivo y respondiendo normalmente
      const aliveRes = await sendToWorker('sibling_alive', { type: 'PING' });
      assert.equal(aliveRes.type, 'PONG');
      assert.equal(getWorkerMetrics('sibling_alive')?.status, 'ready');
    } finally {
      await killWorker('sibling_alive');
      await killWorker('crashing_worker');
    }
  });

  await run('WORKERS-4: examples/sandbox_test.koko ejecuta Modulo_A (main), Modulo_B (worker paralelo) y aisla crash de Modulo_C', async () => {
    const ok = await initWasmEngine(wasmBytes);
    assert.equal(ok, true);
    const compiled = getCompiledWasmModule();
    assert.ok(compiled instanceof WebAssembly.Module);

    const sandboxSrc = fs.readFileSync(path.resolve(rootDir, 'examples/sandbox_test.koko'), 'utf8');
    const workerErrors: string[] = [];

    const { evaluation } = await evaluateKokoWasmWithMeta(sandboxSrc, {
      onWorkerError: (rep) => {
        workerErrors.push(`${rep.moduleId}:${rep.message}`);
      },
    });

    assert.equal(evaluation.invariantsPreserved, true);
    assert.ok(evaluation.finalState[4] >= 0.85);
    assert.ok(evaluation.poincareNorm < 0.999);
    assert.equal(evaluation.modulos?.length, 3);

    const modA = evaluation.modulos?.find((m) => m.nombre === 'Modulo_A');
    const modB = evaluation.modulos?.find((m) => m.nombre === 'Modulo_B');
    const modC = evaluation.modulos?.find((m) => m.nombre === 'Modulo_C');

    assert.ok(modA && modB && modC);

    // Modulo_A: hilo principal (Sandbox[false])
    assert.equal(modA.sandbox, false);
    assert.equal(modA.executionTarget, 'main');
    assert.equal(modA.estado, 'activo');
    assert.equal(modA.activo, true);
    assert.ok((modA.durationMs ?? 0) >= 120);

    // Modulo_B: Worker aislado con éxito (Sandbox[true])
    assert.equal(modB.sandbox, true);
    assert.equal(modB.executionTarget, 'worker');
    assert.equal(modB.estado, 'activo');
    assert.equal(modB.activo, true);
    assert.ok((modB.durationMs ?? 0) >= 120);
    const modBStatus = evaluation.topology.get('worker_Modulo_B_status');
    assert.equal(modBStatus?.kind === 'String' ? modBStatus.value : undefined, 'completed');

    // Modulo_C: Worker aislado que crashea sin afectar A ni B ni el resultado global
    assert.equal(modC.sandbox, true);
    assert.equal(modC.executionTarget, 'worker');
    assert.equal(modC.estado, 'failed');
    assert.equal(modC.activo, false);
    assert.ok(modC.error?.includes('Simulated module C panic'));
    assert.equal(workerErrors.length, 1);

    // Paralelismo real: A (~160ms) + B (~160ms) juntos tardan menos que la suma secuencial
    assert.ok(evaluation.workerStats);
    assert.equal(evaluation.workerStats.spawnedCount, 2);
    assert.equal(evaluation.workerStats.completedCount, 1);
    assert.equal(evaluation.workerStats.failedCount, 1);
    assert.equal(evaluation.workerStats.parallelSpeedup, true);
    assert.ok(
      evaluation.workerStats.totalWallTimeMs < (modA.durationMs! + modB.durationMs!) * 0.85,
      `Se esperaba ejecución paralela: wall=${evaluation.workerStats.totalWallTimeMs}ms vs A=${modA.durationMs}ms + B=${modB.durationMs}ms`
    );

    // Sin Workers colgados tras finalizar evaluación
    assert.deepEqual(getActiveWorkerIds(), []);
  });

  await run('WORKERS-5: Módulos Lazy[true] | Sandbox[true] no spawnean Workers hasta ser despertados', async () => {
    const src = `RIMA: LazySandboxSkip
VERSION: "3.0.0";
INVARIANT: Etica >= 0.85;
MODULOS:
    MODULO: Nombre["Dormido"] | Tipo["app"] | Lazy[true] | Sandbox[true] | Z[0] | Recurso["worker:crash:ShouldNotRun"];
    MODULO: Nombre["Despierto"] | Tipo["app"] | Lazy[false] | Sandbox[true] | Z[1] | Recurso["layout_ui"];
`;
    const rima = kScriptV2.parse(src);
    const res = await kScriptV2.evaluateAsync(rima);

    assert.equal(res.modulos?.[0]?.estado, 'dormido_lazy');
    assert.equal(res.modulos?.[0]?.activo, false);
    assert.equal(res.modulos?.[1]?.estado, 'activo');
    assert.equal(res.modulos?.[1]?.activo, true);
    assert.equal(res.workerStats?.spawnedCount, 1);
    assert.equal(res.workerStats?.failedCount, 0);
  });

  await killAllWorkers();
  console.log(`\n🎉 Todas las pruebas de Fase E.3 (Web Workers Reales) pasaron (${passed}/${passed})`);
}

main().catch(async (err) => {
  await killAllWorkers();
  console.error('❌ Error en tests de Fase E.3:', err);
  process.exit(1);
});
