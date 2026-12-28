// Tests de Accesibilidad Ayni (v3.1)
// Verifica:
// 1. AyniReproductor (y catálogo) con prop `descripcion` -> aria-label, role semántico y caption en modo accesible.
// 2. AyniContentRenderer con imagen y `caption` -> alt={caption} y caption visible (siempre en modo accesible / hover-focus si no).
// 3. AyniHistorialPanel con seeds que tienen `Resumen` -> texto visible y aria-label.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { kScriptV2 } from '../src/kscript/index';
import { createEmptyUiSection } from '../src/kscript/uiAst';
import { AyniReproductor } from '../src/components/ayni/AyniReproductor';
import { AyniGaleria } from '../src/components/ayni/AyniGaleria';
import { AyniEditor } from '../src/components/ayni/AyniEditor';
import { AyniChat } from '../src/components/ayni/AyniChat';
import { AyniLienzo } from '../src/components/ayni/AyniLienzo';
import { AyniRenderer } from '../src/components/ayni/AyniRenderer';
import { AyniContentRenderer } from '../src/components/ayni/AyniContentRenderer';
import { AyniHistorialPanel } from '../src/components/ayni/AyniHistorialPanel';

let passed = 0;

function run(label: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

run('AYNI-A11Y-1: AyniReproductor (y catálogo) renderiza aria-label, role y descripción en modo accesible', () => {
  const section = createEmptyUiSection('Reproductor');
  section.componente = 'Reproductor';
  const descripcion = 'Reproductor de música con play/pause, carátula y barra de progreso';

  const htmlDefault = renderToStaticMarkup(
    React.createElement(AyniReproductor, { section, descripcion, accessibleMode: false })
  );
  assert.ok(htmlDefault.includes('role="region"'), 'AyniReproductor debe tener role="region"');
  assert.ok(
    htmlDefault.includes(`aria-label="${descripcion}"`),
    'AyniReproductor debe aplicar aria-label con descripcion'
  );
  assert.ok(
    !htmlDefault.includes('data-testid="ayni-component-descripcion"'),
    'Sin modo accesible no debe mostrar el caption textual visible debajo'
  );

  const htmlAccessible = renderToStaticMarkup(
    React.createElement(AyniReproductor, { section, descripcion, accessibleMode: true })
  );
  assert.ok(
    htmlAccessible.includes('data-testid="ayni-component-descripcion"'),
    'En modo accesible debe mostrar el caption visible'
  );
  assert.ok(htmlAccessible.includes(descripcion), 'El caption debe contener la descripcion');
  assert.ok(htmlAccessible.includes('contrast-125'), 'En modo accesible debe aumentar el contraste');

  // Verificar roles semánticos en los demás componentes del catálogo
  const otherChecks: Array<{ comp: React.FC<any>; role: string; desc: string }> = [
    { comp: AyniGaleria, role: 'region', desc: 'Galería de imágenes' },
    { comp: AyniEditor, role: 'application', desc: 'Editor de capas' },
    { comp: AyniChat, role: 'region', desc: 'Chat semántico' },
    { comp: AyniLienzo, role: 'application', desc: 'Lienzo interactivo' },
  ];
  for (const check of otherChecks) {
    const html = renderToStaticMarkup(
      React.createElement(check.comp, { section, descripcion: check.desc, accessibleMode: true })
    );
    assert.ok(html.includes(`role="${check.role}"`), `Debe incluir role="${check.role}"`);
    assert.ok(html.includes(`aria-label="${check.desc}"`), `Debe incluir aria-label="${check.desc}"`);
    assert.ok(html.includes('data-testid="ayni-component-descripcion"'));
  }

  // Integración real con examples/ayni_reproductor.koko vía AyniRenderer
  const src = fs.readFileSync(path.resolve(process.cwd(), 'examples/ayni_reproductor.koko'), 'utf8');
  const res = kScriptV2.evaluate(kScriptV2.parse(src));
  const rendererHtml = renderToStaticMarkup(
    React.createElement(AyniRenderer, {
      tree: res.uiTree,
      modulos: res.modulos,
      indice: res.indice,
      accessibleMode: true,
    })
  );
  assert.ok(
    rendererHtml.includes(
      'aria-label="Reproductor de música con play/pause, carátula, barra de progreso, lista de canciones"'
    ),
    'AyniRenderer debe propagar modulos[i].descripcion hacia AyniReproductor'
  );
});

run('AYNI-A11Y-2: AyniContentRenderer usa alt={caption} y muestra caption según modo accesible', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'examples/hello_image.koko'), 'utf8');
  const res = kScriptV2.evaluate(kScriptV2.parse(src));
  assert.ok(res.residuo_renderizable, 'hello_image.koko debe producir residuo_renderizable');
  assert.ok(res.residuo_caption, 'hello_image.koko debe producir residuo_caption');

  const htmlDefault = renderToStaticMarkup(
    React.createElement(AyniContentRenderer, {
      src: res.residuo_renderizable,
      caption: res.residuo_caption,
      accessibleMode: false,
    })
  );
  assert.ok(htmlDefault.includes(`alt="${res.residuo_caption}"`), 'Debe aplicar alt={caption}');
  assert.ok(htmlDefault.includes(res.residuo_caption), 'Debe renderizar el texto del caption');
  assert.ok(
    htmlDefault.includes('opacity-0 group-hover:opacity-100'),
    'Sin modo accesible el caption debe revelarse en hover/focus'
  );

  const htmlAccessible = renderToStaticMarkup(
    React.createElement(AyniContentRenderer, {
      src: res.residuo_renderizable,
      caption: res.residuo_caption,
      accessibleMode: true,
    })
  );
  assert.ok(htmlAccessible.includes(`alt="${res.residuo_caption}"`));
  assert.ok(
    htmlAccessible.includes('opacity-100'),
    'En modo accesible el caption debe mostrarse siempre'
  );
  assert.ok(!htmlAccessible.includes('opacity-0'), 'En modo accesible no debe ocultarse el caption');
});

run('AYNI-A11Y-3: AyniHistorialPanel muestra Resumen y aria-label para cada seed', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'examples/seeds_test.koko'), 'utf8');
  const res = kScriptV2.evaluate(kScriptV2.parse(src));
  assert.ok(res.historial?.seedEntries?.length, 'seeds_test.koko debe producir seedEntries');

  const html = renderToStaticMarkup(
    React.createElement(AyniHistorialPanel, {
      historial: res.historial,
      accessibleMode: true,
    })
  );
  assert.ok(html.includes('role="region"'));
  assert.ok(html.includes('aria-label="Historial de seeds"'));
  assert.ok(html.includes('data-testid="seed-resumen"'), 'Debe renderizar el bloque de resumen');
  assert.ok(
    html.includes('Corrige layout del HUD'),
    'Debe mostrar el Resumen del seed debajo del hash'
  );
  assert.ok(
    html.includes('aria-label="Seed seed_01_fix_hud: Corrige layout del HUD"'),
    'Debe incluir aria-label con el resumen para lectores de pantalla'
  );
  assert.ok(
    html.includes('aria-label="Seed seed_02_malla_lod: Sube el cubo a LOD2"'),
    'Debe incluir aria-label del segundo seed con su resumen propio'
  );
});

console.log(`\n🎉 Todas las pruebas de Accesibilidad Ayni (v3.1) pasaron (${passed}/${passed})`);
