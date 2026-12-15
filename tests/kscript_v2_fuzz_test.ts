// Suite de Fuzzing (Property-Based Testing) con fast-check para K-Script v2.0

import assert from 'node:assert/strict';
import fc from 'fast-check';
import { kScriptV2 } from '../src/kscript';

const { ParseError, EvalError } = kScriptV2;

let passed = 0;

function run(label: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

run('F1: fast-check fc.string() nunca produce crash fuera de ParseError', () => {
  fc.assert(
    fc.property(fc.string({ maxLength: 200 }), (input) => {
      try {
        const rima = kScriptV2.parse(input);
        assert.ok(Array.isArray(rima.statements));
      } catch (err) {
        assert.ok(
          err instanceof ParseError,
          `Se esperaba ParseError, fue: ${String(err)}`
        );
      }
    }),
    { numRuns: 1000, seed: 20261124 }
  );
});

run('F2: fast-check Unicode arbitrario en parse + evaluate sin crashes inesperados', () => {
  fc.assert(
    fc.property(fc.string({ unit: 'grapheme', maxLength: 150 }), (input) => {
      let rima;
      try {
        rima = kScriptV2.parse(input);
      } catch (err) {
        assert.ok(
          err instanceof ParseError,
          `Parse error inesperado: ${String(err)}`
        );
        return;
      }

      try {
        const res = kScriptV2.evaluate(rima);
        assert.equal(res.finalState.length, 8);
      } catch (err) {
        assert.ok(
          err instanceof EvalError,
          `Eval error inesperado: ${String(err)}`
        );
      }
    }),
    { numRuns: 500, seed: 20261124 }
  );
});

run('F3: fast-check token-soup K-Script / .koko v2.0 sin panics', () => {
  const tokenArb = fc.constantFrom(
    'RIMA:',
    'INVARIANT:',
    'RESONANCIA:',
    'Vector[',
    'Crear:',
    'Cultivar:',
    'Guardar:',
    'Visualizar:',
    'Etica >= 0.85',
    '🗺️[',
    '•|',
    '•-',
    'Header',
    'Body',
    'Footer',
    '/',
    '|',
    '>>',
    '[',
    ']',
    ':',
    ';',
    ',',
    '"texto"',
    '528Hz',
    '0.5',
    '-999',
    '@now',
    '?bateria_baja',
    '~pulso',
    '\n',
    ' '
  );

  fc.assert(
    fc.property(fc.array(tokenArb, { maxLength: 35 }), (tokens) => {
      const src = tokens.join('');
      let rima;
      try {
        rima = kScriptV2.parse(src);
      } catch (err) {
        assert.ok(err instanceof ParseError);
        return;
      }
      try {
        const res = kScriptV2.evaluate(rima);
        assert.ok(Number.isFinite(res.poincareNorm));
      } catch (err) {
        assert.ok(err instanceof EvalError);
      }
    }),
    { numRuns: 500, seed: 20261124 }
  );
});

console.log(`\nFUZZ_V2_TESTS: ${passed}/${passed} passed`);
