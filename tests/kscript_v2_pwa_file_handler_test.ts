// Tests de PWA File Handling API, Web App Manifest y apertura nativa de contenedores .koko
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { initWasmEngine, evaluateKokoWasm } from '../src/kscript/wasmBridge';
import {
  attachLaunchQueueConsumer,
  hasFileLaunchIntent,
  resolveKokoPublicPath,
  resolveKokoUrlParam,
  type LaunchedKokoFile,
} from '../src/lib/kokoFileLauncher';

let passed = 0;

async function run(label: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

async function main() {
  const wasmPath = path.resolve(process.cwd(), 'src/kscript/wasm/korivm_bg.wasm');
  const wasmBytes = fs.readFileSync(wasmPath);
  const wasmOk = await initWasmEngine(wasmBytes);
  assert.equal(wasmOk, true, 'korivm_bg.wasm debe inicializar correctamente');

  await run('PWA-1: public/manifest.json cumple requisitos PWA y file_handlers para .koko', () => {
    const manifestPath = path.resolve(process.cwd(), 'public/manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as {
      id?: string;
      name?: string;
      short_name?: string;
      start_url?: string;
      scope?: string;
      display?: string;
      theme_color?: string;
      background_color?: string;
      icons?: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
      file_handlers?: Array<{ action: string; accept: Record<string, string[]> }>;
    };

    assert.equal(manifest.id, '/');
    assert.ok(manifest.name && manifest.name.length > 0);
    assert.ok(manifest.short_name && manifest.short_name.length <= 12, 'short_name <= 12 caracteres');
    assert.equal(manifest.start_url, '/');
    assert.equal(manifest.scope, '/');
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.theme_color, '#af9aca');
    assert.equal(manifest.background_color, '#e3e0d2');

    const icons = manifest.icons ?? [];
    assert.ok(icons.some((i) => i.sizes === '192x192' && i.type === 'image/png'));
    assert.ok(
      icons.some((i) => i.sizes === '512x512' && i.type === 'image/png' && i.purpose === 'any')
    );
    assert.ok(
      icons.some((i) => i.sizes === '512x512' && i.type === 'image/png' && i.purpose === 'maskable')
    );

    for (const icon of icons) {
      const diskPath = path.resolve(process.cwd(), 'public', icon.src.replace(/^\/+/, ''));
      assert.ok(fs.existsSync(diskPath), `El ícono ${icon.src} debe existir en public/`);
      assert.ok(fs.statSync(diskPath).size > 0, `El ícono ${icon.src} no puede estar vacío`);
    }

    const appleTouchPath = path.resolve(process.cwd(), 'public/apple-touch-icon.png');
    assert.ok(fs.existsSync(appleTouchPath), 'apple-touch-icon.png debe existir en public/');

    const handlers = manifest.file_handlers ?? [];
    assert.equal(handlers.length, 1);
    assert.equal(handlers[0].action, '/?file=');
    assert.deepEqual(handlers[0].accept['application/koko'], ['.koko']);
  });

  await run('PWA-2: Sanitización y resolución segura del parámetro ?file=', () => {
    assert.equal(hasFileLaunchIntent('?file=hello_image.koko'), true);
    assert.equal(hasFileLaunchIntent('?file='), true);
    assert.equal(hasFileLaunchIntent('?demo=hello'), false);

    assert.equal(resolveKokoUrlParam('?file=hello_image.koko'), '/examples/hello_image.koko');
    assert.equal(resolveKokoUrlParam('?file=examples/hello_3d.koko'), '/examples/hello_3d.koko');
    assert.equal(resolveKokoUrlParam('?file=/examples/hello_audio.koko'), '/examples/hello_audio.koko');

    assert.equal(resolveKokoUrlParam('?file='), null);
    assert.equal(resolveKokoUrlParam('?file=../../etc/passwd'), null);
    assert.equal(resolveKokoUrlParam('?file=https://evil.com/x.koko'), null);
    assert.equal(resolveKokoUrlParam('?file=//evil.com/x.koko'), null);
    assert.equal(resolveKokoUrlParam('?file=notes.txt'), null);
    assert.equal(resolveKokoPublicPath('subdir/evil.koko'), null);
  });

  await run('PWA-3: Simulación de window.launchQueue (doble clic OS en archivo .koko)', async () => {
    const samplePath = path.resolve(process.cwd(), 'public/examples/hello_image.koko');
    const sampleContent = fs.readFileSync(samplePath, 'utf-8');

    let registeredConsumer: ((params: LaunchParams) => void | Promise<void>) | null = null;
    const mockWindow = {
      launchQueue: {
        setConsumer(cb: (params: LaunchParams) => void | Promise<void>) {
          registeredConsumer = cb;
        },
      },
    };

    const received: LaunchedKokoFile[] = [];
    const attached = attachLaunchQueueConsumer(mockWindow, (file) => {
      received.push(file);
    });

    assert.equal(attached, true);
    assert.ok(registeredConsumer, 'setConsumer debe quedar registrado en launchQueue');

    const fakeHandle = {
      kind: 'file',
      name: 'hello_image.koko',
      getFile: async () => ({
        name: 'hello_image.koko',
        text: async () => sampleContent,
      }),
    } as unknown as FileSystemFileHandle;

    await registeredConsumer!({
      targetURL: '/?file=',
      files: [fakeHandle],
    });

    assert.equal(received.length, 1);
    assert.equal(received[0].filename, 'hello_image.koko');
    assert.equal(received[0].source, 'launchQueue');
    assert.equal(received[0].content, sampleContent);
  });

  await run('PWA-4: Evaluación completa de ejemplos públicos .koko (Image, Audio, 3D, Composición, Módulos)', async () => {
    const imgSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'public/examples/hello_image.koko'),
      'utf-8'
    );
    const imgRes = await evaluateKokoWasm(imgSrc);
    assert.ok(
      imgRes.manifiesto === undefined || imgRes.manifiesto.tipo === 'image',
      'hello_image.koko debe ser retrocompatible o tener tipo image'
    );
    assert.ok(imgRes.residuo_renderizable?.startsWith('data:image/'));

    const audioSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'public/examples/hello_audio.koko'),
      'utf-8'
    );
    const audioRes = await evaluateKokoWasm(audioSrc);
    assert.equal(audioRes.manifiesto?.tipo, 'audio');
    assert.ok(audioRes.residuo_audio?.startsWith('data:audio/'));

    const modelSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'public/examples/hello_3d.koko'),
      'utf-8'
    );
    const modelRes = await evaluateKokoWasm(modelSrc);
    assert.equal(modelRes.manifiesto?.tipo, '3d');
    assert.ok(modelRes.residuo_3d?.startsWith('data:model/'));

    const compSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'public/examples/hello_composicion.koko'),
      'utf-8'
    );
    const compRes = await evaluateKokoWasm(compSrc);
    assert.ok((compRes.composicion ?? compRes.capas)?.length);

    const modSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'public/examples/hello_modules.koko'),
      'utf-8'
    );
    const modRes = await evaluateKokoWasm(modSrc);
    assert.ok(modRes.modulos && modRes.modulos.length >= 3);
  });

  console.log(`\n🎉 Todas las pruebas PWA File Handler pasaron (${passed}/${passed})`);
}

main().catch((err) => {
  console.error('❌ Error en tests PWA File Handler:', err);
  process.exit(1);
});
