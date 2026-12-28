// Tests de AyniFractalNav (v3.2.b + v3.2.c — Renderer SVG + interactividad completa)
// Verifica:
// - AYNI-NAV-1: root + 2 hijos -> 3 <circle> y 2 <line>.
// - AYNI-NAV-2: nodo sin Posicion -> layout radial automático válido (sin NaN) + umbral zoom < 0.5.
// - AYNI-NAV-3: modo accesible -> aria-label con descripción, aria-label del <svg> y descripción visible.
// - AYNI-NAV-4: navTree = null no crashea; navTree vacío muestra "Árbol vacío".
// - AYNI-NAV-5: examples/fractal_history.koko -> los 4 nodos esperados + iconos visibles + 3 conexiones.
// - AYNI-NAV-6: zoom con wheel cambia el scale del <g transform>.
// - AYNI-NAV-7: click en un nodo dispara onNodeClick con nodeId correcto y marca aria-current/acento.
// - AYNI-NAV-8: navegación por teclado (Tab, Shift+Tab, Enter, Escape) en orden BFS.
// - AYNI-NAV-9: arrow keys navegan jerarquía (hijo, padre, hermano).
// - AYNI-NAV-10: reglas de visibilidad de zoom (< 0.5, 0.5..1.5, 1.5..3.0, >= 3.0).
// - AYNI-NAV-11: nodo con Texto muestra AyniNodeContentPanel con el texto.
// - AYNI-NAV-12: nodo con Residuo resuelve y muestra la vista de residuo (imagen/audio/3D).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { kScriptV2 } from '../src/kscript/index';
import type { KokoNavTree, NavNode } from '../src/kscript/navAst';
import {
  AyniFractalNav,
  buildNavHierarchyMaps,
  computeFractalNavLayout,
  computeZoomFromWheel,
  resolveNavKeyAction,
  resolveNodeDoubleClick,
} from '../src/components/ayni/AyniFractalNav';
import {
  AyniNodeContentPanel,
  resolveResiduoForNavNode,
} from '../src/components/ayni/AyniNodeContentPanel';
import {
  AyniNodeEditor,
  buildEditedNavNode,
  canEditNavNode,
  createDraftFromNavNode,
  updateNavNodeInTree,
} from '../src/components/ayni/AyniNodeEditor';
import {
  exportEditedNavFilename,
  serializeNavTreeIntoKokoSource,
} from '../src/kscript/navSerializer';

let passed = 0;

