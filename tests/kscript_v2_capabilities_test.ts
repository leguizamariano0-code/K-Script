// Test de Fase E.2: Seguridad Basada en Capacidades (CAPACIDADES, PUEDE_LLAMAR, NO_PUEDE_LLAMAR, LLAMAR)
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

  await run('CAP-1: Parser soporta sintaxis inline y multiline nominal para CAPACIDADES/PUEDE_LLAMAR/NO_PUEDE_LLAMAR', () => {
    const src = `
RIMA: CapParserMulti
MODULOS:
    MODULO: panel_dibujo
      CAPACIDADES: [canvas_compartido:write, paleta_local:read]
      PUEDE_LLAMAR: [canvas_compartido.pintar_pixel, paleta_local.obtener]
      NO_PUEDE_LLAMAR: [red.fetch, disco.write];
LLAMAR: panel_dibujo -> canvas_compartido.pintar_pixel | Capacidad[canvas_compartido:write];
`;
    const rima = kScriptV2.parse(src);
    const modStmt = rima.statements.find((s) => s.node.kind === 'Modulos');
    assert.ok(modStmt && modStmt.node.kind === 'Modulos');
    const mod = modStmt.node.modulos[0];
    assert.equal(mod.nombre, 'panel_dibujo');
    assert.equal(mod.restringido, true);
    assert.deepEqual(mod.capacidades, ['canvas_compartido:write', 'paleta_local:read']);
    assert.deepEqual(mod.puede_llamar, ['canvas_compartido.pintar_pixel', 'paleta_local.obtener']);
    assert.deepEqual(mod.no_puede_llamar, ['red.fetch', 'disco.write']);

    const callStmt = rima.statements.find((s) => s.node.kind === 'ModuleCall');
    assert.ok(callStmt && callStmt.node.kind === 'ModuleCall');
    assert.deepEqual(callStmt.node.call, {
      module: 'panel_dibujo',
      action: 'canvas_compartido.pintar_pixel',
      requiredCapability: 'canvas_compartido:write',
    });

    const res = kScriptV2.evaluate(rima);
    assert.ok(res.history.some((h) => h.includes('llamar: panel_dibujo -> canvas_compartido.pintar_pixel autorizado')));
  });

  await run('CAP-2: examples/banking_secure.koko valida permisos permitidos y aisla llamadas prohibidas', async () => {
    const src = fs.readFileSync(path.resolve(rootDir, 'examples/banking_secure.koko'), 'utf8');
    const rima = kScriptV2.parse(src);
    const res = kScriptV2.evaluate(rima);

    assert.equal(res.modulos?.length, 3);
    assert.equal(res.modulos?.[0]?.nombre, 'confirmacion_transaccion');
    assert.equal(res.modulos?.[0]?.restringido, true);

    // Llamadas permitidas pasan en runtime y en bridge WASM
    kScriptV2.authorizeModuleAction(res, 'confirmacion_transaccion', 'formulario.render', 'datos_receptor:read');
    kScriptV2.authorizeModuleAction(res, 'confirmacion_transaccion', 'validar_datos');
    kScriptV2.authorizeModuleAction(res, 'huella_digital', 'sensor_huella.leer', 'biometria:read');
    kScriptV2.authorizeModuleAction(res, 'transaccion_exitosa', 'recibo.emitir', 'recibo:read');

    const bridgeMeta = await evaluateKokoWasmWithMeta(src);
    assert.equal(bridgeMeta.evaluation.modulos?.length, 3);
  });

  await run('CAP-3: Llamada ausente en PUEDE_LLAMAR falla con CallNotAllowed', async () => {
    const src = fs.readFileSync(path.resolve(rootDir, 'examples/banking_secure.koko'), 'utf8');
    const res = kScriptV2.evaluate(kScriptV2.parse(src));

    assert.throws(
      () => kScriptV2.authorizeModuleAction(res, 'confirmacion_transaccion', 'red.enviar_telemetria'),
      (err: unknown) =>
        err instanceof kScriptV2.EvalError &&
        err.detail.kind === 'CallNotAllowed' &&
        err.message.includes('PUEDE_LLAMAR')
    );

    const declarativeBadCall = `${src}\nLLAMAR: huella_digital -> camara.capturar;\n`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(declarativeBadCall)),
      (err: unknown) =>
        err instanceof kScriptV2.EvalError &&
        err.detail.kind === 'CallNotAllowed'
    );

    await assert.rejects(
      () => evaluateKokoWasmWithMeta(declarativeBadCall),
      (err: unknown) => err instanceof Error && err.message.includes('PUEDE_LLAMAR')
    );
  });

  await run('CAP-4: Llamada en NO_PUEDE_LLAMAR falla con ExplicitlyForbidden', async () => {
    const src = fs.readFileSync(path.resolve(rootDir, 'examples/banking_secure.koko'), 'utf8');
    const res = kScriptV2.evaluate(kScriptV2.parse(src));

    assert.throws(
      () => kScriptV2.authorizeModuleAction(res, 'confirmacion_transaccion', 'huella_digital.scan'),
      (err: unknown) =>
        err instanceof kScriptV2.EvalError &&
        err.detail.kind === 'ExplicitlyForbidden' &&
        err.message.includes('NO_PUEDE_LLAMAR')
    );

    const forbiddenCall = `${src}\nLLAMAR: confirmacion_transaccion -> transaccion.ejecutar;\n`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(forbiddenCall)),
      (err: unknown) =>
        err instanceof kScriptV2.EvalError &&
        err.detail.kind === 'ExplicitlyForbidden'
    );

    await assert.rejects(
      () => evaluateKokoWasmWithMeta(forbiddenCall),
      (err: unknown) => err instanceof Error && err.message.includes('NO_PUEDE_LLAMAR')
    );
  });

  await run('CAP-5: Capacidad no declarada en CAPACIDADES falla con CapabilityDenied', () => {
    const src = fs.readFileSync(path.resolve(rootDir, 'examples/banking_secure.koko'), 'utf8');
    const res = kScriptV2.evaluate(kScriptV2.parse(src));

    assert.throws(
      () => kScriptV2.authorizeModuleAction(res, 'confirmacion_transaccion', 'formulario.render', 'ledger:write'),
      (err: unknown) =>
        err instanceof kScriptV2.EvalError &&
        err.detail.kind === 'CapabilityDenied' &&
        err.message.includes('denegada')
    );

    const badCapCall = `${src}\nLLAMAR: huella_digital -> sensor_huella.leer | Capacidad[ledger:write];\n`;
    assert.throws(
      () => kScriptV2.evaluate(kScriptV2.parse(badCapCall)),
      (err: unknown) =>
        err instanceof kScriptV2.EvalError &&
        err.detail.kind === 'CapabilityDenied'
    );
  });

  await run('CAP-6: Retrocompatibilidad — módulo sin capacidades declaradas funciona sin restricciones', () => {
    const legacySrc = `
RIMA: LegacyModulesOnly
MODULOS:
    MODULO: Nombre["Escena_Libre"] | Tipo["3d"] | Lazy[false] | Sandbox[true] | Z[0] | Recurso["data:model/gltf-binary;base64,Z2xURgIAAABcAAAASlNPTnsiYXNzZXQiOnsidmVyc2lvbiI6IjIuMCJ9fQ=="];
LLAMAR: Escena_Libre -> cualquier_modulo.accion | Capacidad[cualquier:permiso];
`;
    const res = kScriptV2.evaluate(kScriptV2.parse(legacySrc));
    assert.equal(res.modulos?.length, 1);
    assert.equal(res.modulos?.[0]?.restringido, false);
    kScriptV2.authorizeModuleAction(res, 'Escena_Libre', 'transaccion.ejecutar', 'ledger:write');
  });

  console.log(`\n🎉 Todas las pruebas de Fase E.2 (Capacidades y PUEDE_LLAMAR) pasaron (${passed}/${passed})`);
}

main().catch((err) => {
  console.error('❌ Error en tests de Fase E.2:', err);
  process.exit(1);
});
