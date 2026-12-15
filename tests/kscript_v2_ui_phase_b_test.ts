// Tests de Fase B — Ayni: Tokens de Vibes (~Amatista, ~Cósmica, ~Bosque, ~Fénix)
// y modificadores críticos (~alinear, ~tipo, ~grid, ~foco, ~activo).

import assert from 'node:assert/strict';
import { kScriptV2 } from '../src/kscript/index';

let passed = 0;

async function run(label: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

async function main() {
  await run('B1: Las 4 Vibes de Ayni resuelven con sus colores, radios, blur y tipografía exactos', () => {
    const amatista = kScriptV2.resolveVibeTokens('Amatista');
    assert.deepEqual(amatista, {
      name: 'Amatista',
      bg: '#1d1d1b',
      primary: '#af9aca',
      accent: '#e94e5a',
      text: '#e3e0d2',
      radius: 8,
      blur: 12,
      typography: 'Inter',
    });

    const cosmica = kScriptV2.resolveVibeTokens('Cósmica');
    assert.deepEqual(cosmica, kScriptV2.resolveVibeTokens('cosmica'));
    assert.deepEqual(cosmica, {
      name: 'Cósmica',
      bg: '#0a0a0f',
      primary: '#b8b8d4',
      accent: '#ffffff',
      text: '#e3e0d2',
      radius: 12,
      blur: 16,
      typography: 'Inter',
    });

    const bosque = kScriptV2.resolveVibeTokens('Bosque');
    assert.deepEqual(bosque, {
      name: 'Bosque',
      bg: '#1a2e1a',
      primary: '#7fa87f',
      accent: '#a8d5a8',
      text: '#e3e0d2',
      radius: 4,
      blur: 8,
      typography: 'IBM Plex Mono',
    });

    const fenix = kScriptV2.resolveVibeTokens('Fénix');
    assert.deepEqual(fenix, kScriptV2.resolveVibeTokens('fenix'));
    assert.deepEqual(fenix, {
      name: 'Fénix',
      bg: '#2e1a1a',
      primary: '#f59e0b',
      accent: '#e94e5a',
      text: '#fef3c7',
      radius: 16,
      blur: 12,
      typography: 'Playfair Display',
    });
  });

  await run('B2: Parser aplica las 4 Vibes y todos los modificadores críticos a KokoUiSection', () => {
    const src = `
RIMA: TestAyniVibes
Ui:PanelAmatista
~Amatista ~alinear:centro ~tipo:h1 ~grid:[3x3] ~foco:activo ~activo:true

Ui:PanelCosmica
~Cósmica ~alinear:space-between ~tipo:display ~grid:auto-fit

Ui:PanelBosque
~Bosque ~alinear:izquierda ~tipo:cuerpo ~activo:false

Ui:PanelFenix
~Fénix ~alinear:space-around ~tipo:caption ~grid:[4 x 2]
`;
    const rima = kScriptV2.parse(src);
    assert.equal(rima.statements.length, 4);

    const s0 = rima.statements[0].node;
    assert.equal(s0.kind, 'UiSection');
    if (s0.kind === 'UiSection') {
      assert.equal(s0.section.vibe?.name, 'Amatista');
      assert.equal(s0.section.vibe?.primary, '#af9aca');
      assert.equal(s0.section.align, 'Centro');
      assert.equal(s0.section.typographyScale, 'H1');
      assert.deepEqual(s0.section.grid, { kind: 'Matrix', columns: 3, rows: 3 });
      assert.equal(s0.section.focus, 'activo');
      assert.equal(s0.section.active, true);
    }

    const s1 = rima.statements[1].node;
    assert.equal(s1.kind, 'UiSection');
    if (s1.kind === 'UiSection') {
      assert.equal(s1.section.vibe?.name, 'Cósmica');
      assert.equal(s1.section.align, 'SpaceBetween');
      assert.equal(s1.section.typographyScale, 'Display');
      assert.deepEqual(s1.section.grid, { kind: 'AutoFit' });
    }

    const s2 = rima.statements[2].node;
    assert.equal(s2.kind, 'UiSection');
    if (s2.kind === 'UiSection') {
      assert.equal(s2.section.vibe?.name, 'Bosque');
      assert.equal(s2.section.vibe?.typography, 'IBM Plex Mono');
      assert.equal(s2.section.align, 'Izquierda');
      assert.equal(s2.section.typographyScale, 'Cuerpo');
      assert.equal(s2.section.active, false);
    }

    const s3 = rima.statements[3].node;
    assert.equal(s3.kind, 'UiSection');
    if (s3.kind === 'UiSection') {
      assert.equal(s3.section.vibe?.name, 'Fénix');
      assert.equal(s3.section.vibe?.typography, 'Playfair Display');
      assert.equal(s3.section.align, 'SpaceAround');
      assert.equal(s3.section.typographyScale, 'Caption');
      assert.deepEqual(s3.section.grid, { kind: 'Matrix', columns: 4, rows: 2 });
    }
  });

  await run('B3: Modificadores ~alinear:centro y ~grid:[3x3] en línea de slot Rosa de los Vientos y Evaluator', async () => {
    const src = `
RIMA: TestAyniEvaluatorPhaseB
INVARIANT: Etica >= 0.85
RESONANCIA: Vector[0.3, 0.2, 0.4, 0.1, 0.96, 0.3, 0.528, 0.05]

Ui:Galeria
[□]: Foto_1 | Foto_2 | Foto_3 ~Amatista ~alinear:centro ~tipo:h2 ~grid:[3x3] ~foco:activo ~activo:true
`;
    const rima = kScriptV2.parse(src);
    const ev = kScriptV2.evaluate(rima);
    assert.ok(ev.uiTree);
    assert.equal(ev.uiTree.sections.length, 1);
    const sec = ev.uiTree.sections[0];
    assert.equal(sec.vibe?.bg, '#1d1d1b');
    assert.equal(sec.align, 'Centro');
    assert.equal(sec.typographyScale, 'H2');
    assert.deepEqual(sec.grid, { kind: 'Matrix', columns: 3, rows: 3 });
    assert.equal(sec.focus, 'activo');
    assert.equal(sec.active, true);

    assert.equal(ev.uiTree.theme?.essence, 'Amatista');
    assert.equal(ev.uiTree.theme?.background, '#1d1d1b');
    assert.equal(ev.uiTree.theme?.primary, '#af9aca');
    assert.equal(ev.uiTree.theme?.accent, '#e94e5a');

    const bridged = await kScriptV2.evaluateKokoWasmWithMeta(src);
    assert.equal(bridged.evaluation.uiTree?.sections[0]?.align, 'Centro');
    assert.deepEqual(bridged.evaluation.uiTree?.sections[0]?.grid, {
      kind: 'Matrix',
      columns: 3,
      rows: 3,
    });
  });

  await run('B4: Todas las variantes de ~alinear y ~tipo resuelven correctamente', () => {
    assert.equal(kScriptV2.parseUiAlign('centro'), 'Centro');
    assert.equal(kScriptV2.parseUiAlign('izquierda'), 'Izquierda');
    assert.equal(kScriptV2.parseUiAlign('derecha'), 'Derecha');
    assert.equal(kScriptV2.parseUiAlign('space-between'), 'SpaceBetween');
    assert.equal(kScriptV2.parseUiAlign('space-around'), 'SpaceAround');

    assert.equal(kScriptV2.parseUiTypographyScale('h1'), 'H1');
    assert.equal(kScriptV2.parseUiTypographyScale('h2'), 'H2');
    assert.equal(kScriptV2.parseUiTypographyScale('h3'), 'H3');
    assert.equal(kScriptV2.parseUiTypographyScale('display'), 'Display');
    assert.equal(kScriptV2.parseUiTypographyScale('cuerpo'), 'Cuerpo');
    assert.equal(kScriptV2.parseUiTypographyScale('caption'), 'Caption');
  });

  console.log(`\nUI_PHASE_B_TESTS: ${passed}/${passed} passed`);
}

main().catch((err) => {
  console.error('❌ Error en tests Fase B UI:', err);
  process.exit(1);
});