function run(label: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

function countOccurrences(haystack: string, pattern: RegExp): number {
  return (haystack.match(pattern) ?? []).length;
}

function extractTreeLayer(html: string): string {
  const start = html.indexOf('data-testid="ayni-fractal-nav-zoom-layer"');
  if (start < 0) return html;
  const end = html.indexOf('</svg>', start);
  return end > start ? html.slice(start, end) : html.slice(start);
}

const sampleHierarchy: KokoNavTree = {
  root_node: 'Root',
  nodes: [
    {
      id: 'Root',
      posicion: { x: 0, y: 0, zoom: 0 },
      icono: '🌳',
      descripcion: 'Nodo raíz',
      contenido: { kind: 'Texto', value: 'Contenido de la raíz' },
      hijos: ['Child_1', 'Child_2'],
      editable: true,
    },
    {
      id: 'Child_1',
      padre: 'Root',
      posicion: { x: 0, y: 0, zoom: 1 },
      icono: '🍃',
      descripcion: 'Primer hijo',
      contenido: { kind: 'Texto', value: 'Texto del primer hijo' },
      hijos: ['Grand_1'],
      editable: true,
    },
    {
      id: 'Child_2',
      padre: 'Root',
      posicion: { x: 0, y: 0, zoom: 1 },
      icono: '🌱',
      descripcion: 'Segundo hijo',
      hijos: [],
      editable: true,
    },
    {
      id: 'Grand_1',
      padre: 'Child_1',
      posicion: { x: 0, y: 0, zoom: 2 },
      icono: '💧',
      descripcion: 'Nieto',
      hijos: ['Great_1'],
      editable: true,
    },
    {
      id: 'Great_1',
      padre: 'Grand_1',
      posicion: { x: 0, y: 0, zoom: 3 },
      icono: '✨',
      descripcion: 'Bisnieto',
      hijos: [],
      editable: true,
    },
  ],
};

run('AYNI-NAV-1: root + 2 hijos renderiza exactamente 3 <circle> y 2 <line>', () => {
  const navTree: KokoNavTree = {
    root_node: 'Raiz',
    nodes: [
      {
        id: 'Raiz',
        posicion: { x: 0, y: 0, zoom: 0 },
        icono: '🌳',
        descripcion: 'Nodo raíz del árbol',
        hijos: ['Hijo_A', 'Hijo_B'],
        editable: true,
      },
      {
        id: 'Hijo_A',
        padre: 'Raiz',
        posicion: { x: 0, y: 0, zoom: 1 },
        icono: '🍃',
        descripcion: 'Primer hijo',
        hijos: [],
        editable: true,
      },
      {
        id: 'Hijo_B',
        padre: 'Raiz',
        posicion: { x: 0, y: 0, zoom: 1 },
        icono: '🌱',
        descripcion: 'Segundo hijo',
        hijos: [],
        editable: true,
      },
    ],
  };

  const html = renderToStaticMarkup(
    React.createElement(AyniFractalNav, {
      navTree,
      theme: {
        background: '#E3E0D2',
        primary: '#af9aca',
        accent: '#e94e5a',
        tokens: [['text', '#1D1D1B']],
      },
    })
  );

  const treeLayer = extractTreeLayer(html);
  assert.equal(countOccurrences(treeLayer, /<circle\b/g), 3, 'Debe renderizar 3 <circle>');
  assert.equal(countOccurrences(treeLayer, /<line\b/g), 2, 'Debe renderizar 2 <line>');
  assert.ok(html.includes('viewBox="'), 'Debe calcular un viewBox dinámico');
  assert.ok(html.includes('#af9aca'), 'Debe aplicar primary del theme');
  assert.ok(html.includes('#E3E0D2'), 'Debe aplicar background del theme');
  assert.ok(!html.includes('NaN'), 'No debe contener NaN en el SVG');
});

run('AYNI-NAV-2: nodos sin Posicion usan layout radial automático sin NaN y respetan umbral zoom < 0.5', () => {
  const navTree: KokoNavTree = {
    root_node: 'Centro',
    nodes: [
      {
        id: 'Centro',
        posicion: { x: 0, y: 0, zoom: 0 },
        hijos: ['Rama_1', 'Rama_2'],
        editable: true,
      },
      {
        id: 'Rama_1',
        padre: 'Centro',
        posicion: { x: 0, y: 0, zoom: 1 },
        hijos: ['Hoja_1'],
        editable: true,
      },
      {
        id: 'Rama_2',
        padre: 'Centro',
        posicion: { x: 0, y: 0, zoom: 1 },
        hijos: [],
        editable: true,
      },
      {
        id: 'Hoja_1',
        padre: 'Rama_1',
        posicion: { x: 0, y: 0, zoom: 2 },
        hijos: [],
        editable: true,
      },
    ],
  };

  const layout = computeFractalNavLayout(navTree);
  assert.equal(layout.nodes.length, 4);
  for (const n of layout.nodes) {
    assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y), `Posición de ${n.node.id} debe ser finita`);
  }

  const root = layout.nodes.find((n) => n.node.id === 'Centro')!;
  const rama1 = layout.nodes.find((n) => n.node.id === 'Rama_1')!;
  const hoja1 = layout.nodes.find((n) => n.node.id === 'Hoja_1')!;
  assert.equal(root.x, 0);
  assert.equal(root.y, 0);
  assert.ok(Math.abs(Math.hypot(rama1.x - root.x, rama1.y - root.y) - 150) < 0.01, 'Radio R1 debe ser 150');
  assert.ok(Math.abs(Math.hypot(hoja1.x - rama1.x, hoja1.y - rama1.y) - 100) < 0.01, 'Radio R2 debe ser 100');

  const zoomedOutHtml = renderToStaticMarkup(
    React.createElement(AyniFractalNav, { navTree, currentZoom: 0.3 })
  );
  const zoomedOutLayer = extractTreeLayer(zoomedOutHtml);
  assert.equal(countOccurrences(zoomedOutLayer, /<circle\b/g), 1, 'Con zoom < 0.5 solo se ve la raíz');
  assert.equal(countOccurrences(zoomedOutLayer, /<line\b/g), 0, 'Con zoom < 0.5 no hay líneas a hijos');
});

