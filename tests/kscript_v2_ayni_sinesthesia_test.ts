// Test de Sinestesia 8D -> CSS (Fase C.c)
import assert from 'node:assert/strict';
import { useAyniSinesthesia } from '../src/components/ayni/useAyniSinesthesia';
import type { State8D } from '../src/lib/kokoV2Canonical';

let passed = 0;

function run(label: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ✅ ${label}`);
}

run('SINESTESIA-1: Ética alta modula --warm-filter y filtro sepia', () => {
  const highEthicalState: State8D = {
    conceptual: 0.5,
    temporal: 0.2,
    espacial: 0.5,
    causal: 0.2,
    etica: 0.98,
    energetica: 0.5,
    resonancia: 0.528,
    incertidumbre: 0.1,
  };
  const vars = useAyniSinesthesia(highEthicalState);
  assert.ok(vars.warmFilter > 0.8, 'Warm filter debe ser alto con ética alta');
  assert.ok(vars.cssStyle.filter?.toString().includes('sepia'));
});

run('SINESTESIA-2: Incertidumbre alta modula --glitch-opacity', () => {
  const uncertainState: State8D = {
    conceptual: 0.5,
    temporal: 0.2,
    espacial: 0.5,
    causal: 0.2,
    etica: 0.90,
    energetica: 0.5,
    resonancia: 0.528,
    incertidumbre: 0.8,
  };
  const vars = useAyniSinesthesia(uncertainState);
  assert.ok(vars.glitchOpacity > 0.15, 'Glitch opacity debe escalar con incertidumbre alta');
});

console.log(`\n🎉 Todas las pruebas de Sinestesia 8D (Fase C.c) pasaron (${passed}/${passed})`);
