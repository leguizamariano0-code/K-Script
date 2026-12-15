import React from 'react';
import type { State8D } from '../../lib/kokoV2Canonical';

export interface SinesthesiaVariables {
  airMultiplier: number;
  radiusMultiplier: number;
  warmFilter: number;
  glitchOpacity: number;
  hueRotate: string;
  brightness: number;
  animationSpeed: number;
  panelRotation: string;
  cssStyle: React.CSSProperties;
}

export function useAyniSinesthesia(state8D?: State8D): SinesthesiaVariables {
  const c = state8D?.conceptual ?? 0.40;
  const t = state8D?.temporal ?? 0.15;
  const s = state8D?.espacial ?? 0.50;
  const ch = state8D?.causal ?? 0.20;
  const et = state8D?.etica ?? 0.95;
  const en = state8D?.energetica ?? 0.10;
  const res = state8D?.resonancia ?? 0.528;
  const inc = state8D?.incertidumbre ?? 0.08;

  const airMultiplier = 1.0 + s * 0.5;
  const radiusMultiplier = 1.0 + c * 0.3;
  const warmFilter = Math.max(0, Math.min(1, (et - 0.85) / 0.14));
  const glitchOpacity = Math.max(0, Math.min(1, inc * 0.2));
  const hueRotate = `${(res * 360).toFixed(1)}deg`;
  const brightness = 0.8 + en * 0.4;
  const animationSpeed = 0.5 + t * 1.5;
  const panelRotation = `${(ch * 2).toFixed(2)}deg`;

  const cssStyle: React.CSSProperties = {
    ['--air-multiplier' as any]: airMultiplier,
    ['--radius-multiplier' as any]: radiusMultiplier,
    ['--warm-filter' as any]: warmFilter,
    ['--glitch-opacity' as any]: glitchOpacity,
    ['--hue-rotate' as any]: hueRotate,
    ['--brightness' as any]: brightness,
    ['--animation-speed' as any]: `${animationSpeed}s`,
    ['--panel-rotation' as any]: panelRotation,
    filter: `sepia(${warmFilter * 0.25}) hue-rotate(${hueRotate}) brightness(${brightness})`,
    transform: `rotate(${panelRotation})`,
    transition: 'all 0.3s ease-in-out',
  };

  return {
    airMultiplier,
    radiusMultiplier,
    warmFilter,
    glitchOpacity,
    hueRotate,
    brightness,
    animationSpeed,
    panelRotation,
    cssStyle,
  };
}