run('AYNI-NAV-3: modo accesible aplica aria-label con descripción, role/tabindex y texto visible', () => {
  const navTree: KokoNavTree = {
    root_node: 'Origen',
    nodes: [
      {
        id: 'Origen',
        posicion: { x: 0, y: 0, zoom: 0 },
        icono: '🏛️',
        descripcion: 'Punto de partida del mapa',
        hijos: ['Destino'],
        editable: true,
      },
      {
        id: 'Destino',
        padre: 'Origen',
        posicion: { x: 0, y: 0, zoom: 1 },
        icono: '🧭',
        descripcion: 'Siguiente etapa explorada',
        hijos: [],
        editable: true,
      },
    ],
  };

  const html = renderToStaticMarkup(
    React.createElement(AyniFractalNav, {
      navTree,
      accessibilityMode: true,
      onNodeClick: () => {},
    })
  );

  assert.ok(html.includes('aria-label="Árbol de navegación: Origen"'));
  assert.ok(html.includes('aria-label="Origen: Punto de partida del mapa"'));
  assert.ok(html.includes('aria-label="Destino: Siguiente etapa explorada"'));
  assert.ok(html.includes('role="button"'));
  assert.ok(html.includes('tabindex="0"'));
  assert.ok(html.includes('data-testid="nav-node-descripcion"'));
  assert.ok(html.indexOf('data-node-id="Origen"') < html.indexOf('data-node-id="Destino"'));
});

run('AYNI-NAV-4: navTree = null no crashea y árbol vacío muestra "Árbol vacío"', () => {
  assert.equal(renderToStaticMarkup(React.createElement(AyniFractalNav, { navTree: null })), '');
  const emptyHtml = renderToStaticMarkup(
    React.createElement(AyniFractalNav, { navTree: { nodes: [] } })
  );
  assert.ok(emptyHtml.includes('Árbol vacío'));
});

run('AYNI-NAV-5: examples/fractal_history.koko renderiza los 4 nodos esperados con iconos y sin NaN', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'examples/fractal_history.koko'), 'utf8');
  const res = kScriptV2.evaluate(kScriptV2.parse(src));
  assert.ok(res.nav_tree, 'fractal_history.koko debe producir nav_tree');

  const html = renderToStaticMarkup(
    React.createElement(AyniFractalNav, {
      navTree: res.nav_tree,
      currentZoom: 3.0,
      accessibilityMode: true,
    })
  );

  const treeLayer = extractTreeLayer(html);
  assert.equal(countOccurrences(treeLayer, /<circle\b/g), 4);
  assert.equal(countOccurrences(treeLayer, /<line\b/g), 3);
  assert.ok(html.includes('data-node-id="Historia_Buenos_Aires"'));
  assert.ok(html.includes('data-node-id="Invasiones_Inglesas"'));
  assert.ok(html.includes('data-node-id="Primera_Invasion"'));
  assert.ok(html.includes('data-node-id="Segunda_Invasion"'));
  assert.ok(html.includes('🏛️') && html.includes('⚔️') && html.includes('🏴') && html.includes('🛡️'));
  assert.ok(!html.includes('NaN'));
});

