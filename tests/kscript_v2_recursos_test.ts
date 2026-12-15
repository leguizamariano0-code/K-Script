// Test de Fase B.5: Declaración de Recursos (RECURSOS:) y validación de presupuesto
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

  await run('RECURSOS-1: Helpers de unidades de memoria, CPU y formato humano', () => {
    assert.equal(kScriptV2.parseMemoryBudgetBytes('512KB'), 512 * 1024);
    assert.equal(kScriptV2.parseMemoryBudgetBytes('128MB'), 128 * 1024 * 1024);
    assert.equal(kScriptV2.parseMemoryBudgetBytes('2GB'), 2 * 1024 * 1024 * 1024);
    assert.equal(kScriptV2.parseMemoryBudgetBytes('1.5MB'), Math.round(1.5 * 1024 * 1024));
    assert.equal(kScriptV2.parseMemoryBudgetBytes('128'), null);
    assert.equal(kScriptV2.parseMemoryBudgetBytes('-5MB'), null);

    assert.equal(kScriptV2.parseCpuPercent('50%'), 50);
    assert.equal(kScriptV2.parseCpuPercent('100%'), 100);
    assert.equal(kScriptV2.parseCpuPercent('150%'), null);
    assert.equal(kScriptV2.parseCpuPercent('abc'), null);

    assert.equal(kScriptV2.formatBytesHuman(512 * 1024), '512KB');
    assert.equal(kScriptV2.formatBytesHuman(128 * 1024 * 1024), '128MB');
  });

  await run('RECURSOS-2: Parser soporta RECURSOS en Capa 0 y rechaza unidades inválidas', () => {
    const src = `
RIMA: RecursosDemo
RECURSOS: Memoria_Max["128MB"] | GPU_Max["64MB"] | CPU_Max["50%"];
`;
    const rima = kScriptV2.parse(src);
    assert.equal(rima.version, 'KokoV20');
    assert.equal(rima.statements.length, 1);
    const stmt = rima.statements[0].node;
    assert.equal(stmt.kind, 'Recursos');
    if (stmt.kind === 'Recursos') {
      assert.equal(stmt.recursos.memoriaMax, '128MB');
      assert.equal(stmt.recursos.gpuMax, '64MB');
      assert.equal(stmt.recursos.cpuMax, '50%');
    }

    const unquoted = kScriptV2.parse('RIMA: Unquoted\nRECURSOS: Memoria_Max[256MB];\n');
    assert.equal(unquoted.statements[0].node.kind, 'Recursos');
    if (unquoted.statements[0].node.kind === 'Recursos') {
      assert.equal(unquoted.statements[0].node.recursos.memoriaMax, '256MB');
    }

    assert.throws(
      () => kScriptV2.parse('RIMA: Invalid\nRECURSOS: Memoria_Max["128"];\n'),
      /unidad de memoria inválida/
    );
    assert.throws(
      () => kScriptV2.parse('RIMA: InvalidCpu\nRECURSOS: CPU_Max["200%"];\n'),
      /porcentaje de CPU inválido/
    );
  });

  await run('RECURSOS-3: Evaluador TS y puente WASM devuelven recursos_declarados en examples/recursos.koko', async () => {
    const src = fs.readFileSync(path.resolve(rootDir, 'examples/recursos.koko'), 'utf8');
    const rima = kScriptV2.parse(src);
    const tsResult = kScriptV2.evaluate(rima);

    assert.deepEqual(tsResult.recursos_declarados, {
      memoriaMax: '128MB',
      gpuMax: '64MB',
      cpuMax: '50%',
    });
    assert.equal(tsResult.uiTree?.sections.length, 1);

    const bridgeMeta = await evaluateKokoWasmWithMeta(src);
    assert.deepEqual(bridgeMeta.evaluation.recursos_declarados, {
      memoriaMax: '128MB',
      gpuMax: '64MB',
      cpuMax: '50%',
    });
  });

  await run('RECURSOS-4: Dispositivo con 512KB rechaza archivo de 128MB con mensaje exacto', async () => {
    const src = fs.readFileSync(path.resolve(rootDir, 'examples/recursos.koko'), 'utf8');
    const rima = kScriptV2.parse(src);

    assert.throws(
      () =>
        kScriptV2.evaluate(rima, {
          runtimeCapabilities: { maxMemory: '512KB' },
        }),
      (err: unknown) =>
        err instanceof Error &&
        err.message ===
          'Recursos insuficientes: el archivo requiere 128MB, el dispositivo tiene 512KB'
    );

    assert.throws(
      () =>
        kScriptV2.evaluate(rima, {
          runtimeCapabilities: { maxMemory: 512 * 1024 },
        }),
      (err: unknown) =>
        err instanceof Error &&
        err.message ===
          'Recursos insuficientes: el archivo requiere 128MB, el dispositivo tiene 512KB'
    );

    await assert.rejects(
      () =>
        evaluateKokoWasmWithMeta(src, {
          runtimeCapabilities: { maxMemory: '512KB' },
        }),
      (err: unknown) =>
        err instanceof Error &&
        err.message ===
          'Recursos insuficientes: el archivo requiere 128MB, el dispositivo tiene 512KB'
    );

    assert.throws(
      () =>
        kScriptV2.evaluate(rima, {
          runtimeCapabilities: { maxMemory: '512MB', maxGpu: '32MB' },
        }),
      (err: unknown) =>
        err instanceof Error &&
        err.message ===
          'Recursos insuficientes: el archivo requiere 64MB, el dispositivo tiene 32MB'
    );

    assert.throws(
      () =>
        kScriptV2.evaluate(rima, {
          runtimeCapabilities: { maxMemory: '512MB', maxGpu: '128MB', maxCpuPercent: 25 },
        }),
      (err: unknown) =>
        err instanceof Error &&
        err.message ===
          'Recursos insuficientes: el archivo requiere 50%, el dispositivo tiene 25%'
    );
  });

  await run('RECURSOS-5: Dispositivo suficiente aprueba la carga y AYNI_MANIFESTO.md registra el principio', () => {
    const src = fs.readFileSync(path.resolve(rootDir, 'examples/recursos.koko'), 'utf8');
    const rima = kScriptV2.parse(src);
    const okRes = kScriptV2.evaluate(rima, {
      runtimeCapabilities: {
        maxMemory: '512MB',
        maxGpu: '256MB',
        maxCpuPercent: 100,
      },
    });
    assert.equal(okRes.recursos_declarados?.memoriaMax, '128MB');

    const manifesto = fs.readFileSync(path.resolve(rootDir, 'docs/AYNI_MANIFESTO.md'), 'utf8');
    assert.ok(manifesto.includes('Ayni no compite con CSS'));
    assert.ok(manifesto.includes('Donde pierde, pierde honestamente.'));
  });

  console.log(`\n🎉 Todas las pruebas de Fase B.5 (RECURSOS) pasaron (${passed}/${passed})`);
}

main().catch((err) => {
  console.error('❌ Error en tests de Fase B.5:', err);
  process.exit(1);
});