run('AYNI-NAV-6: zoom con wheel cambia el scale del <g transform>', () => {
  const zoomedIn = computeZoomFromWheel(1.0, -120);
  const zoomedOut = computeZoomFromWheel(1.0, 120);
  assert.ok(zoomedIn > 1.0 && zoomedIn <= 5.0, 'wheel arriba debe acercar');
  assert.ok(zoomedOut < 1.0 && zoomedOut >= 0.3, 'wheel abajo debe alejar');

  const htmlIn = renderToStaticMarkup(
    React.createElement(AyniFractalNav, { navTree: sampleHierarchy, currentZoom: zoomedIn })
  );
  const htmlOut = renderToStaticMarkup(
    React.createElement(AyniFractalNav, { navTree: sampleHierarchy, currentZoom: zoomedOut })
  );
  assert.ok(htmlIn.includes(`transform="scale(${zoomedIn})"`), 'Debe aplicar scale(z) tras zoom in');
  assert.ok(htmlOut.includes(`transform="scale(${zoomedOut})"`), 'Debe aplicar scale(z) tras zoom out');
  // Clamp de límites 0.3..5.0
  assert.equal(computeZoomFromWheel(5.0, -100), 5.0);
  assert.equal(computeZoomFromWheel(0.3, 100), 0.3);
});

run('AYNI-NAV-7: click/selección de nodo marca aria-current, borde acento y dispara onNodeClick', () => {
  const html = renderToStaticMarkup(
    React.createElement(AyniFractalNav, {
      navTree: sampleHierarchy,
      currentZoom: 2.0,
      initialSelectedNodeId: 'Child_1',
      theme: { accent: '#e94e5a', primary: '#af9aca', background: '#E3E0D2', tokens: [] },
      onNodeClick: () => {},
    })
  );
  assert.ok(html.includes('data-selected="true"'));
  assert.ok(html.includes('aria-current="true"'));
  assert.ok(html.includes('aria-expanded="true"'), 'Nodo padre con hijos visibles debe tener aria-expanded="true"');
  assert.ok(html.includes('stroke-width="4"'), 'Nodo seleccionado debe tener borde más grueso');
  assert.ok(html.includes('stroke="#e94e5a"'), 'Nodo seleccionado debe usar theme.accent');

  // Verificar dispatch de Enter sobre el nodo enfocado
  const maps = buildNavHierarchyMaps(sampleHierarchy);
  const clicked: string[] = [];
  const action = resolveNavKeyAction({
    key: 'Enter',
    maps,
    visibleIds: ['Root', 'Child_1', 'Child_2'],
    focusedNodeId: 'Child_1',
    selectedNodeId: null,
  });
  if (action.activateNodeId) clicked.push(action.activateNodeId);
  assert.deepEqual(clicked, ['Child_1']);
});

run('AYNI-NAV-8: navegación por teclado (Tab, Shift+Tab, Enter, Escape) en orden BFS', () => {
  const maps = buildNavHierarchyMaps(sampleHierarchy);
  const visibleIds = ['Root', 'Child_1', 'Child_2'];

  const t1 = resolveNavKeyAction({ key: 'Tab', maps, visibleIds, focusedNodeId: 'Root', selectedNodeId: null });
  assert.equal(t1.focusedNodeId, 'Child_1');

  const t2 = resolveNavKeyAction({ key: 'Tab', maps, visibleIds, focusedNodeId: 'Child_1', selectedNodeId: null });
  assert.equal(t2.focusedNodeId, 'Child_2');

  const prev = resolveNavKeyAction({ key: 'Tab', shiftKey: true, maps, visibleIds, focusedNodeId: 'Child_2', selectedNodeId: null });
  assert.equal(prev.focusedNodeId, 'Child_1');

  const enter = resolveNavKeyAction({ key: 'Enter', maps, visibleIds, focusedNodeId: 'Child_2', selectedNodeId: null });
  assert.equal(enter.activateNodeId, 'Child_2');
  assert.equal(enter.selectedNodeId, 'Child_2');

  const esc = resolveNavKeyAction({ key: 'Escape', maps, visibleIds, focusedNodeId: 'Child_2', selectedNodeId: 'Child_2' });
  assert.equal(esc.selectedNodeId, null);
});

run('AYNI-NAV-9: arrow keys navegan jerarquía (hijo, padre, hermano)', () => {
  const maps = buildNavHierarchyMaps(sampleHierarchy);
  const visibleIds = ['Root', 'Child_1', 'Child_2', 'Grand_1'];

  const right = resolveNavKeyAction({ key: 'ArrowRight', maps, visibleIds, focusedNodeId: 'Root', selectedNodeId: 'Root' });
  assert.equal(right.focusedNodeId, 'Child_1', 'ArrowRight debe ir al primer hijo');

  const down = resolveNavKeyAction({ key: 'ArrowDown', maps, visibleIds, focusedNodeId: 'Child_1', selectedNodeId: 'Child_1' });
  assert.equal(down.focusedNodeId, 'Child_2', 'ArrowDown debe ir al siguiente hermano');

  const up = resolveNavKeyAction({ key: 'ArrowUp', maps, visibleIds, focusedNodeId: 'Child_2', selectedNodeId: 'Child_2' });
  assert.equal(up.focusedNodeId, 'Child_1', 'ArrowUp debe ir al hermano anterior');

  const left = resolveNavKeyAction({ key: 'ArrowLeft', maps, visibleIds, focusedNodeId: 'Child_1', selectedNodeId: 'Child_1' });
  assert.equal(left.focusedNodeId, 'Root', 'ArrowLeft debe volver al padre');
});

run('AYNI-NAV-10: zoom < 0.5 oculta hijos y umbrales 0.5/1.5/3.0 filtran niveles exactos', () => {
  assert.equal(countOccurrences(extractTreeLayer(renderToStaticMarkup(React.createElement(AyniFractalNav, { navTree: sampleHierarchy, currentZoom: 0.4 }))), /<circle\b/g), 1);
  assert.equal(countOccurrences(extractTreeLayer(renderToStaticMarkup(React.createElement(AyniFractalNav, { navTree: sampleHierarchy, currentZoom: 1.0 }))), /<circle\b/g), 3);
  assert.equal(countOccurrences(extractTreeLayer(renderToStaticMarkup(React.createElement(AyniFractalNav, { navTree: sampleHierarchy, currentZoom: 2.0 }))), /<circle\b/g), 4);
  assert.equal(countOccurrences(extractTreeLayer(renderToStaticMarkup(React.createElement(AyniFractalNav, { navTree: sampleHierarchy, currentZoom: 3.0 }))), /<circle\b/g), 5);
});

run('AYNI-NAV-11: nodo con Texto muestra AyniNodeContentPanel con el texto', () => {
  const node: NavNode = {
    id: 'Invasiones_Inglesas',
    posicion: { x: 0, y: 0, zoom: 1 },
    icono: '⚔️',
    descripcion: 'Invasiones inglesas en Buenos Aires (1806-1807)',
    contenido: { kind: 'Texto', value: 'Dos intentos británicos de ocupar el Río de la Plata.' },
    hijos: [],
    editable: true,
  };
  const html = renderToStaticMarkup(React.createElement(AyniNodeContentPanel, { node }));
  assert.ok(html.includes('data-testid="node-content-texto"'));
  assert.ok(html.includes('Dos intentos británicos de ocupar el Río de la Plata.'));
  assert.ok(html.includes('Invasiones Inglesas'));
});

run('AYNI-NAV-12: nodo con Residuo resuelve y muestra la vista de residuo', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'examples/fractal_history.koko'), 'utf8');
  const res = kScriptV2.evaluate(kScriptV2.parse(src));
  const node = res.nav_tree!.nodes.find((n) => n.id === 'Primera_Invasion')!;
  const resolved = resolveResiduoForNavNode(node, {
    image: res.residuo_renderizable ?? null,
    caption: res.residuo_caption ?? null,
  });
  assert.ok(resolved, 'Debe resolver la imagen del residuo');
  assert.equal(resolved.kind, 'image');
  assert.ok(resolved.url.startsWith('data:image/png;base64,'));

  const html = renderToStaticMarkup(
    React.createElement(AyniNodeContentPanel, {
      node,
      residuoUrl: resolved.url,
      residuoKind: resolved.kind,
      residuoCaption: resolved.caption ?? null,
      onViewResiduoOnCanvas: () => {},
    })
  );
  assert.ok(html.includes('data-testid="node-content-residuo"'));
  assert.ok(html.includes('mapa_primera_invasion'));
  assert.ok(html.includes('Ver en canvas'));
  assert.ok(html.includes('data:image/png;base64,'));
});

run('AYNI-NAV-13: doble click en nodo Editable: true abre el editor', () => {
  const editableNode: NavNode = {
    id: 'Palermo',
    padre: 'Buenos_Aires',
    posicion: { x: 0.5, y: -0.3, zoom: 1.5 },
    icono: '🌳',
    descripcion: 'Barrio de Palermo',
    contenido: { kind: 'Texto', value: 'Bosques y cultura.' },
    hijos: [],
    editable: true,
  };
  assert.equal(resolveNodeDoubleClick(editableNode), 'Palermo');
  assert.equal(canEditNavNode(editableNode), true);

  const editorHtml = renderToStaticMarkup(
    React.createElement(AyniNodeEditor, {
      node: editableNode,
      onSave: () => {},
      onCancel: () => {},
    })
  );
  assert.ok(editorHtml.includes('data-testid="ayni-node-editor"'));
  assert.ok(editorHtml.includes('data-testid="ayni-node-editor-icono"'));
  assert.ok(editorHtml.includes('data-testid="ayni-node-editor-descripcion"'));
  assert.ok(editorHtml.includes('data-testid="ayni-node-editor-pos-x"'));
  assert.ok(editorHtml.includes('data-testid="ayni-node-editor-content-kind"'));
  assert.ok(editorHtml.includes('Guardar') && editorHtml.includes('Cancelar'));
});

run('AYNI-NAV-14: doble click en nodo Editable: false NO abre el editor', () => {
  const lockedNode: NavNode = {
    id: 'Historia_Argentina',
    posicion: { x: 0, y: 0, zoom: 0 },
    icono: '🧭',
    descripcion: 'Nodo raíz protegido',
    hijos: [],
    editable: false,
  };
  assert.equal(resolveNodeDoubleClick(lockedNode), null);
  assert.equal(canEditNavNode(lockedNode), false);

  const editorHtml = renderToStaticMarkup(
    React.createElement(AyniNodeEditor, {
      node: lockedNode,
      onSave: () => {},
      onCancel: () => {},
    })
  );
  assert.equal(editorHtml, '', 'No debe renderizar editor para Editable: false');
});

run('AYNI-NAV-15: cambiar un campo en el editor y guardar actualiza el navTree', () => {
  const target = sampleHierarchy.nodes.find((n) => n.id === 'Child_1')!;
  const draft = createDraftFromNavNode(target);
  draft.icono = '🔥';
  draft.descripcion = 'Hijo actualizado desde AyniNodeEditor';
  draft.x = '0.75';
  draft.y = '-0.25';
  draft.zoom = '1.5';
  draft.contentKind = 'Texto';
  draft.contentValue = 'Nuevo texto guardado';

  const updatedNode = buildEditedNavNode(target, draft);
  const nextTree = updateNavNodeInTree(sampleHierarchy, updatedNode);
  const saved = nextTree.nodes.find((n) => n.id === 'Child_1')!;

  assert.equal(saved.icono, '🔥');
  assert.equal(saved.descripcion, 'Hijo actualizado desde AyniNodeEditor');
  assert.deepEqual(saved.posicion, { x: 0.75, y: -0.25, zoom: 1.5 });
  assert.deepEqual(saved.contenido, { kind: 'Texto', value: 'Nuevo texto guardado' });
  assert.equal(nextTree.nodes.length, sampleHierarchy.nodes.length);
});

run('AYNI-NAV-16: exportar el árbol modificado produce un .koko parseable preservando MANIFIESTO, INVARIANT y RESIDUO', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'examples/fractal_history.koko'), 'utf8');
  const original = kScriptV2.evaluate(kScriptV2.parse(src));
  const editedTarget = original.nav_tree!.nodes.find((n) => n.id === 'Segunda_Invasion')!;
  const updatedNode = buildEditedNavNode(editedTarget, {
    ...createDraftFromNavNode(editedTarget),
    icono: '🏆',
    descripcion: 'Defensa heroica de Buenos Aires (editado)',
    x: '0.6',
    y: '-0.35',
  });
  const editedTree = updateNavNodeInTree(original.nav_tree!, updatedNode);
  const exported = serializeNavTreeIntoKokoSource(src, editedTree);

  assert.ok(exported.includes('MANIFIESTO:'), 'Debe preservar MANIFIESTO');
  assert.ok(exported.includes('INVARIANT: Etica >= 0.85;'), 'Debe preservar INVARIANT');
  assert.ok(exported.includes('RESIDUO: Id["mapa_primera_invasion"]'), 'Debe preservar RESIDUO');
  assert.equal(exportEditedNavFilename('fractal_history.koko'), 'fractal_history_edited.koko');

  const reParsed = kScriptV2.evaluate(kScriptV2.parse(exported));
  const reNode = reParsed.nav_tree!.nodes.find((n) => n.id === 'Segunda_Invasion')!;
  assert.equal(reNode.icono, '🏆');
  assert.equal(reNode.descripcion, 'Defensa heroica de Buenos Aires (editado)');
  assert.deepEqual(reNode.posicion, { x: 0.6, y: -0.35, zoom: 2.0 });
});

run('AYNI-NAV-17: round-trip exportar -> importar produce navTree idéntico', () => {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'examples/fractal_history.koko'), 'utf8');
  const original = kScriptV2.evaluate(kScriptV2.parse(src));
  const exported = serializeNavTreeIntoKokoSource(src, original.nav_tree!);
  const reImported = kScriptV2.evaluate(kScriptV2.parse(exported));
  assert.deepEqual(reImported.nav_tree, original.nav_tree);
});

run('AYNI-NAV-18: examples/fractal_history_rich.koko carga con 6 nodos (root + 5) y los 2 residuos referenciados', () => {
  const exPath = path.resolve(process.cwd(), 'examples/fractal_history_rich.koko');
  const pubPath = path.resolve(process.cwd(), 'public/examples/fractal_history_rich.koko');
  const exSrc = fs.readFileSync(exPath, 'utf8');
  const pubSrc = fs.readFileSync(pubPath, 'utf8');
  assert.equal(exSrc, pubSrc, 'examples/ y public/examples/ deben ser idénticos');

  const res = kScriptV2.evaluate(kScriptV2.parse(exSrc));
  assert.ok(res.nav_tree, 'Debe contener nav_tree');
  assert.equal(res.nav_tree.root_node, 'Historia_Argentina');
  assert.equal(res.nav_tree.nodes.length, 6, 'Root Historia_Argentina + 5 nodos descendientes');
  assert.ok(res.residuo_renderizable, 'Debe extraer imagen PNG referenciada');
  assert.ok(res.residuo_audio, 'Debe extraer audio WAV referenciado');
  assert.equal(res.residuo_items?.length, 2, 'Debe registrar los 2 residuos');

  const root = res.nav_tree.nodes.find((n) => n.id === 'Historia_Argentina')!;
  const invasiones = res.nav_tree.nodes.find((n) => n.id === 'Invasiones_Inglesas')!;
  const revolucion = res.nav_tree.nodes.find((n) => n.id === 'Revolucion_de_Mayo')!;
  assert.equal(root.editable, false);
  assert.equal(resolveResiduoForNavNode(invasiones, { image: res.residuo_renderizable, audio: res.residuo_audio })?.kind, 'image');
  assert.equal(resolveResiduoForNavNode(revolucion, { image: res.residuo_renderizable, audio: res.residuo_audio })?.kind, 'audio');

  // Verificar round-trip del ejemplo rico también
  const exported = serializeNavTreeIntoKokoSource(exSrc, res.nav_tree);
  const reImported = kScriptV2.evaluate(kScriptV2.parse(exported));
  assert.deepEqual(reImported.nav_tree, res.nav_tree);
});

console.log(`\n🎉 Todas las pruebas de AyniFractalNav (v3.2.b + v3.2.c + v3.2.d) pasaron (${passed}/${passed})`);
