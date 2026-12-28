import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Sparkles, 
  Mic, 
  MicOff, 
  Download, 
  Upload, 
  Play, 
  Pause, 
  RotateCcw, 
  RotateCw,
  ShieldCheck, 
  Sliders, 
  Code, 
  Copy, 
  Check, 
  Volume2, 
  Layers, 
  Activity,
  Cpu,
  Share2,
  Image as ImageIcon,
  X,
  Mountain,
  Music,
  Box,
  Dna,
  FileText,
  KeyRound,
  Lock,
  Eye,
  EyeOff,
  Power,
  Terminal,
  Link2,
  Undo2,
  Palette,
  FolderOpen,
  Archive,
  Radio,
  Accessibility,
  Network
} from 'lucide-react';
import { simular_estado_sensorial } from '../lib/lyapunov';
import {
  formatBytesHuman,
  prepareCompressedMediaPayload,
} from '../lib/kokoCompression';
import {
  serializeKokoV2Canonical,
  buildManifestFromState,
  buildImageManifiesto,
  buildAudioManifiesto,
  build3DManifiesto,
  signKokoV2Source,
  type State8D,
} from '../lib/kokoV2Canonical';
import {
  MLDSA44Engine,
  type MLDSAPrivateKey,
  type MLDSAPublicKey,
} from '../koko/crypto';
import {
  initWasmEngine,
  evaluateKokoWasmWithMeta,
  getWasmEngineStats,
  type KoriEngineKind,
} from '../kscript/wasmBridge';
import {
  Evaluator,
  rollback,
  registerDesignSystem,
  parseV2,
  activateStudioTelemetrySession,
  applyStudioTelemetryConsent,
  deactivateStudioTelemetryGuard,
  type ExecutionContext,
} from '../kscript/indexV2';
import type {
  CapaItem,
  HistorialBlock,
  IndexBlock,
  ModuloItem,
  FirmaBlock,
  LayoutSection,
  Manifiesto,
  Parametro,
  ReferenciaResult,
  TelemetriaBlock,
  TelemetriaLogEntry,
  Vector8,
} from '../kscript/ast';
import type { KokoUiTree, KokoTheme } from '../kscript/uiAst';
import type { KokoNavTree, NavNode } from '../kscript/navAst';
import Koko3DViewport, { compute3D8DTelemetry } from './Koko3DViewport';
import KokoModuleContainer from './KokoModuleContainer';
import {
  AyniTransparencyPanel,
  TelemetryConsentModal,
  type TelemetryConsentDecision,
} from './ayni/AyniTransparencyPanel';
import { AyniAccessibilityProvider } from './ayni/AyniAccessibilityContext';
import { AyniRenderer } from './ayni/AyniRenderer';
import { AyniContentRenderer } from './ayni/AyniContentRenderer';
import { AyniHistorialPanel } from './ayni/AyniHistorialPanel';
import { AyniFractalNav } from './ayni/AyniFractalNav';
import {
  AyniNodeContentPanel,
  resolveResiduoForNavNode,
} from './ayni/AyniNodeContentPanel';
import {
  AyniNodeEditor,
  canEditNavNode,
  updateNavNodeInTree,
} from './ayni/AyniNodeEditor';
import {
  exportEditedNavFilename,
  serializeNavTreeIntoKokoSource,
} from '../kscript/navSerializer';
import { PWAInstallButton } from './PWAInstallButton';
import {
  consumePendingLaunchedFile,
  fetchKokoExampleFromUrl,
  initKokoLaunchQueue,
  resolveKokoUrlParam,
  subscribeLaunchedKokoFile,
} from '../lib/kokoFileLauncher';

export interface KokoDynamicLayoutProps {
  sections: LayoutSection[];
  state8D: State8D;
  lyapunovData: {
    estable: boolean;
    traza: number;
    spectrum: number[];
    norma: number;
  };
  manifestName?: string;
  closestSolfeggio?: string;
  onResetToSliders?: () => void;
}

function renderDynamicSection(
  section: LayoutSection,
  key: string,
  props: KokoDynamicLayoutProps
): React.ReactNode {
  if (!section.isLeaf) {
    const colsClass =
      section.children.length >= 2 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1';
    return (
      <div
        key={key}
        data-layout-group={section.name}
        className="bg-white/70 backdrop-blur-md rounded-2xl p-3 border border-[#af9aca]/35 shadow-sm"
      >
        <div className="text-[10px] font-bold uppercase tracking-widest text-[#af9aca] mb-2">
          {section.name}
        </div>
        <div className={`grid ${colsClass} gap-3`}>
          {section.children.map((child, idx) =>
            renderDynamicSection(child, `${key}-${idx}`, props)
          )}
        </div>
      </div>
    );
  }

  const normalized = section.name.toLowerCase();
  const { state8D, lyapunovData, manifestName, closestSolfeggio } = props;

  if (normalized === 'header' || normalized === 'cabecera') {
    return (
      <header
        key={key}
        data-layout-section={section.name}
        className="bg-white/85 backdrop-blur-md rounded-2xl p-4 border border-[#af9aca]/40 shadow-sm flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#af9aca]/20 text-[#1D1D1B] flex items-center justify-center">
            <Layers className="w-4 h-4 text-[#af9aca]" />
          </div>
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-[#1D1D1B]">
              {section.name} — {manifestName ?? 'RIMA AST'}
            </div>
            <div className="text-[11px] text-[#1D1D1B]/70">
              η = <span className="font-mono font-bold text-emerald-600">{state8D.etica.toFixed(3)}</span>
            </div>
          </div>
        </div>
        <span
          className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
            lyapunovData.estable && lyapunovData.traza < 0
              ? 'bg-emerald-100 text-emerald-800'
              : 'bg-[#e94e5a]/15 text-[#e94e5a]'
          }`}
        >
          {lyapunovData.estable && lyapunovData.traza < 0 ? 'Estable' : 'Alerta'}
        </span>
      </header>
    );
  }

  if (
    normalized === 'body' ||
    normalized === 'cuerpo' ||
    normalized === 'canvas' ||
    normalized === 'lienzo' ||
    normalized === 'main'
  ) {
    const entries: Array<[string, number]> = [
      ['Conceptual', state8D.conceptual],
      ['Temporal', state8D.temporal],
      ['Espacial', state8D.espacial],
      ['Causal', state8D.causal],
      ['Ética', state8D.etica],
      ['Energética', state8D.energetica],
      ['Resonancia', state8D.resonancia],
      ['Incertidumbre', state8D.incertidumbre],
    ];
    return (
      <main
        key={key}
        data-layout-section={section.name}
        className="bg-white/85 backdrop-blur-md rounded-2xl p-4 border border-[#af9aca]/40 shadow-sm space-y-3"
      >
        <div className="flex items-center justify-between border-b border-[#af9aca]/20 pb-2">
          <span className="text-xs font-bold uppercase tracking-wider text-[#1D1D1B] flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-[#af9aca]" />
            {section.name} (Estado 8D Evaluado)
          </span>
          <span className="text-[11px] font-mono font-bold text-[#af9aca]">
            Tr(J) = {lyapunovData.traza.toFixed(3)}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 text-[11px]">
          {entries.map(([label, val]) => (
            <div
              key={label}
              className="bg-[#E3E0D2]/70 px-2.5 py-1.5 rounded-xl border border-[#af9aca]/20 flex items-center justify-between"
            >
              <span className="font-semibold text-[#1D1D1B]/80">{label}</span>
              <span className="font-mono font-bold text-[#1D1D1B]">{val.toFixed(3)}</span>
            </div>
          ))}
        </div>
      </main>
    );
  }

  if (
    normalized === 'footer' ||
    normalized === 'pie' ||
    normalized === 'barraestado'
  ) {
    return (
      <footer
        key={key}
        data-layout-section={section.name}
        className="bg-white/80 backdrop-blur-md rounded-2xl px-4 py-3 border border-[#af9aca]/40 shadow-sm flex items-center justify-between gap-2 text-xs"
      >
        <span className="font-bold text-[#1D1D1B] uppercase tracking-wider text-[11px]">
          {section.name}
        </span>
        <span className="font-mono text-[#1D1D1B]/80">
          ‖x‖ = {lyapunovData.norma.toFixed(4)} • {closestSolfeggio ?? `${(state8D.resonancia * 1000).toFixed(0)} Hz`}
        </span>
      </footer>
    );
  }

  return (
    <section
      key={key}
      data-layout-section={section.name}
      className="bg-white/80 backdrop-blur-md rounded-2xl p-3.5 border border-[#af9aca]/40 shadow-sm flex items-center justify-between gap-2"
    >
      <div className="flex items-center gap-2">
        <Share2 className="w-3.5 h-3.5 text-[#af9aca]" />
        <span className="text-xs font-bold text-[#1D1D1B]">{section.name}</span>
      </div>
      <span className="text-[11px] font-mono text-[#1D1D1B]/70">
        ω={state8D.resonancia.toFixed(3)}
      </span>
    </section>
  );
}

export function KokoDynamicLayout(props: KokoDynamicLayoutProps) {
  return (
    <div data-testid="koko-dynamic-layout" className="flex flex-col gap-3">
      <div className="bg-white/80 backdrop-blur-md rounded-2xl px-4 py-2.5 border border-[#af9aca]/40 shadow-sm flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-[#af9aca]" />
          <span className="text-xs font-bold uppercase tracking-wider text-[#1D1D1B]">
            Layout AST Activo ({props.sections.length})
          </span>
        </div>
        {props.onResetToSliders && (
          <button
            type="button"
            onClick={props.onResetToSliders}
            className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#E3E0D2] hover:bg-[#d6d3c4] text-[#1D1D1B] transition-all"
          >
            Ver Sliders 8D
          </button>
        )}
      </div>

      {props.sections.map((section, idx) =>
        renderDynamicSection(section, `root-${idx}-${section.name}`, props)
      )}
    </div>
  );
}

const DEFAULT_STATE: State8D = {
  conceptual: 0.40,
  temporal: 0.15,
  espacial: 0.50,
  causal: 0.20,
  etica: 0.95,
  energetica: 0.10,
  resonancia: 0.528,
  incertidumbre: 0.08
};

const SOLFEGGIO_FREQS = [
  { hz: 174, norm: 0.174, name: '174 Hz — Base & Estabilidad' },
  { hz: 285, norm: 0.285, name: '285 Hz — Regeneración Tisular' },
  { hz: 396, norm: 0.396, name: '396 Hz — Liberación' },
  { hz: 417, norm: 0.417, name: '417 Hz — Transmutación' },
  { hz: 432, norm: 0.432, name: '432 Hz — Afinación Universal' },
  { hz: 528, norm: 0.528, name: '528 Hz — Reparación & Milagro' },
  { hz: 639, norm: 0.639, name: '639 Hz — Conexión & Unidad' },
  { hz: 741, norm: 0.741, name: '741 Hz — Despertar Intuitivo' },
  { hz: 852, norm: 0.852, name: '852 Hz — Orden Espiritual' },
  { hz: 963, norm: 0.963, name: '963 Hz — Conciencia Cósmica' },
];

interface PlaybackNodes {
  filter: BiquadFilterNode;
  delay1: DelayNode;
  delay1Dry: GainNode;
  delay1Wet: GainNode;
  delay1Feedback: GainNode;
  delay1Out: GainNode;
  delay2: DelayNode;
  delay2Dry: GainNode;
  delay2Wet: GainNode;
  delay2Feedback: GainNode;
  delay2Out: GainNode;
  shaper: WaveShaperNode;
  panner: StereoPannerNode;
  gain: GainNode;
  analyser: AnalyserNode;
}

function makeDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const nSamples = 1024;
  const curve = new Float32Array(new ArrayBuffer(nSamples * 4));
  if (amount <= 0.01) {
    for (let i = 0; i < nSamples; i++) {
      curve[i] = (i * 2) / (nSamples - 1) - 1;
    }
    return curve;
  }
  const k = amount * 140;
  const deg = Math.PI / 180;
  for (let i = 0; i < nSamples; i++) {
    const x = (i * 2) / (nSamples - 1) - 1;
    curve[i] = ((3 + k) * x * 20 * deg) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

function computeAudio8DParams(s: State8D) {
  const gain = Math.max(0.0, Math.min(1.0, s.energetica / 0.90));
  const normRes = Math.max(0, Math.min(1, (s.resonancia - 0.174) / (0.963 - 0.174)));
  const filterHz = 180 * Math.pow(12000 / 180, normRes);
  const eticaNorm = Math.max(0, Math.min(1, (s.etica - 0.85) / 0.14));
  const filterQ = 5.5 - eticaNorm * 4.8;
  const pan = Math.max(-1, Math.min(1, (s.espacial - 0.50) * 2.1));
  const distortionAmount = s.incertidumbre > 0.10 ? Math.min(1, (s.incertidumbre - 0.10) / 0.35) : 0;
  const delay1Time = 0.04 + s.incertidumbre * 0.45;
  const delay1Wet = Math.min(0.68, Math.max(0, (s.incertidumbre - 0.08) * 1.45));
  const delay1Feedback = Math.min(0.58, s.incertidumbre * 1.1);
  const causalNorm = Math.max(0, (s.causal - 0.10) / 0.80);
  const delay2Time = 0.028 + s.causal * 0.22;
  const delay2Wet = Math.min(0.65, causalNorm * 0.65);
  const delay2Feedback = Math.min(0.65, causalNorm * 0.62);
  const playbackRate = Math.max(
    0.55,
    Math.min(1.85, 1.0 + (s.conceptual - 0.40) * 0.65 + (s.temporal - 0.15) * 0.55)
  );
  return {
    gain,
    filterHz,
    filterQ,
    pan,
    distortionAmount,
    delay1Time,
    delay1Wet,
    delay1Feedback,
    delay2Time,
    delay2Wet,
    delay2Feedback,
    playbackRate,
  };
}

function dataUrlToArrayBuffer(url: string): ArrayBuffer {
  const commaIdx = url.indexOf(',');
  const b64 = commaIdx >= 0 ? url.slice(commaIdx + 1) : url;
  const cleaned = b64.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const buf = new ArrayBuffer(binary.length);
  const view = new Uint8Array(buf);
  for (let i = 0; i < binary.length; i++) {
    view[i] = binary.charCodeAt(i);
  }
  return buf;
}

const HELLO_COMPOSICION_KOKO = `RIMA: ComposicionUniversal

VERSION: "2.0.0-composicion";
AUTOR: "Mariano_Leguiza";

MANIFIESTO: Tipo["composicion"] | Descripcion["Composición Multicapa Kori 2.0 (Fondo + 3D + HUD)"] | Icono["layers"] | Formato["koko-stack"];

INVARIANT: Etica >= 0.85;
INVARIANT: Incertidumbre <= 0.50;

FRECUENCIAS: 0.174 | 0.285 | 0.396 | 0.417 | 0.432 | 0.528 | 0.639 | 0.741 | 0.852 | 0.963;

COMPOSICION:
    CAPA: Nombre["Fondo Fractal 2D"] | Z[-1] | Modo["normal"] | Opacidad[1.00] | Recurso["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasCX6QAAAABJRU5ErkJggg=="];
    CAPA: Nombre["Cubo Cuántico 3D"] | Z[0] | Modo["normal"] | Opacidad[0.90] | Recurso["data:model/gltf-binary;base64,Z2xURgIAAAAkBgAAgAMAAEpTT057ImFzc2V0Ijp7InZlcnNpb24iOiIyLjAiLCJnZW5lcmF0b3IiOiJLb3JpLWtTY3JpcHQtdjIifSwic2NlbmUiOjAsInNjZW5lcyI6W3sibm9kZXMiOlswXX1dLCJub2RlcyI6W3sibWVzaCI6MCwibmFtZSI6IkN1Ym9fS29yaSJ9XSwibWVzaGVzIjpbeyJuYW1lIjoiQ3Vib19Lb3JpXzhEIiwicHJpbWl0aXZlcyI6W3siYXR0cmlidXRlcyI6eyJQT1NJVElPTiI6MCwiTk9STUFMIjoxfSwiaW5kaWNlcyI6MiwibWF0ZXJpYWwiOjB9XX1dLCJtYXRlcmlhbHMiOlt7Im5hbWUiOiJLb3JpX0xpbGFfUEJSIiwicGJyTWV0YWxsaWNSb3VnaG5lc3MiOnsiYmFzZUNvbG9yRmFjdG9yIjpbMC42ODYsMC42MDQsMC43OTIsMV0sIm1ldGFsbGljRmFjdG9yIjowLjM1LCJyb3VnaG5lc3NGYWN0b3IiOjAuM319XSwiYnVmZmVycyI6W3siYnl0ZUxlbmd0aCI6NjQ4fV0sImJ1ZmZlclZpZXdzIjpbeyJidWZmZXIiOjAsImJ5dGVPZmZzZXQiOjAsImJ5dGVMZW5ndGgiOjI4OCwidGFyZ2V0IjozNDk2Mn0seyJidWZmZXIiOjAsImJ5dGVPZmZzZXQiOjI4OCwiYnl0ZUxlbmd0aCI6Mjg4LCJ0YXJnZXQiOjM0OTYyfSx7ImJ1ZmZlciI6MCwiYnl0ZU9mZnNldCI6NTc2LCJieXRlTGVuZ3RoIjo3MiwidGFyZ2V0IjozNDk2M31dLCJhY2Nlc3NvcnMiOlt7ImJ1ZmZlclZpZXciOjAsImNvbXBvbmVudFR5cGUiOjUxMjYsImNvdW50IjoyNCwidHlwZSI6IlZFQzMiLCJtaW4iOlstMC41LC0wLjUsLTAuNV0sIm1heCI6WzAuNSwwLjUsMC41XX0seyJidWZmZXJWaWV3IjoxLCJjb21wb25lbnRUeXBlIjo1MTI2LCJjb3VudCI6MjQsInR5cGUiOiJWRUMzIn0seyJidWZmZXJWaWV3IjoyLCJjb21wb25lbnRUeXBlIjo1MTIzLCJjb3VudCI6MzYsInR5cGUiOiJTQ0FMQVIiLCJtaW4iOlswXSwibWF4IjpbMjNdfV19IIgCAABCSU4AAAAAvwAAAL8AAAA/AAAAPwAAAL8AAAA/AAAAPwAAAD8AAAA/AAAAvwAAAD8AAAA/AAAAPwAAAL8AAAC/AAAAvwAAAL8AAAC/AAAAvwAAAD8AAAC/AAAAPwAAAD8AAAC/AAAAvwAAAD8AAAA/AAAAPwAAAD8AAAA/AAAAPwAAAD8AAAC/AAAAvwAAAD8AAAC/AAAAvwAAAL8AAAC/AAAAPwAAAL8AAAC/AAAAPwAAAL8AAAA/AAAAvwAAAL8AAAA/AAAAPwAAAL8AAAA/AAAAPwAAAL8AAAC/AAAAPwAAAD8AAAC/AAAAPwAAAD8AAAA/AAAAvwAAAL8AAAC/AAAAvwAAAL8AAAA/AAAAvwAAAD8AAAA/AAAAvwAAAD8AAAC/AAAAAAAAAAAAAIA/AAAAAAAAAAAAAIA/AAAAAAAAAAAAAIA/AAAAAAAAAAAAAIA/AAAAAAAAAAAAAIC/AAAAAAAAAAAAAIC/AAAAAAAAAAAAAIC/AAAAAAAAAAAAAIC/AAAAAAAAgD8AAAAAAAAAAAAAgD8AAAAAAAAAAAAAgD8AAAAAAAAAAAAAgD8AAAAAAAAAAAAAgL8AAAAAAAAAAAAAgL8AAAAAAAAAAAAAgL8AAAAAAAAAAAAAgL8AAAAAAACAPwAAAAAAAAAAAACAPwAAAAAAAAAAAACAPwAAAAAAAAAAAACAPwAAAAAAAAAAAACAvwAAAAAAAAAAAACAvwAAAAAAAAAAAACAvwAAAAAAAAAAAACAvwAAAAAAAAAAAAABAAIAAAACAAMABAAFAAYABAAGAAcACAAJAAoACAAKAAsADAANAA4ADAAOAA8AEAARABIAEAASABMAFAAVABYAFAAWABcA"];
    CAPA: Nombre["HUD Semántico"] | Z[1] | Modo["screen"] | Opacidad[0.80] | Recurso["layout_ui"];

TOPOLOGICOS: Nombre["Composicion Universal"] | Paleta["#af9aca"] | Acento["#e94e5a"] | Fondo["#e3e0d2"];

RESONANCIA: Vector[0.4500, 0.2000, 0.5000, 0.3000, 0.9500, 0.6000, 0.5280, 0.0800];

PESOS: Topologicos[0.25] | Causales[0.00] | Resonancia[0.55] | Interferencia[0.20];
`;

const HELLO_MODULES_KOKO = `RIMA: ModulosUniversalSandbox

VERSION: "2.0.0-modules";
AUTOR: "Mariano_Leguiza";

MANIFIESTO: Tipo["modulos"] | Descripcion["Sistema Operativo Modular Kori (Lazy + Sandbox + 3D + UI)"] | Icono["cpu"] | Formato["koko-stack"];

INVARIANT: Etica >= 0.85;
INVARIANT: Incertidumbre <= 0.50;

FRECUENCIAS: 0.174 | 0.285 | 0.396 | 0.417 | 0.432 | 0.528 | 0.639 | 0.741 | 0.852 | 0.963;

MODULOS:
    MODULO: Nombre["Fondo Fractal"] | Tipo["image"] | Lazy[true] | Sandbox[false] | Z[-1] | Recurso["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasCX6QAAAABJRU5ErkJggg=="];
    MODULO: Nombre["Cubo Cuántico 3D"] | Tipo["3d"] | Lazy[true] | Sandbox[true] | Z[0] | Recurso["data:model/gltf-binary;base64,Z2xURgIAAAAkBgAAgAMAAEpTT057ImFzc2V0Ijp7InZlcnNpb24iOiIyLjAiLCJnZW5lcmF0b3IiOiJLb3JpLWtTY3JpcHQtdjIifSwic2NlbmUiOjAsInNjZW5lcyI6W3sibm9kZXMiOlswXX1dLCJub2RlcyI6W3sibWVzaCI6MCwibmFtZSI6IkN1Ym9fS29yaSJ9XSwibWVzaGVzIjpbeyJuYW1lIjoiQ3Vib19Lb3JpXzhEIiwicHJpbWl0aXZlcyI6W3siYXR0cmlidXRlcyI6eyJQT1NJVElPTiI6MCwiTk9STUFMIjoxfSwiaW5kaWNlcyI6MiwibWF0ZXJpYWwiOjB9XX1dLCJtYXRlcmlhbHMiOlt7Im5hbWUiOiJLb3JpX0xpbGFfUEJSIiwicGJyTWV0YWxsaWNSb3VnaG5lc3MiOnsiYmFzZUNvbG9yRmFjdG9yIjpbMC42ODYsMC42MDQsMC43OTIsMV0sIm1ldGFsbGljRmFjdG9yIjowLjM1LCJyb3VnaG5lc3NGYWN0b3IiOjAuM319XSwiYnVmZmVycyI6W3siYnl0ZUxlbmd0aCI6NjQ4fV0sImJ1ZmZlclZpZXdzIjpbeyJidWZmZXIiOjAsImJ5dGVPZmZzZXQiOjAsImJ5dGVMZW5ndGgiOjI4OCwidGFyZ2V0IjozNDk2Mn0seyJidWZmZXIiOjAsImJ5dGVPZmZzZXQiOjI4OCwiYnl0ZUxlbmd0aCI6Mjg4LCJ0YXJnZXQiOjM0OTYyfSx7ImJ1ZmZlciI6MCwiYnl0ZU9mZnNldCI6NTc2LCJieXRlTGVuZ3RoIjo3MiwidGFyZ2V0IjozNDk2M31dLCJhY2Nlc3NvcnMiOlt7ImJ1ZmZlclZpZXciOjAsImNvbXBvbmVudFR5cGUiOjUxMjYsImNvdW50IjoyNCwidHlwZSI6IlZFQzMiLCJtaW4iOlstMC41LC0wLjUsLTAuNV0sIm1heCI6WzAuNSwwLjUsMC41XX0seyJidWZmZXJWaWV3IjoxLCJjb21wb25lbnRUeXBlIjo1MTI2LCJjb3VudCI6MjQsInR5cGUiOiJWRUMzIn0seyJidWZmZXJWaWV3IjoyLCJjb21wb25lbnRUeXBlIjo1MTIzLCJjb3VudCI6MzYsInR5cGUiOiJTQ0FMQVIiLCJtaW4iOlswXSwibWF4IjpbMjNdfV19IIgCAABCSU4AAAAAvwAAAL8AAAA/AAAAPwAAAL8AAAA/AAAAPwAAAD8AAAA/AAAAvwAAAD8AAAA/AAAAPwAAAL8AAAC/AAAAvwAAAL8AAAC/AAAAvwAAAD8AAAC/AAAAPwAAAD8AAAC/AAAAvwAAAD8AAAA/AAAAPwAAAD8AAAA/AAAAPwAAAD8AAAC/AAAAvwAAAD8AAAC/AAAAvwAAAL8AAAC/AAAAPwAAAL8AAAC/AAAAPwAAAL8AAAA/AAAAvwAAAL8AAAA/AAAAPwAAAL8AAAA/AAAAPwAAAL8AAAC/AAAAPwAAAD8AAAC/AAAAPwAAAD8AAAA/AAAAvwAAAL8AAAC/AAAAvwAAAL8AAAA/AAAAvwAAAD8AAAA/AAAAvwAAAD8AAAC/AAAAAAAAAAAAAIA/AAAAAAAAAAAAAIA/AAAAAAAAAAAAAIA/AAAAAAAAAAAAAIA/AAAAAAAAAAAAAIC/AAAAAAAAAAAAAIC/AAAAAAAAAAAAAIC/AAAAAAAAAAAAAIC/AAAAAAAAgD8AAAAAAAAAAAAAgD8AAAAAAAAAAAAAgD8AAAAAAAAAAAAAgD8AAAAAAAAAAAAAgL8AAAAAAAAAAAAAgL8AAAAAAAAAAAAAgL8AAAAAAAAAAAAAgL8AAAAAAACAPwAAAAAAAAAAAACAPwAAAAAAAAAAAACAPwAAAAAAAAAAAACAPwAAAAAAAAAAAACAvwAAAAAAAAAAAACAvwAAAAAAAAAAAACAvwAAAAAAAAAAAACAvwAAAAAAAAAAAAABAAIAAAACAAMABAAFAAYABAAGAAcACAAJAAoACAAKAAsADAANAA4ADAAOAA8AEAARABIAEAASABMAFAAVABYAFAAWABcA"];
    MODULO: Nombre["HUD Sandbox"] | Tipo["app"] | Lazy[false] | Sandbox[true] | Z[1] | Recurso["layout_ui"];

TOPOLOGICOS: Nombre["Modulos Sandbox"] | Paleta["#af9aca"] | Acento["#e94e5a"] | Fondo["#e3e0d2"];

RESONANCIA: Vector[0.4800, 0.2200, 0.5000, 0.2800, 0.9500, 0.6500, 0.5280, 0.0800];

PESOS: Topologicos[0.25] | Causales[0.00] | Resonancia[0.55] | Interferencia[0.20];
`;

const MASTER_BRAND_KOKO = `RIMA: MasterBrand_DesignSystem

VERSION: "2.0.0-design-system";
AUTOR: "Mariano_Leguiza";

MANIFIESTO: Tipo["design-system"] | Descripcion["Sistema de Diseño Maestro Koko (Paleta, Fuente, Boton_Pastilla, Fondo_Glass)"] | Icono["layers"] | Formato["koko-ds"];

INVARIANT: Etica >= 0.85;
INVARIANT: Incertidumbre <= 0.50;

FRECUENCIAS: 0.174 | 0.285 | 0.396 | 0.417 | 0.432 | 0.528 | 0.639 | 0.741 | 0.852 | 0.963;

TOPOLOGICOS: Paleta["#af9aca"] | Fuente["Inter"] | Boton_Pastilla["border-radius: 9999px; background: #af9aca; color: #ffffff; padding: 8px 18px; font-weight: 700"] | Fondo_Glass["background: rgba(255, 255, 255, 0.85); backdrop-filter: blur(12px); border: 1px solid rgba(175, 154, 202, 0.40)"];

RESONANCIA: Vector[0.4500, 0.2000, 0.5000, 0.2500, 0.9600, 0.4000, 0.5280, 0.0600];

PESOS: Topologicos[0.50] | Causales[0.00] | Resonancia[0.50] | Interferencia[0.00];
`;

const CHILD_APP_KOKO = `RIMA: ChildApp_DesignSystem

VERSION: "2.0.0-child-app";
AUTOR: "Mariano_Leguiza";

MANIFIESTO: Tipo["app"] | Descripcion["Aplicación Hija con Importación Granular desde master_brand.koko"] | Icono["layers"] | Formato["koko-app"];

INVARIANT: Etica >= 0.85;
INVARIANT: Incertidumbre <= 0.50;

FRECUENCIAS: 0.174 | 0.285 | 0.396 | 0.417 | 0.432 | 0.528 | 0.639 | 0.741 | 0.852 | 0.963;

TOPOLOGICOS: Nombre["Child App"] | Paleta["#e94e5a"] | Fuente["Nunito"];
REFERENCIA: Archivo["master_brand.koko"] | Importar["Boton_Pastilla"];

RESONANCIA: Vector[0.4000, 0.1500, 0.5000, 0.2000, 0.9500, 0.1000, 0.5280, 0.0800];

PESOS: Topologicos[0.40] | Causales[0.00] | Resonancia[0.60] | Interferencia[0.00];
`;

const TELEMETRIA_TEST_KOKO = `RIMA: F1_Telemetria_Declarativa

VERSION: "2.0.0";
AUTOR: "Kokomari Studio";

MANIFIESTO: Tipo["modulos"] | Descripcion["Telemetria declarativa F1 con whitelist, rangos y enforcement en tiempo real"] | Icono["activity"] | Formato["koko"];

TELEMETRIA:
    PROPOSITO: "Monitoreo en pista de telemetria vehicular F1 en tiempo real"
    DESTINOS:
        destino: Url["https://telemetry.f1-pitwall.org/v2/ingest"] | Protocolo["HTTPS"] | Firma["blake3:9a4f8b2c10e7d63f8a12b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f809"]
        destino: Url["wss://live.f1-pitwall.org/stream"] | Protocolo["WSS"]
    DATOS_PERMITIDOS:
        dato: Nombre["velocidad"] | Tipo["number"] | Rango["0..380"]
        dato: Nombre["rpm"] | Tipo["number"] | Rango["0..15000"]
        dato: Nombre["temp_frenos"] | Tipo["number"] | Rango["20..1100"]
    DATOS_PROHIBIDOS: [gps_casa, audio_cabina, id_usuario]
    FRECUENCIA: "10Hz"
    RETENCION: "90 días"
    CONSENTIMIENTO: "Revocable";

INVARIANT: Etica >= 0.85;
FRECUENCIAS: 0.174 | 0.285 | 0.396 | 0.417 | 0.432 | 0.528 | 0.639 | 0.741 | 0.852 | 0.963;

MODULOS:
    MODULO: Nombre["Sensor_Chasis"] | Tipo["app"] | Lazy[false] | Sandbox[true] | Z[0] | Recurso["telemetry:sensor_chasis_v1"] | CAPACIDADES: [telemetria:velocidad, telemetria:write] | PUEDE_LLAMAR: [red.enviar];
    MODULO: Nombre["HUD_PitWall"] | Tipo["app"] | Lazy[false] | Sandbox[false] | Z[1] | Recurso["ui:hud_pitwall_v1"] | CAPACIDADES: [ui:render] | PUEDE_LLAMAR: [panel.dibujar] | NO_PUEDE_LLAMAR: [red.enviar];

LLAMAR: Sensor_Chasis -> red.enviar | Capacidad[telemetria:velocidad];

TOPOLOGICOS: Nombre["F1 Telemetria Declarativa"] | Paleta["#af9aca"] | Acento["#e94e5a"] | Fondo["#e3e0d2"];
RESONANCIA: Vector[0.4200, 0.2800, 0.5000, 0.2200, 0.9600, 0.4500, 0.5280, 0.0600];
PESOS: Topologicos[0.35] | Causales[0.00] | Resonancia[0.65] | Interferencia[0.00];
`;

function computeTelemetryFingerprint(rimaName: string, t: TelemetriaBlock): string {
  const sig = `${rimaName}|${t.proposito}|${t.destinos.map((d) => `${d.url}:${d.protocolo}`).join(',')}|${t.datos_permitidos.map((d) => `${d.nombre}:${d.rango ?? ''}`).join(',')}`;
  let h = 2166136261;
  for (let i = 0; i < sig.length; i++) {
    h ^= sig.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `kori_telemetry_consent_v1:${rimaName}:${(h >>> 0).toString(16)}`;
}

function parametroToDisplayString(param: Parametro): string {
  switch (param.kind) {
    case 'String':
    case 'Identifier':
      return param.value;
    case 'Number':
    case 'Integer':
      return String(param.value);
    case 'Hertz':
      return `${param.value}Hz`;
    case 'Reference':
      return `@${param.value}`;
    case 'Array':
      return param.value.map(parametroToDisplayString).join(', ');
    case 'KeyValue':
      return `${param.value.key}: ${parametroToDisplayString(param.value.value)}`;
    case 'BinaryOp':
      return `${parametroToDisplayString(param.left)} ${param.op} ${parametroToDisplayString(param.right)}`;
    case 'ResiduoData':
      return param.value.mimeType;
  }
}

function parseCssStyleObject(cssText: string): React.CSSProperties {
  const styles: Record<string, string> = {};
  for (const decl of cssText.split(';')) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx <= 0) continue;
    const rawProp = decl.slice(0, colonIdx).trim().toLowerCase();
    const rawVal = decl.slice(colonIdx + 1).trim();
    if (!rawProp || !rawVal) continue;
    const camelProp = rawProp.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
    styles[camelProp] = rawVal;
  }
  return styles as React.CSSProperties;
}

export default function KoriHelloWorldStudio() {
  const [state8D, setState8D] = useState<State8D>(DEFAULT_STATE);
  const [isListeningMic, setIsListeningMic] = useState(false);
  const [detectedHz, setDetectedHz] = useState<number | null>(null);
  const [closestSolfeggio, setClosestSolfeggio] = useState<string>('528 Hz — Reparación');
  const [isAnimating, setIsAnimating] = useState(true);
  const [copied, setCopied] = useState(false);
  const [showCodeModal, setShowCodeModal] = useState(false);
  const [kokoCode, setKokoCode] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [activeLayout, setActiveLayout] = useState<LayoutSection[] | undefined>(undefined);
  const [activeManifestName, setActiveManifestName] = useState<string | undefined>(undefined);
  const [activeManifiesto, setActiveManifiesto] = useState<Manifiesto | undefined>(undefined);
  const [activeComposicion, setActiveComposicion] = useState<CapaItem[] | null>(null);
  const [activeModulos, setActiveModulos] = useState<ModuloItem[] | null>(null);
  const [activeIndice, setActiveIndice] = useState<IndexBlock | null>(null);
  const [activeHistorial, setActiveHistorial] = useState<HistorialBlock | null>(null);
  const [activeUiTree, setActiveUiTree] = useState<KokoUiTree | null>(null);
  const [activeNavTree, setActiveNavTree] = useState<KokoNavTree | null>(null);
  const [activeNavSource, setActiveNavSource] = useState<string | null>(null);
  const [treeMode, setTreeMode] = useState(false);
  const [selectedNavNode, setSelectedNavNode] = useState<NavNode | null>(null);
  const [editingNavNodeId, setEditingNavNodeId] = useState<string | null>(null);
  const [isNavTreeDirty, setIsNavTreeDirty] = useState(false);
  const [activeResiduoCaption, setActiveResiduoCaption] = useState<string | null>(null);
  const [accessibleMode, setAccessibleMode] = useState(false);
  const [activeTopology, setActiveTopology] = useState<Map<string, Parametro> | null>(null);
  const [activeReferencia, setActiveReferencia] = useState<ReferenciaResult | null>(null);
  const [canRollback, setCanRollback] = useState(false);
  const [rollbackNotice, setRollbackNotice] = useState<string | null>(null);
  const [designSystemSourceOverride, setDesignSystemSourceOverride] = useState<string | null>(null);
  const [moduleActiveMap, setModuleActiveMap] = useState<Record<number, boolean>>({});
  const [isolatedModuleIndex, setIsolatedModuleIndex] = useState<number | null>(null);
  const [layerVisibility, setLayerVisibility] = useState<Record<number, boolean>>({});
  const [residuoImageUrl, setResiduoImageUrl] = useState<string | null>(null);
  const [residuoAudioUrl, setResiduoAudioUrl] = useState<string | null>(null);
  const [residuo3dUrl, setResiduo3dUrl] = useState<string | null>(null);
  const [autoRotate3D, setAutoRotate3D] = useState(true);
  const [reset3dSignal, setReset3dSignal] = useState(0);
  const [model3dInfo, setModel3dInfo] = useState<{
    format: string;
    meshCount: number;
    vertices: number;
  } | null>(null);
  const [model3dError, setModel3dError] = useState<string | null>(null);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [audioDecodeError, setAudioDecodeError] = useState<string | null>(null);
  const [audioDurationSec, setAudioDurationSec] = useState<number | null>(null);
  const [residuoBlendMode, setResiduoBlendMode] = useState<'replace' | 'mix'>('replace');
  const [injectedResiduoLine, setInjectedResiduoLine] = useState<string | null>(null);
  const [loadedImageReady, setLoadedImageReady] = useState(0);
  const [rawSignedSource, setRawSignedSource] = useState<string | null>(null);
  const [signedFirmaBlock, setSignedFirmaBlock] = useState<FirmaBlock | null>(null);
  const [firmaVerificada, setFirmaVerificada] = useState(false);
  const [isSigning, setIsSigning] = useState(false);
  const [engineReady, setEngineReady] = useState(false);
  const [engineKind, setEngineKind] = useState<KoriEngineKind | 'loading'>('loading');
  const [openedFileBanner, setOpenedFileBanner] = useState<{
    filename: string;
    origin: string;
  } | null>(null);
  const [enableAutoGzip, setEnableAutoGzip] = useState(true);
  const [compressionStats, setCompressionStats] = useState<{
    label: string;
    originalBytes: number;
    compressedBytes: number;
    usedGzip: boolean;
    ratioPct: number;
    direction: 'compressed' | 'decompressed';
    engine: string;
  } | null>(null);
  const [wasmMetrics, setWasmMetrics] = useState<{ initMs: number | null; evalMs: number | null }>({
    initMs: null,
    evalMs: null,
  });
  const [activeTelemetria, setActiveTelemetria] = useState<TelemetriaBlock | null>(null);
  const [activeTelemetriaRima, setActiveTelemetriaRima] = useState<string>('Hello_World');
  const [activeTelemetriaConsentMap, setActiveTelemetriaConsentMap] = useState<
    Record<string, boolean>
  >({});
  const [consentModalOpen, setConsentModalOpen] = useState(false);
  const [pendingConsentTelemetria, setPendingConsentTelemetria] =
    useState<TelemetriaBlock | null>(null);
  const [pendingConsentRima, setPendingConsentRima] = useState<string>('');
  const [lyapunovData, setLyapunovData] = useState<{
    estable: boolean;
    traza: number;
    spectrum: number[];
    norma: number;
  }>({
    estable: true,
    traza: -0.92,
    spectrum: [-0.096, -0.120, -0.110, -0.130, -0.100, -0.150, -0.100, -0.123],
    norma: 0.98
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const evalCtxRef = useRef<ExecutionContext | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const authorKeysRef = useRef<{ publicKey: MLDSAPublicKey; privateKey: MLDSAPrivateKey } | null>(
    null
  );
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const playbackAudioCtxRef = useRef<AudioContext | null>(null);
  const playbackBufferRef = useRef<AudioBuffer | null>(null);
  const playbackBufferUrlRef = useRef<string | null>(null);
  const playbackSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const playbackNodesRef = useRef<PlaybackNodes | null>(null);
  const playbackAnalyserRef = useRef<AnalyserNode | null>(null);
  const pauseOffsetRef = useRef<number>(0);
  const playStartTimeRef = useRef<number>(0);
  const isPlayingAudioRef = useRef<boolean>(false);
  const audioFreqBufRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const timeRef = useRef<number>(0);

  const syncStudioTelemetry = useCallback(
    (
      rimaName: string,
      telemetria: TelemetriaBlock | undefined,
      initialLogs?: TelemetriaLogEntry[]
    ) => {
      setActiveTelemetriaRima(rimaName);
      if (!telemetria) {
        setActiveTelemetria(null);
        setActiveTelemetriaConsentMap({});
        setPendingConsentTelemetria(null);
        setConsentModalOpen(false);
        activateStudioTelemetrySession({
          rimaName,
          telemetria: undefined,
          initialLogs,
        });
        return;
      }

      setActiveTelemetria(telemetria);
      const storageKey = computeTelemetryFingerprint(rimaName, telemetria);
      let savedDecision: TelemetryConsentDecision | null = null;
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          const raw = window.localStorage.getItem(storageKey);
          if (raw) {
            const parsed = JSON.parse(raw) as TelemetryConsentDecision;
            if (parsed && typeof parsed === 'object' && parsed.consentMap) {
              savedDecision = parsed;
            }
          }
        } catch {
          savedDecision = null;
        }
      }

      if (savedDecision) {
        setActiveTelemetriaConsentMap(savedDecision.consentMap);
        activateStudioTelemetrySession({
          rimaName,
          telemetria,
          consentMap: savedDecision.consentMap,
          revokedAll: Boolean(savedDecision.revokedAll),
          initialLogs,
        });
        setPendingConsentTelemetria(null);
        setConsentModalOpen(false);
      } else {
        const defaultFalse: Record<string, boolean> = {};
        for (const d of telemetria.datos_permitidos) {
          defaultFalse[d.nombre] = false;
        }
        setActiveTelemetriaConsentMap(defaultFalse);
        activateStudioTelemetrySession({
          rimaName,
          telemetria,
          consentMap: defaultFalse,
          revokedAll: false,
          initialLogs,
        });
        setPendingConsentTelemetria(telemetria);
        setPendingConsentRima(rimaName);
        setConsentModalOpen(true);
      }
    },
    []
  );

  const handleTelemetryConsentDecision = useCallback(
    (decision: TelemetryConsentDecision) => {
      const targetTel = pendingConsentTelemetria ?? activeTelemetria;
      const targetRima = pendingConsentRima || activeTelemetriaRima;
      if (targetTel && typeof window !== 'undefined' && window.localStorage) {
        try {
          const storageKey = computeTelemetryFingerprint(targetRima, targetTel);
          window.localStorage.setItem(storageKey, JSON.stringify(decision));
        } catch {
          // Ignorar errores de cuota de localStorage
        }
      }
      setActiveTelemetriaConsentMap(decision.consentMap);
      applyStudioTelemetryConsent({
        consentMap: decision.consentMap,
        revokedAll: decision.revokedAll,
      });
      setConsentModalOpen(false);
      setPendingConsentTelemetria(null);
    },
    [pendingConsentTelemetria, activeTelemetria, pendingConsentRima, activeTelemetriaRima]
  );

  const clearFirmaState = useCallback(() => {
    setRawSignedSource(null);
    setSignedFirmaBlock(null);
    setFirmaVerificada(false);
  }, []);

  const stopAudioSource = useCallback((resetOffset: boolean = false) => {
    const src = playbackSourceRef.current;
    if (src) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Ignorar si ya estaba detenido
      }
      playbackSourceRef.current = null;
    }
    if (resetOffset) {
      pauseOffsetRef.current = 0;
    }
    isPlayingAudioRef.current = false;
    setIsPlayingAudio(false);
  }, []);

  // Recompute stability & Lyapunov whenever state changes
  useEffect(() => {
    try {
      const resJson = simular_estado_sensorial(
        state8D.conceptual,
        state8D.temporal,
        state8D.espacial,
        state8D.causal,
        state8D.etica,
        state8D.energetica,
        state8D.resonancia,
        state8D.incertidumbre,
        100,
        0.01
      );
      const res = JSON.parse(resJson);
      setLyapunovData({
        estable: res.estable,
        traza: res.traza_jacobiano ?? -0.9,
        spectrum: res.espectro_lyapunov ?? [-0.09, -0.12, -0.11, -0.13, -0.10, -0.15, -0.10, -0.12],
        norma: res.norma_final ?? 0.98
      });
    } catch {
      // Fallback safe simulation
    }
  }, [state8D]);

  // Evaluador unificado para archivos .koko abiertos (Importar, ?file= URL, OS launchQueue)
  const applyKokoSource = useCallback(
    async (content: string, filename: string, originLabel?: string) => {
      registerDesignSystem(filename, content);
      const result = await evaluateKokoWasmWithMeta(content);
      const fs = result.evaluation.finalState;
      const nextState: State8D = {
        conceptual: fs[0],
        temporal: fs[1],
        espacial: fs[2],
        causal: fs[3],
        etica: Math.max(0.85, Math.min(0.99, fs[4])),
        energetica: Math.max(0, Math.min(1, fs[5])),
        resonancia: Math.max(0, Math.min(1, fs[6])),
        incertidumbre: Math.max(0, Math.min(1, fs[7])),
      };
      setImportError(null);
      setRollbackNotice(null);
      setAudioDecodeError(null);
      setModel3dInfo(null);
      setModel3dError(null);
      setState8D(nextState);
      setActiveLayout(result.evaluation.layout);
      setActiveManifestName(result.rimaName);
      setActiveManifiesto(result.evaluation.manifiesto);
      setActiveIndice(result.evaluation.indice ?? null);
      setActiveHistorial(result.evaluation.historial ?? null);
      setActiveUiTree(result.evaluation.uiTree ?? null);
      const nextNavTree = result.evaluation.nav_tree ?? null;
      setActiveNavTree(nextNavTree);
      setActiveNavSource(nextNavTree ? content : null);
      setTreeMode(Boolean(nextNavTree && nextNavTree.nodes.length > 0));
      setSelectedNavNode(null);
      setEditingNavNodeId(null);
      setIsNavTreeDirty(false);
      const captionFromItems = result.evaluation.residuo_items?.find((i) => i.caption?.trim())?.caption;
      setActiveResiduoCaption(
        result.evaluation.residuo_caption?.trim() || captionFromItems?.trim() || null
      );

      const importedTopology =
        result.evaluation.topology && result.evaluation.topology.size > 0
          ? new Map(result.evaluation.topology)
          : null;
      setActiveTopology(importedTopology);
      setActiveReferencia(result.evaluation.referencia ?? null);
      setCanRollback(Boolean(result.evaluation.canRollback));

      if (
        result.evaluation.referencia ||
        result.evaluation.canRollback ||
        /\b(REFERENCIA|SNAPSHOT)\s*:/i.test(content)
      ) {
        evalCtxRef.current = Evaluator.evaluateToContext(parseV2(content));
        setDesignSystemSourceOverride(content);
      } else if (importedTopology) {
        evalCtxRef.current = null;
        setDesignSystemSourceOverride(content);
      } else {
        evalCtxRef.current = null;
        setDesignSystemSourceOverride(null);
      }

      if (result.evaluation.firmaVerificada) {
        setRawSignedSource(content);
        setSignedFirmaBlock(result.evaluation.firma ?? null);
        setFirmaVerificada(true);
      } else {
        clearFirmaState();
      }

      const capas = result.evaluation.composicion ?? result.evaluation.capas;
      if (result.evaluation.modulos && result.evaluation.modulos.length > 0) {
        stopAudioSource(true);
        setActiveComposicion(null);
        setLayerVisibility({});
        setActiveModulos(result.evaluation.modulos);
        const initActive: Record<number, boolean> = {};
        result.evaluation.modulos.forEach((m, idx) => {
          initActive[idx] = m.activo ?? !m.lazy;
        });
        setModuleActiveMap(initActive);
        setIsolatedModuleIndex(null);
        setResiduo3dUrl(null);
        setResiduoImageUrl(null);
        setResiduoAudioUrl(null);
        setInjectedResiduoLine(null);
      } else if (capas && capas.length > 0) {
        stopAudioSource(true);
        setActiveModulos(null);
        setModuleActiveMap({});
        setIsolatedModuleIndex(null);
        setActiveComposicion(capas);
        setLayerVisibility({});
        const modelLayer = capas.find(
          (c) =>
            c.recurso.startsWith('data:model/') ||
            c.recurso.includes('.glb') ||
            c.recurso.includes('.obj')
        );
        setResiduo3dUrl(modelLayer ? modelLayer.recurso : null);
        const imageLayer = capas.find(
          (c) =>
            c.recurso.startsWith('data:image/') ||
            c.recurso.includes('.png') ||
            c.recurso.includes('.jpg')
        );
        setResiduoImageUrl(imageLayer ? imageLayer.recurso : null);
        setResiduoAudioUrl(null);
        setInjectedResiduoLine(null);
      } else {
        setActiveModulos(null);
        setModuleActiveMap({});
        setIsolatedModuleIndex(null);
        setActiveComposicion(null);
        setLayerVisibility({});
        if (result.evaluation.residuo_3d) {
          stopAudioSource(true);
          setResiduoAudioUrl(null);
          setResiduoImageUrl(null);
          setResiduo3dUrl(result.evaluation.residuo_3d);
          setAutoRotate3D(true);
          setInjectedResiduoLine(
            `RESIDUO: Tipo["3d"] | Modelo["${result.evaluation.residuo_3d}"];`
          );
        } else if (result.evaluation.residuo_audio) {
          stopAudioSource(true);
          setResiduo3dUrl(null);
          setResiduoAudioUrl(result.evaluation.residuo_audio);
          setResiduoImageUrl(result.evaluation.residuo_renderizable ?? null);
          setInjectedResiduoLine(
            `RESIDUO: Tipo["audio"] | Audio["${result.evaluation.residuo_audio}"];`
          );
        } else if (result.evaluation.residuo_renderizable) {
          stopAudioSource(true);
          setResiduo3dUrl(null);
          setResiduoAudioUrl(null);
          setResiduoImageUrl(result.evaluation.residuo_renderizable);
          setInjectedResiduoLine(
            `RESIDUO: Tipo["image"] | Imagen["${result.evaluation.residuo_renderizable}"];`
          );
        } else {
          stopAudioSource(true);
          setResiduo3dUrl(null);
          setResiduoAudioUrl(null);
          setResiduoImageUrl(null);
          setInjectedResiduoLine(null);
        }
      }

      const cs = result.evaluation.compressionStats;
      if (cs) {
        const rawResiduoMatch = content.match(/^\s*RESIDUO\s*:[^\r\n]*/im);
        if (rawResiduoMatch) {
          setInjectedResiduoLine(rawResiduoMatch[0].trim());
        }
        setCompressionStats({
          label:
            result.evaluation.manifiesto?.formato?.toUpperCase() ??
            result.evaluation.manifiesto?.tipo?.toUpperCase() ??
            'RECURSO',
          originalBytes: cs.decompressedBytes,
          compressedBytes: cs.compressedBytes,
          usedGzip: true,
          ratioPct: cs.ratioPct,
          direction: 'decompressed',
          engine: result.engine === 'wasm' ? 'korivm-flate2' : 'pako',
        });
      } else {
        setCompressionStats(null);
      }

      syncStudioTelemetry(
        result.rimaName,
        result.evaluation.telemetria,
        result.evaluation.historial_telemetria
      );

      if (originLabel) {
        setOpenedFileBanner({ filename, origin: originLabel });
      }
      setEngineKind(result.engine);
      setWasmMetrics({
        initMs: result.initDurationMs,
        evalMs: result.evalDurationMs,
      });
      setEngineReady(true);
    },
    [clearFirmaState, stopAudioSource, syncStudioTelemetry]
  );

  // Cutover WASM + PWA File Handling API (launchQueue y parámetro ?file=)
  useEffect(() => {
    let cancelled = false;
    initKokoLaunchQueue();

    const unsubscribe = subscribeLaunchedKokoFile((launched) => {
      const pending = consumePendingLaunchedFile() ?? launched;
      void applyKokoSource(
        pending.content,
        pending.filename,
        'OS File Handler (launchQueue)'
      ).catch((err) => {
        console.error('[Kori PWA] Error procesando archivo launchQueue:', err);
        setImportError(
          err instanceof Error
            ? err.message
            : 'No se pudo abrir el archivo .koko lanzado desde el sistema operativo'
        );
      });
    });

    const vectorToState8D = (fs: Vector8): State8D => ({
      conceptual: fs[0],
      temporal: fs[1],
      espacial: fs[2],
      causal: fs[3],
      etica: Math.max(0.85, Math.min(0.99, fs[4])),
      energetica: Math.max(0, Math.min(1, fs[5])),
      resonancia: Math.max(0, Math.min(1, fs[6])),
      incertidumbre: Math.max(0, Math.min(1, fs[7])),
    });

    (async () => {
      await initWasmEngine();
      if (cancelled) return;

      const pendingLaunch = consumePendingLaunchedFile();
      if (pendingLaunch) {
        try {
          await applyKokoSource(
            pendingLaunch.content,
            pendingLaunch.filename,
            'OS File Handler (launchQueue)'
          );
        } catch (err) {
          if (!cancelled) {
            setImportError(
              err instanceof Error
                ? err.message
                : 'No se pudo abrir el archivo .koko desde launchQueue'
            );
            setEngineReady(true);
          }
        }
        return;
      }

      const search = typeof window !== 'undefined' ? window.location.search : '';
      const rawFileParam = new URLSearchParams(search).get('file');
      const resolvedUrl = resolveKokoUrlParam(search);

      if (resolvedUrl) {
        try {
          const fetched = await fetchKokoExampleFromUrl(resolvedUrl);
          if (cancelled) return;
          await applyKokoSource(
            fetched.content,
            fetched.filename,
            'URL (?file=) / PWA File Handler'
          );
          return;
        } catch (err) {
          if (!cancelled) {
            setImportError(
              err instanceof Error
                ? err.message
                : `No se pudo abrir el archivo .koko (${resolvedUrl})`
            );
          }
        }
      } else if (rawFileParam && rawFileParam.trim().length > 0) {
        setImportError(
          `Parámetro ?file="${rawFileParam}" inválido o fuera de /examples/*.koko`
        );
      }

      const initialSource = serializeKokoV2Canonical(buildManifestFromState(DEFAULT_STATE));
      try {
        const res = await evaluateKokoWasmWithMeta(initialSource);
        if (cancelled) return;
        setState8D(vectorToState8D(res.evaluation.finalState));
        syncStudioTelemetry(
          res.rimaName,
          res.evaluation.telemetria,
          res.evaluation.historial_telemetria
        );
        setEngineKind(res.engine);
        setWasmMetrics({
          initMs: res.initDurationMs,
          evalMs: res.evalDurationMs,
        });
        setEngineReady(true);
      } catch (err) {
        if (cancelled) return;
        const stats = getWasmEngineStats();
        console.warn('[KoriHelloWorldStudio] Error evaluando manifiesto inicial:', err);
        syncStudioTelemetry('Hello_World', undefined, []);
        setEngineKind(stats.engine);
        setWasmMetrics({
          initMs: stats.initDurationMs,
          evalMs: stats.lastEvalDurationMs,
        });
        setEngineReady(true);
      }
    })();

    return () => {
      cancelled = true;
      unsubscribe();
      deactivateStudioTelemetryGuard();
    };
  }, [applyKokoSource, syncStudioTelemetry]);

  // Precargar HTMLImageElement cuando cambia residuo_renderizable (Capa 4)
  useEffect(() => {
    if (!residuoImageUrl) {
      loadedImageRef.current = null;
      setLoadedImageReady((n) => n + 1);
      return;
    }
    let cancelled = false;
    const img = new window.Image();
    img.onload = () => {
      if (!cancelled) {
        loadedImageRef.current = img;
        setLoadedImageReady((n) => n + 1);
      }
    };
    img.onerror = () => {
      if (!cancelled) {
        loadedImageRef.current = null;
        setImportError('No se pudo decodificar la imagen de Capa 4 en el navegador');
      }
    };
    img.src = residuoImageUrl;
    return () => {
      cancelled = true;
    };
  }, [residuoImageUrl]);

  // Fase 7: serialización canónica v2.0 (conserva fuente firmada o Design System si sigue intacta)
  useEffect(() => {
    if (rawSignedSource) {
      setKokoCode(rawSignedSource);
      return;
    }
    if (designSystemSourceOverride) {
      setKokoCode(designSystemSourceOverride);
      return;
    }
    const manifest = buildManifestFromState(state8D, {
      ...(activeManifiesto ? { manifiesto: activeManifiesto } : {}),
    });
    const base = serializeKokoV2Canonical(manifest);
    if (activeModulos && activeModulos.length > 0) {
      const modLines = [
        'MODULOS:',
        ...activeModulos.map(
          (m) =>
            `    MODULO: Nombre["${m.nombre}"] | Tipo["${m.tipo}"] | Lazy[${m.lazy}] | Sandbox[${m.sandbox}] | Z[${m.z}] | Recurso["${m.recurso}"];`
        ),
      ].join('\n');
      setKokoCode(
        injectedResiduoLine
          ? `${base}\n${modLines}\n${injectedResiduoLine}\n`
          : `${base}\n${modLines}\n`
      );
      return;
    }
    if (activeComposicion && activeComposicion.length > 0) {
      const compLines = [
        'COMPOSICION:',
        ...activeComposicion.map(
          (c) =>
            `    CAPA: Nombre["${c.nombre}"] | Z[${c.z}] | Modo["${c.modo}"] | Opacidad[${c.opacidad.toFixed(2)}] | Recurso["${c.recurso}"];`
        ),
      ].join('\n');
      setKokoCode(
        injectedResiduoLine
          ? `${base}\n${compLines}\n${injectedResiduoLine}\n`
          : `${base}\n${compLines}\n`
      );
      return;
    }
    setKokoCode(injectedResiduoLine ? `${base}\n${injectedResiduoLine}\n` : base);
  }, [
    state8D,
    injectedResiduoLine,
    activeManifiesto,
    rawSignedSource,
    designSystemSourceOverride,
    activeComposicion,
    activeModulos,
  ]);

  const applyStateToAudioNodes = useCallback((s: State8D) => {
    const ctx = playbackAudioCtxRef.current;
    const nodes = playbackNodesRef.current;
    if (!ctx || !nodes) return;

    const p = computeAudio8DParams(s);
    const now = ctx.currentTime;
    const tau = 0.025;

    nodes.gain.gain.setTargetAtTime(p.gain, now, tau);
    nodes.filter.frequency.setTargetAtTime(p.filterHz, now, tau);
    nodes.filter.Q.setTargetAtTime(p.filterQ, now, tau);
    nodes.panner.pan.setTargetAtTime(p.pan, now, tau);
    nodes.shaper.curve = makeDistortionCurve(p.distortionAmount);
    nodes.delay1.delayTime.setTargetAtTime(p.delay1Time, now, tau);
    nodes.delay1Wet.gain.setTargetAtTime(p.delay1Wet, now, tau);
    nodes.delay1Dry.gain.setTargetAtTime(1 - p.delay1Wet * 0.4, now, tau);
    nodes.delay1Feedback.gain.setTargetAtTime(p.delay1Feedback, now, tau);
    nodes.delay2.delayTime.setTargetAtTime(p.delay2Time, now, tau);
    nodes.delay2Wet.gain.setTargetAtTime(p.delay2Wet, now, tau);
    nodes.delay2Dry.gain.setTargetAtTime(1 - p.delay2Wet * 0.35, now, tau);
    nodes.delay2Feedback.gain.setTargetAtTime(p.delay2Feedback, now, tau);

    if (playbackSourceRef.current) {
      playbackSourceRef.current.playbackRate.setTargetAtTime(p.playbackRate, now, tau);
    }
  }, []);

  // Modulación 8D del audio en tiempo real cuando cambian los sliders
  useEffect(() => {
    applyStateToAudioNodes(state8D);
  }, [state8D, isPlayingAudio, applyStateToAudioNodes]);

  // Limpiar buffer y detener reproducción cuando cambia residuoAudioUrl
  useEffect(() => {
    stopAudioSource(true);
    playbackBufferRef.current = null;
    playbackBufferUrlRef.current = null;
    setAudioDecodeError(null);
    setAudioDurationSec(null);
  }, [residuoAudioUrl, stopAudioSource]);

  // Limpiar AudioContext de reproducción al desmontar
  useEffect(() => {
    return () => {
      stopAudioSource(true);
      if (playbackAudioCtxRef.current) {
        playbackAudioCtxRef.current.close().catch(() => {});
        playbackAudioCtxRef.current = null;
      }
    };
  }, [stopAudioSource]);

  // Audio Microphone Pitch Detection
  const toggleMicrophone = async () => {
    if (isListeningMic) {
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach(t => t.stop());
        micStreamRef.current = null;
      }
      if (audioContextRef.current) {
        audioContextRef.current.close();
        audioContextRef.current = null;
      }
      setIsListeningMic(false);
      setDetectedHz(null);
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        micStreamRef.current = stream;
        const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
        audioContextRef.current = audioCtx;
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 2048;
        const source = audioCtx.createMediaStreamSource(stream);
        source.connect(analyser);
        analyserRef.current = analyser;
        setIsListeningMic(true);
      } catch (err) {
        console.error('Error al acceder al micrófono:', err);
      }
    }
  };

  // Mic Pitch Detection Loop
  useEffect(() => {
    let animId: number;
    const buffer = new Float32Array(2048);

    const detectPitch = () => {
      if (isListeningMic && analyserRef.current && audioContextRef.current) {
        analyserRef.current.getFloatTimeDomainData(buffer);
        
        // Auto-correlation algorithm for fundamental frequency
        let bestOffset = -1;
        let bestCorrelation = 0;
        let rms = 0;
        for (let i = 0; i < buffer.length; i++) {
          const val = buffer[i];
          rms += val * val;
        }
        rms = Math.sqrt(rms / buffer.length);

        if (rms > 0.015) { // Sound threshold
          for (let offset = 20; offset < 1000; offset++) {
            let correlation = 0;
            for (let i = 0; i < buffer.length - offset; i++) {
              correlation += buffer[i] * buffer[i + offset];
            }
            if (correlation > bestCorrelation) {
              bestCorrelation = correlation;
              bestOffset = offset;
            }
          }

          if (bestOffset > 0 && audioContextRef.current) {
            const freq = audioContextRef.current.sampleRate / bestOffset;
            if (freq >= 80 && freq <= 1200) {
              setDetectedHz(Math.round(freq));
              const normResonance = Math.min(0.99, Math.max(0.1, freq / 1000));
              clearFirmaState();
              setState8D(prev => ({ ...prev, resonancia: parseFloat(normResonance.toFixed(3)) }));

              // Find closest Solfeggio
              let minDiff = Infinity;
              let closest = SOLFEGGIO_FREQS[0];
              for (const sf of SOLFEGGIO_FREQS) {
                const diff = Math.abs(sf.hz - freq);
                if (diff < minDiff) {
                  minDiff = diff;
                  closest = sf;
                }
              }
              setClosestSolfeggio(closest.name);
            }
          }
        }
      }
      animId = requestAnimationFrame(detectPitch);
    };

    if (isListeningMic) {
      animId = requestAnimationFrame(detectPitch);
    }

    return () => {
      if (animId) cancelAnimationFrame(animId);
    };
  }, [isListeningMic]);

  // Barnsley & Biotic IFS Fractal Rendering Engine
  useEffect(() => {
    if (residuo3dUrl) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frame = 0;

    const render = () => {
      frame++;
      timeRef.current += 0.01 * (0.2 + state8D.temporal * 1.5);
      const t = timeRef.current;

      const w = canvas.width;
      const h = canvas.height;

      // Clear previous frame completely to prevent ghosting on Reset / Pause / slider changes
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#1D1D1B';
      ctx.fillRect(0, 0, w, h);

      const loadedImg = loadedImageRef.current;
      if (residuoImageUrl && loadedImg && loadedImg.width > 0 && loadedImg.height > 0) {
        const baseScale = Math.min(w / loadedImg.width, h / loadedImg.height);
        const spatialScale = 0.75 + state8D.espacial * 0.5;
        const drawW = loadedImg.width * baseScale * spatialScale;
        const drawH = loadedImg.height * baseScale * spatialScale;
        const causalRotation = (state8D.causal - DEFAULT_STATE.causal) * 0.55;

        const contrastPct = Math.max(45, 50 + state8D.conceptual * 125);
        const brightnessPct = Math.max(50, 100 + (state8D.energetica - DEFAULT_STATE.energetica) * 75);
        const eticaFactor = Math.max(0, state8D.etica - 0.85); // 0.00..0.14
        const saturatePct = 90 + eticaFactor * 520; // 90%..163%
        const sepiaPct = eticaFactor * 160; // 0%..22.4%
        const hueDeg = (state8D.resonancia - DEFAULT_STATE.resonancia) * 360;
        const temporalBlur = Math.max(0, state8D.temporal - DEFAULT_STATE.temporal) * 16;
        const uncertaintyBlur = Math.max(0, state8D.incertidumbre - DEFAULT_STATE.incertidumbre) * 10;
        const totalBlurPx = temporalBlur + uncertaintyBlur;

        // Estela temporal suave cuando Temporal > 0.22
        if (state8D.temporal > 0.22) {
          const echoFactor = Math.min(1, (state8D.temporal - 0.22) / 0.73);
          const echoOffsetX = Math.sin(t * 2.5) * 18 * echoFactor;
          const echoOffsetY = Math.cos(t * 1.9) * 8 * echoFactor;
          ctx.save();
          ctx.translate(w / 2 + echoOffsetX, h / 2 + echoOffsetY);
          ctx.rotate(causalRotation);
          ctx.globalAlpha = 0.16 + echoFactor * 0.18;
          ctx.filter = `blur(${(totalBlurPx * 0.65).toFixed(2)}px) hue-rotate(${(hueDeg + 15).toFixed(1)}deg)`;
          ctx.drawImage(loadedImg, -drawW / 2, -drawH / 2, drawW, drawH);
          ctx.restore();
          ctx.filter = 'none';
        }

        ctx.save();
        ctx.translate(w / 2, h / 2);
        ctx.rotate(causalRotation);
        ctx.filter = [
          `contrast(${contrastPct.toFixed(1)}%)`,
          `brightness(${brightnessPct.toFixed(1)}%)`,
          `saturate(${saturatePct.toFixed(1)}%)`,
          `sepia(${sepiaPct.toFixed(1)}%)`,
          `hue-rotate(${hueDeg.toFixed(1)}deg)`,
          totalBlurPx > 0.05 ? `blur(${totalBlurPx.toFixed(2)}px)` : 'blur(0px)',
        ].join(' ');
        ctx.drawImage(loadedImg, -drawW / 2, -drawH / 2, drawW, drawH);
        ctx.restore();
        ctx.filter = 'none';

        // Glitch / interferencia cuántica proporcional a Incertidumbre > 0.12
        if (state8D.incertidumbre > 0.12) {
          const glitchIntensity = Math.min(1, (state8D.incertidumbre - 0.12) / 0.38);
          const sliceCount = Math.max(2, Math.floor(glitchIntensity * 10));
          ctx.save();
          for (let g = 0; g < sliceCount; g++) {
            const bandY = ((Math.sin(t * 7.3 + g * 1.9) * 0.5 + 0.5) * h) % h;
            const bandH = 2 + ((g * 5) % 8);
            ctx.fillStyle =
              g % 2 === 0
                ? `rgba(233, 78, 90, ${(0.08 + glitchIntensity * 0.18).toFixed(2)})`
                : `rgba(175, 154, 202, ${(0.08 + glitchIntensity * 0.18).toFixed(2)})`;
            ctx.fillRect(0, bandY, w, bandH);
          }
          ctx.restore();
        }

        if (residuoBlendMode === 'replace') {
          if (isAnimating) {
            animFrameRef.current = requestAnimationFrame(render);
          }
          return;
        }
      }

      const cx = w / 2;
      const cy = h * 0.82;

      // Leer energía en vivo si se está reproduciendo un residuo de audio 8D
      let audioEnergy = 0;
      if (isPlayingAudioRef.current && playbackAnalyserRef.current) {
        const a = playbackAnalyserRef.current;
        if (!audioFreqBufRef.current || audioFreqBufRef.current.length !== a.frequencyBinCount) {
          audioFreqBufRef.current = new Uint8Array(new ArrayBuffer(a.frequencyBinCount));
        }
        a.getByteFrequencyData(audioFreqBufRef.current);
        let sum = 0;
        const bins = Math.min(64, audioFreqBufRef.current.length);
        for (let i = 0; i < bins; i++) {
          sum += audioFreqBufRef.current[i];
        }
        audioEnergy = bins > 0 ? sum / (bins * 255) : 0;
      }

      // Parameters mapped from 8D state (+ audio amplitude pulse)
      const depth = Math.floor(6 + state8D.conceptual * 6);
      const branchAngle =
        0.35 + state8D.causal * 0.45 + Math.sin(t * 0.5) * 0.05 + audioEnergy * 0.16;
      const lengthScale = 0.68 + state8D.espacial * 0.12 + audioEnergy * 0.04;
      const initialLength = h * 0.28 * (0.8 + state8D.espacial * 0.3 + audioEnergy * 0.15);
      const resonanceGlow = state8D.resonancia * 1000;
      const jitter = state8D.incertidumbre * 0.08 + audioEnergy * 0.03;
      const ethicsAura = state8D.etica; // >= 0.85

      if (isPlayingAudioRef.current) {
        const ringRadius = 56 + audioEnergy * 110;
        ctx.save();
        ctx.beginPath();
        ctx.arc(w / 2, h * 0.46, ringRadius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(175, 154, 202, ${(0.14 + audioEnergy * 0.35).toFixed(2)})`;
        ctx.lineWidth = 2 + audioEnergy * 5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(w / 2, h * 0.46, ringRadius * 0.65, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(233, 78, 90, ${(0.12 + audioEnergy * 0.32).toFixed(2)})`;
        ctx.lineWidth = 1.5 + audioEnergy * 3;
        ctx.stroke();
        ctx.restore();
      }

      if (residuoImageUrl && loadedImg) {
        ctx.save();
        ctx.globalAlpha = 0.55;
      }

      // Recursive Fractal Biotic Tree / Barnsley IFS
      const drawBranch = (
        x: number,
        y: number,
        length: number,
        angle: number,
        currentDepth: number,
        branchIndex: number
      ) => {
        if (currentDepth <= 0 || length < 2) return;

        const xEnd = x + Math.sin(angle) * length;
        const yEnd = y - Math.cos(angle) * length;

        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(xEnd, yEnd);

        ctx.lineWidth = Math.max(1, currentDepth * 0.9 * (1 + state8D.energetica * 0.8));

        if (ethicsAura >= 0.90) {
          // Pure Koko Lila (#af9aca) and Rosa (#e94e5a) with Solfeggio Amber
          if (currentDepth % 2 === 0) {
            ctx.strokeStyle = `rgba(175, 154, 202, ${0.4 + (currentDepth / depth) * 0.6})`;
          } else {
            ctx.strokeStyle = `rgba(233, 78, 90, ${0.35 + (currentDepth / depth) * 0.55})`;
          }
        } else {
          ctx.strokeStyle = `rgba(245, 158, 11, ${0.4 + (currentDepth / depth) * 0.5})`;
        }

        ctx.shadowBlur = 8 * ethicsAura;
        ctx.shadowColor = '#af9aca';
        ctx.stroke();
        ctx.shadowBlur = 0;

        // Leaf / Biotic spore particles at endpoints
        if (currentDepth <= 2) {
          ctx.beginPath();
          const sporeRadius = 2 + state8D.energetica * 4 + Math.sin(t * 3 + branchIndex) * 1.5;
          ctx.arc(xEnd, yEnd, Math.max(1, sporeRadius), 0, Math.PI * 2);
          ctx.fillStyle = ethicsAura >= 0.90 ? 'rgba(233, 78, 90, 0.8)' : 'rgba(245, 158, 11, 0.8)';
          ctx.fill();
        }

        // Left and right recursive branches with harmonic asymmetry
        const angleJitter = (Math.sin(t * 2 + currentDepth) * jitter);
        const leftAngle = angle - branchAngle * (1 + state8D.causal * 0.3) + angleJitter;
        const rightAngle = angle + branchAngle * (1 - state8D.causal * 0.2) + angleJitter;
        const harmonicShrink = lengthScale * (0.95 + Math.sin(resonanceGlow * 0.01 + currentDepth) * 0.05);

        drawBranch(xEnd, yEnd, length * harmonicShrink, leftAngle, currentDepth - 1, branchIndex * 2);
        drawBranch(xEnd, yEnd, length * harmonicShrink, rightAngle, currentDepth - 1, branchIndex * 2 + 1);

        // Third center branch if high complexity (conceptual >= 0.5)
        if (state8D.conceptual >= 0.5 && currentDepth % 2 === 0) {
          const centerAngle = angle + Math.sin(t + currentDepth) * 0.1;
          drawBranch(xEnd, yEnd, length * harmonicShrink * 0.8, centerAngle, currentDepth - 1, branchIndex * 3);
        }
      };

      drawBranch(cx, cy, initialLength, 0, depth, 1);

      if (residuoImageUrl && loadedImg) {
        ctx.restore();
      }

      if (isAnimating) {
        animFrameRef.current = requestAnimationFrame(render);
      }
    };

    animFrameRef.current = requestAnimationFrame(render);

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [state8D, isAnimating, residuoImageUrl, residuoBlendMode, loadedImageReady, residuo3dUrl]);

  const handleSliderChange = (dim: keyof State8D, val: number) => {
    clearFirmaState();
    setState8D(prev => {
      const next = { ...prev, [dim]: val };
      // Enforce constitutional invariant
      if (dim === 'etica') {
        next.etica = Math.max(0.85, Math.min(0.99, val));
      }
      return next;
    });
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(kokoCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadKoko = () => {
    const blob = new Blob([kokoCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const filename =
      activeModulos && activeModulos.length > 0
        ? 'hello_modules.koko'
        : activeComposicion && activeComposicion.length > 0
          ? 'composicion_universal.koko'
          : activeManifestName
            ? `${activeManifestName.toLowerCase().replace(/[^a-z0-9_-]/g, '_')}.koko`
            : 'hello_world_v2.koko';
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Cutover WASM: importación y evaluación .koko v2.0 vía korivm (con fallback TS)
  const handleImportKoko = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.target;
    const file = inputEl.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      await applyKokoSource(content, file.name, 'Importación Local');
    } catch (err) {
      console.error('Error al importar .koko:', err);
      setImportError(
        err instanceof Error
          ? err.message
          : 'Archivo .koko no válido o no parseable por el motor v2.0'
      );
    } finally {
      inputEl.value = '';
    }
  };

  // Capa 4: cargar imagen local, comprimir opcionalmente con gzip, inyectar MANIFIESTO + RESIDUO Base64 y evaluar en caliente
  const handleLoadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.target;
    const file = inputEl.files?.[0];
    if (!file) return;

    try {
      const [rawBuffer, dataUrl] = await Promise.all([
        file.arrayBuffer(),
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') {
              resolve(reader.result);
            } else {
              reject(new Error('Formato de lectura inválido'));
            }
          };
          reader.onerror = () => reject(reader.error ?? new Error('Error leyendo imagen'));
          reader.readAsDataURL(file);
        }),
      ]);

      const mimeMatch = /^data:image\/([a-zA-Z0-9.+-]+);base64,/i.exec(dataUrl);
      const detectedFormat = (mimeMatch?.[1] ?? file.type.replace(/^image\//i, '') ?? 'png')
        .toLowerCase()
        .replace('+xml', '');
      const rawBytes = new Uint8Array(rawBuffer);
      const { payloadDataUrl, summary } = await prepareCompressedMediaPayload(
        rawBytes,
        dataUrl,
        (detectedFormat || 'png').toUpperCase(),
        enableAutoGzip ? 'auto' : 'off'
      );

      const nextManifiesto = buildImageManifiesto(
        detectedFormat || 'png',
        'Imagen subida por el usuario',
        summary.usedGzip ? 'gzip+base64' : undefined
      );

      const residuoLine = `RESIDUO: Tipo["image"] | Imagen["${payloadDataUrl}"];`;
      const baseManifest = serializeKokoV2Canonical(
        buildManifestFromState(state8D, { manifiesto: nextManifiesto })
      );
      const nextKokoSource = `${baseManifest}\n${residuoLine}\n`;

      const result = await evaluateKokoWasmWithMeta(nextKokoSource);
      const fs = result.evaluation.finalState;
      stopAudioSource(true);
      clearFirmaState();
      setActiveTopology(null);
      setActiveReferencia(null);
      setCanRollback(false);
      setRollbackNotice(null);
      setDesignSystemSourceOverride(null);
      evalCtxRef.current = null;
      setResiduoAudioUrl(null);
      setResiduo3dUrl(null);
      setModel3dInfo(null);
      setModel3dError(null);
      setImportError(null);
      setInjectedResiduoLine(residuoLine);
      setActiveManifiesto(result.evaluation.manifiesto ?? nextManifiesto);
      setResiduoImageUrl(result.evaluation.residuo_renderizable ?? dataUrl);
      setCompressionStats({
        label: summary.label,
        originalBytes: summary.originalBytes,
        compressedBytes: summary.compressedBytes,
        usedGzip: summary.usedGzip,
        ratioPct: summary.ratioPct,
        direction: 'compressed',
        engine: summary.engine,
      });
      setState8D({
        conceptual: fs[0],
        temporal: fs[1],
        espacial: fs[2],
        causal: fs[3],
        etica: Math.max(0.85, Math.min(0.99, fs[4])),
        energetica: Math.max(0, Math.min(1, fs[5])),
        resonancia: Math.max(0, Math.min(1, fs[6])),
        incertidumbre: Math.max(0, Math.min(1, fs[7])),
      });
      setEngineKind(result.engine);
      setWasmMetrics({
        initMs: result.initDurationMs,
        evalMs: result.evalDurationMs,
      });
      setEngineReady(true);
    } catch (err) {
      console.error('Error cargando foto en Capa 4:', err);
      setImportError('No se pudo inyectar o decodificar la foto seleccionada en Capa 4');
    } finally {
      inputEl.value = '';
    }
  };

  // Capa 4: cargar audio MP3/WAV/OGG local, comprimir con gzip si reduce tamaño, inyectar MANIFIESTO + RESIDUO Base64 y evaluar en caliente
  const handleLoadAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.target;
    const file = inputEl.files?.[0];
    if (!file) return;

    try {
      const [rawBuffer, dataUrl] = await Promise.all([
        file.arrayBuffer(),
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') {
              resolve(reader.result);
            } else {
              reject(new Error('Formato de lectura inválido'));
            }
          };
          reader.onerror = () => reject(reader.error ?? new Error('Error leyendo audio'));
          reader.readAsDataURL(file);
        }),
      ]);

      const mimeMatch = /^data:audio\/([a-zA-Z0-9.+-]+);base64,/i.exec(dataUrl);
      const rawFmt = (mimeMatch?.[1] ?? file.name.split('.').pop() ?? 'wav').toLowerCase();
      const detectedFormat = rawFmt === 'mpeg' ? 'mp3' : rawFmt;
      const normalizedDataUrl = dataUrl.startsWith('data:audio/')
        ? dataUrl
        : `data:audio/${detectedFormat === 'mp3' ? 'mpeg' : detectedFormat};base64,${
            dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl
          }`;

      const rawBytes = new Uint8Array(rawBuffer);
      const { payloadDataUrl, summary } = await prepareCompressedMediaPayload(
        rawBytes,
        normalizedDataUrl,
        (detectedFormat || 'wav').toUpperCase(),
        enableAutoGzip ? 'auto' : 'off'
      );

      const nextManifiesto = buildAudioManifiesto(
        detectedFormat || 'wav',
        `Audio: ${file.name}`,
        summary.usedGzip ? 'gzip+base64' : undefined
      );

      // Asegurar volumen inicial audible si energética estaba muy baja
      const baseStateForAudio: State8D =
        state8D.energetica < 0.35 ? { ...state8D, energetica: 0.65 } : state8D;

      const residuoLine = `RESIDUO: Tipo["audio"] | Audio["${payloadDataUrl}"];`;
      const baseManifest = serializeKokoV2Canonical(
        buildManifestFromState(baseStateForAudio, { manifiesto: nextManifiesto })
      );
      const nextKokoSource = `${baseManifest}\n${residuoLine}\n`;

      const result = await evaluateKokoWasmWithMeta(nextKokoSource);
      const fs = result.evaluation.finalState;
      stopAudioSource(true);
      clearFirmaState();
      setActiveTopology(null);
      setActiveReferencia(null);
      setCanRollback(false);
      setRollbackNotice(null);
      setDesignSystemSourceOverride(null);
      evalCtxRef.current = null;
      setImportError(null);
      setAudioDecodeError(null);
      setResiduoImageUrl(null);
      setResiduo3dUrl(null);
      setModel3dInfo(null);
      setModel3dError(null);
      setInjectedResiduoLine(residuoLine);
      setActiveManifiesto(result.evaluation.manifiesto ?? nextManifiesto);
      setResiduoAudioUrl(result.evaluation.residuo_audio ?? normalizedDataUrl);
      setCompressionStats({
        label: summary.label,
        originalBytes: summary.originalBytes,
        compressedBytes: summary.compressedBytes,
        usedGzip: summary.usedGzip,
        ratioPct: summary.ratioPct,
        direction: 'compressed',
        engine: summary.engine,
      });
      setState8D({
        conceptual: fs[0],
        temporal: fs[1],
        espacial: fs[2],
        causal: fs[3],
        etica: Math.max(0.85, Math.min(0.99, fs[4])),
        energetica: Math.max(0, Math.min(1, fs[5])),
        resonancia: Math.max(0, Math.min(1, fs[6])),
        incertidumbre: Math.max(0, Math.min(1, fs[7])),
      });
      setEngineKind(result.engine);
      setWasmMetrics({
        initMs: result.initDurationMs,
        evalMs: result.evalDurationMs,
      });
      setEngineReady(true);
    } catch (err) {
      console.error('Error cargando audio en Capa 4:', err);
      setImportError(
        err instanceof Error
          ? err.message
          : 'No se pudo inyectar o verificar el audio seleccionado en Capa 4'
      );
    } finally {
      inputEl.value = '';
    }
  };

  // Capa 4: cargar modelo 3D (.glb, .gltf, .obj), comprimir con gzip si reduce tamaño, inyectar MANIFIESTO + RESIDUO Base64 y evaluar en caliente
  const handleLoad3D = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.target;
    const file = inputEl.files?.[0];
    if (!file) return;

    try {
      const [rawBuffer, dataUrl] = await Promise.all([
        file.arrayBuffer(),
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') {
              resolve(reader.result);
            } else {
              reject(new Error('Formato de lectura inválido'));
            }
          };
          reader.onerror = () => reject(reader.error ?? new Error('Error leyendo modelo 3D'));
          reader.readAsDataURL(file);
        }),
      ]);

      const ext = (file.name.split('.').pop() ?? 'glb').toLowerCase();
      const detectedFormat = ext === 'gltf' ? 'gltf' : ext === 'obj' ? 'obj' : 'glb';
      const mimeType =
        detectedFormat === 'gltf'
          ? 'model/gltf+json'
          : detectedFormat === 'obj'
            ? 'model/obj'
            : 'model/gltf-binary';
      const b64Part = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      const normalizedDataUrl = `data:${mimeType};base64,${b64Part}`;

      const rawBytes = new Uint8Array(rawBuffer);
      const { payloadDataUrl, summary } = await prepareCompressedMediaPayload(
        rawBytes,
        normalizedDataUrl,
        detectedFormat.toUpperCase(),
        enableAutoGzip ? 'auto' : 'off'
      );

      const nextManifiesto = build3DManifiesto(
        detectedFormat,
        `Modelo 3D: ${file.name}`,
        summary.usedGzip ? 'gzip+base64' : undefined
      );

      // Asegurar iluminación 3D inicial clara si energética estaba muy baja
      const baseStateFor3D: State8D =
        state8D.energetica < 0.45 ? { ...state8D, energetica: 0.65 } : state8D;

      const residuoLine = `RESIDUO: Tipo["3d"] | Modelo["${payloadDataUrl}"];`;
      const baseManifest = serializeKokoV2Canonical(
        buildManifestFromState(baseStateFor3D, { manifiesto: nextManifiesto })
      );
      const nextKokoSource = `${baseManifest}\n${residuoLine}\n`;

      const result = await evaluateKokoWasmWithMeta(nextKokoSource);
      const fs = result.evaluation.finalState;
      stopAudioSource(true);
      clearFirmaState();
      setActiveTopology(null);
      setActiveReferencia(null);
      setCanRollback(false);
      setRollbackNotice(null);
      setDesignSystemSourceOverride(null);
      evalCtxRef.current = null;
      setImportError(null);
      setAudioDecodeError(null);
      setModel3dError(null);
      setModel3dInfo(null);
      setResiduoImageUrl(null);
      setResiduoAudioUrl(null);
      setInjectedResiduoLine(residuoLine);
      setActiveManifiesto(result.evaluation.manifiesto ?? nextManifiesto);
      setResiduo3dUrl(result.evaluation.residuo_3d ?? normalizedDataUrl);
      setCompressionStats({
        label: summary.label,
        originalBytes: summary.originalBytes,
        compressedBytes: summary.compressedBytes,
        usedGzip: summary.usedGzip,
        ratioPct: summary.ratioPct,
        direction: 'compressed',
        engine: summary.engine,
      });
      setAutoRotate3D(true);
      setState8D({
        conceptual: fs[0],
        temporal: fs[1],
        espacial: fs[2],
        causal: fs[3],
        etica: Math.max(0.85, Math.min(0.99, fs[4])),
        energetica: Math.max(0, Math.min(1, fs[5])),
        resonancia: Math.max(0, Math.min(1, fs[6])),
        incertidumbre: Math.max(0, Math.min(1, fs[7])),
      });
      setEngineKind(result.engine);
      setWasmMetrics({
        initMs: result.initDurationMs,
        evalMs: result.evalDurationMs,
      });
      setEngineReady(true);
    } catch (err) {
      console.error('Error cargando modelo 3D en Capa 4:', err);
      setImportError(
        err instanceof Error
          ? err.message
          : 'No se pudo inyectar o verificar el modelo 3D seleccionado en Capa 4'
      );
    } finally {
      inputEl.value = '';
    }
  };

  // Reproductor Web Audio API con cadena de modulación 8D en tiempo real
  const toggleAudioPlayback = async () => {
    if (!residuoAudioUrl) return;

    if (isPlayingAudio) {
      const ctx = playbackAudioCtxRef.current;
      const buf = playbackBufferRef.current;
      if (ctx && buf) {
        const rate = computeAudio8DParams(state8D).playbackRate;
        const elapsed = (ctx.currentTime - playStartTimeRef.current) * rate;
        pauseOffsetRef.current = (pauseOffsetRef.current + elapsed) % Math.max(0.01, buf.duration);
      }
      stopAudioSource(false);
      return;
    }

    try {
      setAudioDecodeError(null);

      let audioCtx = playbackAudioCtxRef.current;
      if (!audioCtx || audioCtx.state === 'closed') {
        const AudioCtxClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        audioCtx = new AudioCtxClass();
        playbackAudioCtxRef.current = audioCtx;
        playbackNodesRef.current = null;
      }

      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }

      if (!playbackNodesRef.current) {
        const filter = audioCtx.createBiquadFilter();
        filter.type = 'lowpass';

        const delay1 = audioCtx.createDelay(2.0);
        const delay1Dry = audioCtx.createGain();
        const delay1Wet = audioCtx.createGain();
        const delay1Feedback = audioCtx.createGain();
        const delay1Out = audioCtx.createGain();

        const delay2 = audioCtx.createDelay(2.0);
        const delay2Dry = audioCtx.createGain();
        const delay2Wet = audioCtx.createGain();
        const delay2Feedback = audioCtx.createGain();
        const delay2Out = audioCtx.createGain();

        const shaper = audioCtx.createWaveShaper();
        shaper.oversample = '2x';
        const panner = audioCtx.createStereoPanner();
        const gain = audioCtx.createGain();
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;

        // Cadena: filter -> delay1 (eco Incertidumbre) -> delay2 (cola Causal) -> shaper -> panner -> gain -> analyser -> destination
        filter.connect(delay1Dry);
        delay1Dry.connect(delay1Out);
        filter.connect(delay1);
        delay1.connect(delay1Wet);
        delay1Wet.connect(delay1Out);
        delay1.connect(delay1Feedback);
        delay1Feedback.connect(delay1);

        delay1Out.connect(delay2Dry);
        delay2Dry.connect(delay2Out);
        delay1Out.connect(delay2);
        delay2.connect(delay2Wet);
        delay2Wet.connect(delay2Out);
        delay2.connect(delay2Feedback);
        delay2Feedback.connect(delay2);

        delay2Out.connect(shaper);
        shaper.connect(panner);
        panner.connect(gain);
        gain.connect(analyser);
        analyser.connect(audioCtx.destination);

        playbackNodesRef.current = {
          filter,
          delay1,
          delay1Dry,
          delay1Wet,
          delay1Feedback,
          delay1Out,
          delay2,
          delay2Dry,
          delay2Wet,
          delay2Feedback,
          delay2Out,
          shaper,
          panner,
          gain,
          analyser,
        };
        playbackAnalyserRef.current = analyser;
      }

      let decodedBuffer = playbackBufferRef.current;
      if (!decodedBuffer || playbackBufferUrlRef.current !== residuoAudioUrl) {
        const rawBytes = residuoAudioUrl.startsWith('data:')
          ? dataUrlToArrayBuffer(residuoAudioUrl)
          : await (await fetch(residuoAudioUrl)).arrayBuffer();
        decodedBuffer = await audioCtx.decodeAudioData(rawBytes.slice(0));
        playbackBufferRef.current = decodedBuffer;
        playbackBufferUrlRef.current = residuoAudioUrl;
        setAudioDurationSec(decodedBuffer.duration);
      }

      stopAudioSource(false);

      const source = audioCtx.createBufferSource();
      source.buffer = decodedBuffer;
      source.loop = true;

      const params = computeAudio8DParams(state8D);
      source.playbackRate.setValueAtTime(params.playbackRate, audioCtx.currentTime);
      source.connect(playbackNodesRef.current.filter);
      playbackSourceRef.current = source;

      applyStateToAudioNodes(state8D);

      const offset = pauseOffsetRef.current % Math.max(0.01, decodedBuffer.duration);
      playStartTimeRef.current = audioCtx.currentTime;
      source.start(0, offset);
      isPlayingAudioRef.current = true;
      setIsPlayingAudio(true);
    } catch (err) {
      console.error('Error reproduciendo audio 8D:', err);
      stopAudioSource(true);
      setAudioDecodeError(
        'No se pudo decodificar el audio en Web Audio API (verificá WAV/MP3/OGG válido)'
      );
    }
  };

  const handleSignKoko = async () => {
    if (isSigning) return;
    setIsSigning(true);
    try {
      if (!authorKeysRef.current) {
        authorKeysRef.current = MLDSA44Engine.generateKeyPair();
      }
      const unsignedBase = serializeKokoV2Canonical(
        buildManifestFromState(state8D, {
          ...(activeManifestName ? { name: activeManifestName } : {}),
          ...(activeManifiesto ? { manifiesto: activeManifiesto } : {}),
        })
      );
      const blockLines =
        activeModulos && activeModulos.length > 0
          ? [
              'MODULOS:',
              ...activeModulos.map(
                (m) =>
                  `    MODULO: Nombre["${m.nombre}"] | Tipo["${m.tipo}"] | Lazy[${m.lazy}] | Sandbox[${m.sandbox}] | Z[${m.z}] | Recurso["${m.recurso}"];`
              ),
            ].join('\n')
          : activeComposicion && activeComposicion.length > 0
            ? [
                'COMPOSICION:',
                ...activeComposicion.map(
                  (c) =>
                    `    CAPA: Nombre["${c.nombre}"] | Z[${c.z}] | Modo["${c.modo}"] | Opacidad[${c.opacidad.toFixed(2)}] | Recurso["${c.recurso}"];`
                ),
              ].join('\n')
            : null;
      const parts = [unsignedBase, blockLines, injectedResiduoLine].filter(Boolean);
      const unsignedSource = `${parts.join('\n')}\n`;

      const signed = signKokoV2Source(unsignedSource, authorKeysRef.current);
      const verified = await evaluateKokoWasmWithMeta(
        signed.signedSource,
        signed.keyPair.publicKey.encoded
      );

      if (!verified.evaluation.firmaVerificada) {
        throw new Error('La verificación ML-DSA-44 del motor no confirmó el sello');
      }

      setImportError(null);
      setRawSignedSource(signed.signedSource);
      setSignedFirmaBlock(verified.evaluation.firma ?? signed.firma);
      setFirmaVerificada(true);
      setKokoCode(signed.signedSource);
      setEngineKind(verified.engine);
      setWasmMetrics({
        initMs: verified.initDurationMs,
        evalMs: verified.evalDurationMs,
      });
    } catch (err) {
      console.error('Error firmando .koko con ML-DSA-44:', err);
      clearFirmaState();
      setImportError(
        err instanceof Error
          ? err.message
          : 'No se pudo generar el Sello Post-Cuántico ML-DSA-44'
      );
    } finally {
      setIsSigning(false);
    }
  };

  const resetToCanonical = () => {
    stopAudioSource(true);
    clearFirmaState();
    setImportError(null);
    setAudioDecodeError(null);
    setActiveLayout(undefined);
    setActiveManifestName(undefined);
    setActiveManifiesto(undefined);
    setActiveComposicion(null);
    setActiveModulos(null);
    setActiveIndice(null);
    setActiveHistorial(null);
    setActiveUiTree(null);
    setActiveNavTree(null);
    setActiveNavSource(null);
    setTreeMode(false);
    setSelectedNavNode(null);
    setEditingNavNodeId(null);
    setIsNavTreeDirty(false);
    setActiveResiduoCaption(null);
    setActiveTopology(null);
    setActiveReferencia(null);
    setCanRollback(false);
    setRollbackNotice(null);
    setDesignSystemSourceOverride(null);
    evalCtxRef.current = null;
    setModuleActiveMap({});
    setIsolatedModuleIndex(null);
    setLayerVisibility({});
    setResiduoImageUrl(null);
    setResiduoAudioUrl(null);
    setResiduo3dUrl(null);
    setModel3dInfo(null);
    setModel3dError(null);
    setAutoRotate3D(true);
    setInjectedResiduoLine(null);
    setOpenedFileBanner(null);
    setCompressionStats(null);
    syncStudioTelemetry('Hello_World', undefined, []);
    setState8D(DEFAULT_STATE);
  };

  const toggleLayerVisibility = (idx: number) => {
    setLayerVisibility((prev) => ({
      ...prev,
      [idx]: prev[idx] === undefined ? false : !prev[idx],
    }));
  };

  const setLayerOpacity = (idx: number, op: number) => {
    if (!activeComposicion) return;
    const updated = [...activeComposicion];
    updated[idx] = { ...updated[idx], opacidad: Math.max(0, Math.min(1, op)) };
    setActiveComposicion(updated);
  };

  const CYCLE_BLEND_MODES = [
    'normal',
    'multiply',
    'screen',
    'overlay',
    'lighten',
    'darken',
    'difference',
  ];
  const cycleLayerBlendMode = (idx: number) => {
    if (!activeComposicion) return;
    const updated = [...activeComposicion];
    const cur = updated[idx].modo.toLowerCase();
    const nextIdx = (CYCLE_BLEND_MODES.indexOf(cur) + 1) % CYCLE_BLEND_MODES.length;
    updated[idx] = { ...updated[idx], modo: CYCLE_BLEND_MODES[nextIdx] };
    setActiveComposicion(updated);
  };

  const handleLoadComposicionExample = async () => {
    try {
      stopAudioSource(true);
      clearFirmaState();
      const src = HELLO_COMPOSICION_KOKO;
      const result = await evaluateKokoWasmWithMeta(src);
      const fs = result.evaluation.finalState;
      setState8D({
        conceptual: fs[0],
        temporal: fs[1],
        espacial: fs[2],
        causal: fs[3],
        etica: Math.max(0.85, Math.min(0.99, fs[4])),
        energetica: Math.max(0, Math.min(1, fs[5])),
        resonancia: Math.max(0, Math.min(1, fs[6])),
        incertidumbre: Math.max(0, Math.min(1, fs[7])),
      });
      setActiveManifestName(result.rimaName);
      setActiveManifiesto(result.evaluation.manifiesto);
      setActiveLayout(result.evaluation.layout);
      setActiveIndice(result.evaluation.indice ?? null);
      setActiveHistorial(result.evaluation.historial ?? null);
      setActiveUiTree(result.evaluation.uiTree ?? null);
      setActiveNavTree(result.evaluation.nav_tree ?? null);
      setTreeMode(Boolean(result.evaluation.nav_tree && result.evaluation.nav_tree.nodes.length > 0));
      setSelectedNavNode(null);
      setActiveResiduoCaption(null);
      setActiveModulos(null);
      setActiveTopology(null);
      setActiveReferencia(null);
      setCanRollback(false);
      setRollbackNotice(null);
      setDesignSystemSourceOverride(null);
      evalCtxRef.current = null;
      setModuleActiveMap({});
      setIsolatedModuleIndex(null);
      const capas = result.evaluation.composicion ?? result.evaluation.capas ?? null;
      setActiveComposicion(capas);
      setLayerVisibility({});
      if (capas) {
        const modelLayer = capas.find(
          (c) =>
            c.recurso.startsWith('data:model/') ||
            c.recurso.includes('.glb') ||
            c.recurso.includes('.obj')
        );
        setResiduo3dUrl(modelLayer ? modelLayer.recurso : null);
        const imageLayer = capas.find(
          (c) =>
            c.recurso.startsWith('data:image/') ||
            c.recurso.includes('.png') ||
            c.recurso.includes('.jpg')
        );
        setResiduoImageUrl(imageLayer ? imageLayer.recurso : null);
      }
      setResiduoAudioUrl(null);
      setInjectedResiduoLine(null);
      setImportError(null);
      setKokoCode(src);
      setOpenedFileBanner(null);
      syncStudioTelemetry(
        result.rimaName,
        result.evaluation.telemetria,
        result.evaluation.historial_telemetria
      );
      setEngineKind(result.engine);
      setWasmMetrics({
        initMs: result.initDurationMs,
        evalMs: result.evalDurationMs,
      });
      setEngineReady(true);
    } catch (err) {
      console.error('Error cargando composicion:', err);
      setImportError(err instanceof Error ? err.message : 'Error al cargar composición');
    }
  };

  const handleActivateModule = useCallback((idx: number) => {
    setModuleActiveMap((prev) => ({ ...prev, [idx]: true }));
  }, []);

  const handleActivateModuleById = useCallback(
    (moduleId: string) => {
      if (!activeModulos) return;
      const idx = activeModulos.findIndex(
        (m) => m.nombre.toLowerCase() === moduleId.toLowerCase()
      );
      if (idx >= 0) {
        setModuleActiveMap((prev) => ({ ...prev, [idx]: true }));
        setTreeMode(false);
      }
    },
    [activeModulos]
  );

  const handleNavNodeClick = useCallback(
    (nodeId: string) => {
      if (!activeNavTree) return;
      const node = activeNavTree.nodes.find((n) => n.id === nodeId);
      if (!node) return;
      setSelectedNavNode(node);

      if (node.contenido?.kind === 'Modulo') {
        handleActivateModuleById(node.contenido.id);
      } else if (node.contenido?.kind === 'Residuo') {
        const resolved = resolveResiduoForNavNode(node, {
          image: residuoImageUrl,
          audio: residuoAudioUrl,
          model3d: residuo3dUrl,
          caption: activeResiduoCaption,
        });
        if (resolved) {
          if (resolved.kind === '3d') {
            setResiduo3dUrl(resolved.url);
          } else if (resolved.kind === 'audio') {
            setResiduoAudioUrl(resolved.url);
          } else {
            setResiduoImageUrl(resolved.url);
          }
          if (resolved.caption) setActiveResiduoCaption(resolved.caption);
        }
      }
    },
    [
      activeNavTree,
      handleActivateModuleById,
      residuoImageUrl,
      residuoAudioUrl,
      residuo3dUrl,
      activeResiduoCaption,
    ]
  );

  const handleNavNodeDoubleClick = useCallback(
    (nodeId: string) => {
      if (!activeNavTree) return;
      const node = activeNavTree.nodes.find((n) => n.id === nodeId);
      if (canEditNavNode(node)) {
        setSelectedNavNode(node!);
        setEditingNavNodeId(node!.id);
      }
    },
    [activeNavTree]
  );

  const handleSaveEditedNavNode = useCallback(
    (updatedNode: NavNode) => {
      setActiveNavTree((prev) => (prev ? updateNavNodeInTree(prev, updatedNode) : prev));
      setSelectedNavNode(updatedNode);
      setEditingNavNodeId(null);
      setIsNavTreeDirty(true);
    },
    []
  );

  const handleExportEditedNavTree = useCallback(() => {
    if (!activeNavTree || activeNavTree.nodes.length === 0) return;
    const exportedSource = serializeNavTreeIntoKokoSource(activeNavSource, activeNavTree, {
      name: activeManifestName,
      manifiesto: activeManifiesto,
    });
    const filename = exportEditedNavFilename(openedFileBanner?.filename ?? activeManifestName);
    const blob = new Blob([exportedSource], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [activeNavTree, activeNavSource, activeManifestName, activeManifiesto, openedFileBanner]);

  const handleToggleModuleActive = useCallback((idx: number) => {
    setModuleActiveMap((prev) => {
      const current = prev[idx] ?? false;
      return { ...prev, [idx]: !current };
    });
  }, []);

  const handleIsolateModule = useCallback((idx: number) => {
    setIsolatedModuleIndex((prev) => (prev === idx ? null : idx));
    setModuleActiveMap((prev) => ({ ...prev, [idx]: true }));
  }, []);

  const handleLoadModulosExample = async () => {
    try {
      stopAudioSource(true);
      clearFirmaState();
      const src = HELLO_MODULES_KOKO;
      const result = await evaluateKokoWasmWithMeta(src);
      const fs = result.evaluation.finalState;
      setState8D({
        conceptual: fs[0],
        temporal: fs[1],
        espacial: fs[2],
        causal: fs[3],
        etica: Math.max(0.85, Math.min(0.99, fs[4])),
        energetica: Math.max(0, Math.min(1, fs[5])),
        resonancia: Math.max(0, Math.min(1, fs[6])),
        incertidumbre: Math.max(0, Math.min(1, fs[7])),
      });
      setActiveManifestName(result.rimaName);
      setActiveManifiesto(result.evaluation.manifiesto);
      setActiveLayout(result.evaluation.layout);
      setActiveIndice(result.evaluation.indice ?? null);
      setActiveHistorial(result.evaluation.historial ?? null);
      setActiveUiTree(result.evaluation.uiTree ?? null);
      setActiveNavTree(result.evaluation.nav_tree ?? null);
      setTreeMode(Boolean(result.evaluation.nav_tree && result.evaluation.nav_tree.nodes.length > 0));
      setSelectedNavNode(null);
      setActiveResiduoCaption(null);
      setActiveComposicion(null);
      setActiveTopology(null);
      setActiveReferencia(null);
      setCanRollback(false);
      setRollbackNotice(null);
      setDesignSystemSourceOverride(null);
      evalCtxRef.current = null;
      setLayerVisibility({});
      const mods = result.evaluation.modulos ?? null;
      setActiveModulos(mods);
      const initActive: Record<number, boolean> = {};
      if (mods) {
        mods.forEach((m, idx) => {
          initActive[idx] = m.activo ?? !m.lazy;
        });
      }
      setModuleActiveMap(initActive);
      setIsolatedModuleIndex(null);
      setResiduo3dUrl(null);
      setResiduoImageUrl(null);
      setResiduoAudioUrl(null);
      setInjectedResiduoLine(null);
      setImportError(null);
      setKokoCode(src);
      setOpenedFileBanner(null);
      syncStudioTelemetry(
        result.rimaName,
        result.evaluation.telemetria,
        result.evaluation.historial_telemetria
      );
      setEngineKind(result.engine);
      setWasmMetrics({
        initMs: result.initDurationMs,
        evalMs: result.evalDurationMs,
      });
      setEngineReady(true);
    } catch (err) {
      console.error('Error cargando módulos:', err);
      setImportError(err instanceof Error ? err.message : 'Error al cargar módulos');
    }
  };

  const handleLoadDesignSystemExample = async () => {
    try {
      stopAudioSource(true);
      clearFirmaState();
      registerDesignSystem('master_brand.koko', MASTER_BRAND_KOKO);
      const src = CHILD_APP_KOKO;
      const result = await evaluateKokoWasmWithMeta(src);
      const ctx = Evaluator.evaluateToContext(parseV2(src));
      evalCtxRef.current = ctx;

      const fs = result.evaluation.finalState;
      setState8D({
        conceptual: fs[0],
        temporal: fs[1],
        espacial: fs[2],
        causal: fs[3],
        etica: Math.max(0.85, Math.min(0.99, fs[4])),
        energetica: Math.max(0, Math.min(1, fs[5])),
        resonancia: Math.max(0, Math.min(1, fs[6])),
        incertidumbre: Math.max(0, Math.min(1, fs[7])),
      });
      setActiveManifestName(result.rimaName);
      setActiveManifiesto(result.evaluation.manifiesto);
      setActiveLayout(result.evaluation.layout);
      setActiveIndice(result.evaluation.indice ?? null);
      setActiveHistorial(result.evaluation.historial ?? null);
      setActiveUiTree(result.evaluation.uiTree ?? null);
      setActiveNavTree(result.evaluation.nav_tree ?? null);
      setTreeMode(Boolean(result.evaluation.nav_tree && result.evaluation.nav_tree.nodes.length > 0));
      setSelectedNavNode(null);
      setActiveResiduoCaption(null);
      setActiveComposicion(null);
      setActiveModulos(null);
      setModuleActiveMap({});
      setIsolatedModuleIndex(null);
      setLayerVisibility({});
      setResiduo3dUrl(null);
      setResiduoImageUrl(null);
      setResiduoAudioUrl(null);
      setInjectedResiduoLine(null);
      setImportError(null);
      setRollbackNotice(null);

      setActiveTopology(
        result.evaluation.topology && result.evaluation.topology.size > 0
          ? new Map(result.evaluation.topology)
          : new Map(ctx.topology)
      );
      setActiveReferencia(result.evaluation.referencia ?? ctx.referencia ?? null);
      setCanRollback(Boolean(result.evaluation.canRollback ?? ctx.snapshots.length > 0));
      setDesignSystemSourceOverride(src);
      setKokoCode(src);
      setOpenedFileBanner(null);
      syncStudioTelemetry(
        result.rimaName,
        result.evaluation.telemetria,
        result.evaluation.historial_telemetria
      );
      setEngineKind(result.engine);
      setWasmMetrics({
        initMs: result.initDurationMs,
        evalMs: result.evalDurationMs,
      });
      setEngineReady(true);
    } catch (err) {
      console.error('Error cargando Design System:', err);
      setImportError(err instanceof Error ? err.message : 'Error al cargar Design System');
    }
  };

  const handleLoadTelemetriaExample = async () => {
    try {
      await applyKokoSource(
        TELEMETRIA_TEST_KOKO,
        'telemetria_test.koko',
        'Telemetría Declarativa (Fase E.5)'
      );
      setKokoCode(TELEMETRIA_TEST_KOKO);
    } catch (err) {
      console.error('Error cargando telemetria_test.koko:', err);
      setImportError(err instanceof Error ? err.message : 'Error al cargar telemetria_test.koko');
    }
  };

  const handleRollbackImport = () => {
    const ctx = evalCtxRef.current;
    if (!ctx) return;
    const restoredOk = rollback(ctx);
    if (!restoredOk) return;

    const restored = Evaluator.contextToResult(ctx);
    clearFirmaState();
    setState8D({
      conceptual: restored.finalState[0],
      temporal: restored.finalState[1],
      espacial: restored.finalState[2],
      causal: restored.finalState[3],
      etica: Math.max(0.85, Math.min(0.99, restored.finalState[4])),
      energetica: Math.max(0, Math.min(1, restored.finalState[5])),
      resonancia: Math.max(0, Math.min(1, restored.finalState[6])),
      incertidumbre: Math.max(0, Math.min(1, restored.finalState[7])),
    });
    setActiveTopology(restored.topology.size > 0 ? new Map(restored.topology) : null);
    setActiveReferencia(restored.referencia ?? null);
    setCanRollback(Boolean(restored.canRollback));
    setDesignSystemSourceOverride((prev) =>
      prev ? prev.replace(/^[ \t]*REFERENCIA:[^\n]*(?:\n|$)/gim, '') : null
    );
    setRollbackNotice(
      'Importación deshecha: estado 8D y tokens TOPOLOGICOS restaurados desde el último SNAPSHOT.'
    );
  };

  return (
    <AyniAccessibilityProvider accessibleMode={accessibleMode}>
    <div
      className={`min-h-screen bg-[#E3E0D2] text-[#1D1D1B] font-['Nunito',sans-serif] p-4 md:p-8 select-none transition-all ${
        accessibleMode ? 'contrast-125' : ''
      }`}
    >
      {/* Top Pro Header */}
      <div className="max-w-7xl mx-auto mb-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border-b border-[#af9aca]/30 pb-4">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#af9aca] text-white flex items-center justify-center shadow-md font-black text-xl">
              K
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-[#1D1D1B] flex items-center gap-2 flex-wrap">
                Kori Hello World <span className="text-xs uppercase px-2.5 py-0.5 rounded-full bg-[#af9aca]/20 text-[#1D1D1B] border border-[#af9aca]/40 font-semibold tracking-wider">.koko v2.0</span>
                <span
                  data-testid="wasm-engine-badge"
                  title={
                    wasmMetrics.initMs !== null
                      ? `Init: ${wasmMetrics.initMs.toFixed(1)} ms | Eval: ${wasmMetrics.evalMs?.toFixed(2) ?? '—'} ms`
                      : 'Inicializando motor de ejecución'
                  }
                  className={`inline-flex items-center gap-1.5 text-[11px] uppercase px-2.5 py-0.5 rounded-full border font-bold tracking-wider transition-all ${
                    engineReady && engineKind === 'wasm'
                      ? 'bg-emerald-500/15 text-emerald-800 border-emerald-500/40'
                      : engineKind === 'ts-fallback'
                        ? 'bg-amber-500/15 text-amber-900 border-amber-500/40'
                        : 'bg-white/70 text-[#1D1D1B]/70 border-[#af9aca]/30'
                  }`}
                >
                  <Cpu className="w-3 h-3" />
                  {engineReady && engineKind === 'wasm'
                    ? 'Rust WASM Engine'
                    : engineKind === 'ts-fallback'
                      ? 'TS Fallback Engine'
                      : 'Loading WASM...'}
                  {engineReady && wasmMetrics.evalMs !== null && (
                    <span className="font-mono text-[10px] opacity-75">
                      {wasmMetrics.evalMs.toFixed(2)}ms
                    </span>
                  )}
                </span>
              </h1>
              <p className="text-xs text-[#1D1D1B]/70 font-medium">
                Visualizador Fractal Reactivo Biótico — Ontología Holográfica de 5 Capas sin Llaves
              </p>
            </div>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={toggleMicrophone}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all shadow-sm ${
              isListeningMic 
                ? 'bg-[#e94e5a] text-white animate-pulse shadow-[#e94e5a]/30' 
                : 'bg-white/80 hover:bg-white text-[#1D1D1B] border border-[#af9aca]/40'
            }`}
          >
            {isListeningMic ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            {isListeningMic ? `Escuchando: ${detectedHz ? `${detectedHz} Hz` : 'Detectando...'}` : 'Activar Micrófono'}
          </button>

          <button
            onClick={() => setIsAnimating(!isAnimating)}
            className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold bg-white/80 hover:bg-white text-[#1D1D1B] border border-[#af9aca]/40 shadow-sm transition-all"
          >
            {isAnimating ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {isAnimating ? 'Pausar' : 'Reanudar'}
          </button>

          <button
            onClick={resetToCanonical}
            className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold bg-white/80 hover:bg-white text-[#1D1D1B] border border-[#af9aca]/40 shadow-sm transition-all"
            title="Restablecer al Hello World Canónico"
          >
            <RotateCcw className="w-4 h-4" />
            Reset
          </button>

          <button
            onClick={() => setShowCodeModal(true)}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#af9aca] text-white hover:bg-[#9e88ba] shadow-sm transition-all"
          >
            <Code className="w-4 h-4" />
            Ver Código .koko
          </button>

          <button
            type="button"
            data-testid="sign-koko-button"
            onClick={handleSignKoko}
            disabled={isSigning}
            title="Sellar este .koko con hash BLAKE3 y firma post-cuántica ML-DSA-44"
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold shadow-sm transition-all ${
              firmaVerificada
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'bg-white/90 hover:bg-white text-[#1D1D1B] border border-[#af9aca]/50'
            } ${isSigning ? 'opacity-60 cursor-wait' : ''}`}
          >
            {firmaVerificada ? (
              <Lock className="w-4 h-4" />
            ) : (
              <KeyRound className="w-4 h-4 text-[#af9aca]" />
            )}
            {isSigning
              ? 'Firmando...'
              : firmaVerificada
                ? 'Sellado ML-DSA-44'
                : 'Firmar .koko'}
          </button>

          <button
            onClick={handleDownloadKoko}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#1D1D1B] text-white hover:bg-black shadow-md transition-all"
          >
            <Download className="w-4 h-4" />
            Exportar .koko v2.0
          </button>

          <label className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold bg-white/80 hover:bg-white text-[#1D1D1B] border border-[#af9aca]/40 shadow-sm cursor-pointer transition-all">
            <Upload className="w-4 h-4" />
            Importar
            <input type="file" accept=".koko,.txt" onChange={handleImportKoko} className="hidden" />
          </label>

          <label className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold bg-[#e94e5a]/10 hover:bg-[#e94e5a]/20 text-[#1D1D1B] border border-[#e94e5a]/40 shadow-sm cursor-pointer transition-all">
            <ImageIcon className="w-4 h-4 text-[#e94e5a]" />
            Cargar Foto
            <input type="file" accept="image/*" onChange={handleLoadPhoto} className="hidden" />
          </label>

          <label className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold bg-[#af9aca]/15 hover:bg-[#af9aca]/25 text-[#1D1D1B] border border-[#af9aca]/45 shadow-sm cursor-pointer transition-all">
            <Music className="w-4 h-4 text-[#af9aca]" />
            Cargar Audio
            <input type="file" accept="audio/*,.wav,.mp3,.ogg" onChange={handleLoadAudio} className="hidden" />
          </label>

          <label className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold bg-amber-500/15 hover:bg-amber-500/25 text-[#1D1D1B] border border-amber-500/45 shadow-sm cursor-pointer transition-all">
            <Box className="w-4 h-4 text-amber-600" />
            Cargar 3D
            <input type="file" accept=".glb,.gltf,.obj" onChange={handleLoad3D} className="hidden" />
          </label>

          <button
            type="button"
            data-testid="toggle-auto-gzip-button"
            onClick={() => setEnableAutoGzip((prev) => !prev)}
            title="Comprimir automáticamente con gzip los recursos binarios al empacar .koko"
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border shadow-sm transition-all ${
              enableAutoGzip
                ? 'bg-emerald-500/15 text-emerald-900 border-emerald-500/45 hover:bg-emerald-500/25'
                : 'bg-white/80 text-[#1D1D1B]/70 border-[#af9aca]/40 hover:bg-white'
            }`}
          >
            <Archive className="w-4 h-4" strokeWidth={enableAutoGzip ? 2.5 : 2} />
            Gzip {enableAutoGzip ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            data-testid="load-composicion-button"
            onClick={handleLoadComposicionExample}
            title="Cargar composición multicapa (Fondo 2D + Cubo 3D + HUD)"
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#af9aca]/25 hover:bg-[#af9aca]/40 text-[#1D1D1B] border border-[#af9aca]/50 shadow-sm transition-all"
          >
            <Layers className="w-4 h-4 text-[#af9aca]" />
            Composición
          </button>

          <button
            type="button"
            data-testid="load-modules-button"
            onClick={handleLoadModulosExample}
            title="Cargar sistema de módulos independientes (Lazy Loading + Sandbox + Aislamiento)"
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#e94e5a]/15 hover:bg-[#e94e5a]/25 text-[#1D1D1B] border border-[#e94e5a]/45 shadow-sm transition-all"
          >
            <Cpu className="w-4 h-4 text-[#e94e5a]" />
            Módulos
          </button>

          <button
            type="button"
            data-testid="load-design-system-button"
            onClick={handleLoadDesignSystemExample}
            title="Cargar ejemplo de Design System Enlazado (Importación Granular + Rollback)"
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#af9aca]/20 hover:bg-[#af9aca]/35 text-[#1D1D1B] border border-[#af9aca]/50 shadow-sm transition-all"
          >
            <Link2 className="w-4 h-4 text-[#af9aca]" />
            Design System
          </button>

          <button
            type="button"
            data-testid="load-telemetria-button"
            onClick={handleLoadTelemetriaExample}
            title="Cargar telemetria_test.koko (Telemetría Declarativa F1 + Panel de Transparencia Ayni)"
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#af9aca]/25 hover:bg-[#af9aca]/40 text-[#1D1D1B] border border-[#af9aca]/50 shadow-sm transition-all"
          >
            <Radio className="w-4 h-4 text-[#e94e5a]" />
            Telemetría
          </button>

          <button
            type="button"
            data-testid="toggle-tree-mode"
            aria-pressed={treeMode}
            disabled={!activeNavTree || activeNavTree.nodes.length === 0}
            onClick={() => setTreeMode((prev) => !prev)}
            title={
              activeNavTree && activeNavTree.nodes.length > 0
                ? 'Mostrar u ocultar la vista de árbol de navegación fractal (NODO:)'
                : 'Cargá un archivo .koko con bloques NODO: para activar el Modo Árbol'
            }
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border shadow-sm transition-all disabled:opacity-45 disabled:cursor-not-allowed ${
              treeMode && activeNavTree
                ? 'bg-[#af9aca] text-[#1D1D1B] border-[#1D1D1B]/30 hover:bg-[#a18bc0]'
                : 'bg-white/80 text-[#1D1D1B] border-[#af9aca]/40 hover:bg-white'
            }`}
          >
            <Network className="w-4 h-4" strokeWidth={treeMode ? 2.5 : 2} />
            Modo Árbol
          </button>

          {activeNavTree && activeNavTree.nodes.length > 0 && (
            <button
              type="button"
              data-testid="export-edited-nav-tree"
              onClick={handleExportEditedNavTree}
              title="Exportar el árbol de navegación actualizado como archivo .koko"
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border shadow-sm transition-all ${
                isNavTreeDirty
                  ? 'bg-[#e94e5a] text-white border-[#e94e5a] hover:bg-[#d83e4a]'
                  : 'bg-white/80 text-[#1D1D1B] border-[#af9aca]/40 hover:bg-white'
              }`}
            >
              <Download className="w-4 h-4" strokeWidth={isNavTreeDirty ? 2.5 : 2} />
              Exportar árbol modificado
            </button>
          )}

          <button
            type="button"
            data-testid="toggle-accessible-mode"
            aria-pressed={accessibleMode}
            onClick={() => setAccessibleMode((prev) => !prev)}
            title="Activar o desactivar captions y descripciones visibles siempre con alto contraste"
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border shadow-sm transition-all ${
              accessibleMode
                ? 'bg-[#1D1D1B] text-white border-[#1D1D1B] hover:bg-black'
                : 'bg-white/80 text-[#1D1D1B] border-[#af9aca]/40 hover:bg-white'
            }`}
          >
            <Accessibility className="w-4 h-4" strokeWidth={accessibleMode ? 2.5 : 2} />
            Modo accesible
          </button>

          <PWAInstallButton variant="studio" />
        </div>
      </div>

      {openedFileBanner && (
        <div
          data-testid="pwa-opened-file-badge"
          className="max-w-7xl mx-auto mb-4 bg-white/90 backdrop-blur-md border border-[#af9aca]/50 text-[#1D1D1B] rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-xs font-semibold shadow-sm"
        >
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="w-7 h-7 rounded-lg bg-[#af9aca]/20 text-[#af9aca] flex items-center justify-center shrink-0">
              <FolderOpen className="w-4 h-4" strokeWidth={2.5} />
            </span>
            <span>
              Archivo abierto:{' '}
              <span className="font-mono font-extrabold text-[#1D1D1B]">
                {openedFileBanner.filename}
              </span>
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#af9aca]/20 text-[#1D1D1B] border border-[#af9aca]/40">
              {openedFileBanner.origin}
            </span>
            {activeManifiesto?.tipo && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-800 border border-emerald-500/30">
                Tipo: {activeManifiesto.tipo}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setOpenedFileBanner(null)}
            className="p-1.5 rounded-lg bg-[#E3E0D2]/70 hover:bg-[#E3E0D2] text-[#1D1D1B] transition-all"
            aria-label="Cerrar notificación de archivo abierto"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {compressionStats && (
        <div
          data-testid="compression-stats-badge"
          className="max-w-7xl mx-auto mb-4 bg-white/90 backdrop-blur-md border border-[#af9aca]/50 text-[#1D1D1B] rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-xs font-semibold shadow-sm"
        >
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="w-7 h-7 rounded-lg bg-[#af9aca]/20 text-[#af9aca] flex items-center justify-center shrink-0">
              <Archive className="w-4 h-4" strokeWidth={2.5} />
            </span>
            {compressionStats.usedGzip ? (
              <span>
                {compressionStats.label} original:{' '}
                <span className="font-mono font-bold">
                  {formatBytesHuman(compressionStats.originalBytes)}
                </span>{' '}
                → .koko comprimido (gzip):{' '}
                <span className="font-mono font-bold text-emerald-700">
                  {formatBytesHuman(compressionStats.compressedBytes)}
                </span>{' '}
                <span className="ml-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-800 border border-emerald-500/30">
                  -{compressionStats.ratioPct.toFixed(1)}%
                </span>
              </span>
            ) : (
              <span>
                {compressionStats.label} original:{' '}
                <span className="font-mono font-bold">
                  {formatBytesHuman(compressionStats.originalBytes)}
                </span>{' '}
                <span className="text-[#1D1D1B]/70">
                  (Base64 directo, gzip no reduce este archivo)
                </span>
              </span>
            )}
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#af9aca]/20 text-[#1D1D1B] border border-[#af9aca]/40">
              {compressionStats.direction === 'decompressed'
                ? `Descomprimido · ${compressionStats.engine}`
                : compressionStats.engine}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setCompressionStats(null)}
            className="p-1.5 rounded-lg bg-[#E3E0D2]/70 hover:bg-[#E3E0D2] text-[#1D1D1B] transition-all"
            aria-label="Cerrar resumen de compresión"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {importError && (
        <div className="max-w-7xl mx-auto mb-4 bg-[#e94e5a]/10 border border-[#e94e5a]/40 text-[#1D1D1B] rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-xs font-semibold shadow-sm">
          <span className="text-[#e94e5a] font-bold">{importError}</span>
          <button
            onClick={() => setImportError(null)}
            className="px-2.5 py-1 rounded-lg bg-white/80 hover:bg-white text-[#1D1D1B] border border-[#e94e5a]/30 transition-all"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Main Grid */}
      <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left Column: Visualizador Fractal 8D (7 cols) */}
        <div className="lg:col-span-7 flex flex-col gap-4">
          <div className="relative rounded-2xl overflow-hidden bg-[#1D1D1B] border border-[#af9aca]/30 shadow-xl aspect-square md:aspect-[4/3] flex items-center justify-center">
            {treeMode && activeNavTree ? (() => {
              const topoEntries = activeTopology ? Array.from(activeTopology.entries()) : [];
              const getTopoColor = (names: string[]): string | undefined => {
                const match = topoEntries.find(([k]) => names.includes(k.toLowerCase()));
                if (!match) return undefined;
                const val = parametroToDisplayString(match[1]).trim();
                return /^#[0-9a-fA-F]{3,8}$/.test(val) || /^rgba?\(/i.test(val) ? val : undefined;
              };
              const derivedNavTheme: KokoTheme = activeUiTree?.theme ?? {
                background: getTopoColor(['fondo', 'background', 'bg']) ?? '#E3E0D2',
                primary: getTopoColor(['paleta', 'primary']) ?? '#af9aca',
                accent: getTopoColor(['acento', 'accent']) ?? '#e94e5a',
                tokens: [],
              };
              return (
                <AyniFractalNav
                  navTree={activeNavTree}
                  theme={derivedNavTheme}
                  accessibilityMode={accessibleMode}
                  kokoName={activeManifestName}
                  initialZoom={2.0}
                  onNodeClick={handleNavNodeClick}
                  onNodeDoubleClick={handleNavNodeDoubleClick}
                />
              );
            })() : activeModulos && activeModulos.length > 0 ? (
              <KokoModuleContainer
                modulos={activeModulos}
                moduleActiveMap={moduleActiveMap}
                onActivateModule={handleActivateModule}
                isolatedModuleIndex={isolatedModuleIndex}
                onExitIsolation={() => setIsolatedModuleIndex(null)}
                state8D={state8D}
                autoRotate3D={autoRotate3D}
                reset3dSignal={reset3dSignal}
                closestSolfeggio={closestSolfeggio}
                onModelInfo={setModel3dInfo}
                onLoadError={setModel3dError}
              />
            ) : activeComposicion && activeComposicion.length > 0 ? (
              <div className="relative w-full h-full overflow-hidden flex items-center justify-center">
                {/* Canvas base de fractal para el fondo */}
                <canvas
                  ref={canvasRef}
                  width={800}
                  height={600}
                  className="w-full h-full object-contain absolute inset-0 z-0"
                />

                {/* Capas ordenadas por Z ascendente */}
                {activeComposicion.map((layer, idx) => {
                  const isVisible = layerVisibility[idx] !== false;
                  if (!isVisible) return null;

                  const is3d =
                    layer.recurso.startsWith('data:model/') ||
                    layer.recurso.includes('.glb') ||
                    layer.recurso.includes('.gltf') ||
                    layer.recurso.includes('.obj');

                  const isImage =
                    layer.recurso.startsWith('data:image/') ||
                    layer.recurso.includes('.png') ||
                    layer.recurso.includes('.jpg') ||
                    layer.recurso.includes('.webp');

                  const isUI =
                    layer.recurso.toLowerCase().includes('hud') ||
                    layer.recurso.toLowerCase().includes('layout_ui') ||
                    layer.recurso.toLowerCase().includes('ui') ||
                    layer.nombre.toLowerCase().includes('hud') ||
                    layer.nombre.toLowerCase().includes('ui');

                  const blendStyle: React.CSSProperties = {
                    position: 'absolute',
                    inset: 0,
                    zIndex: 10 + layer.z,
                    opacity: layer.opacidad,
                    mixBlendMode: (layer.modo.toLowerCase() === 'normal'
                      ? 'normal'
                      : layer.modo.toLowerCase()) as any,
                  };

                  if (is3d) {
                    return (
                      <div key={idx} style={blendStyle} className="w-full h-full pointer-events-auto">
                        <Koko3DViewport
                          residuo3dUrl={layer.recurso}
                          state8D={state8D}
                          autoRotate={autoRotate3D}
                          resetSignal={reset3dSignal}
                          onModelInfo={setModel3dInfo}
                          onLoadError={setModel3dError}
                          transparentBackground={true}
                        />
                      </div>
                    );
                  }

                  if (isImage) {
                    return (
                      <div
                        key={idx}
                        style={blendStyle}
                        className="w-full h-full pointer-events-none flex items-center justify-center"
                      >
                        <img
                          src={layer.recurso}
                          alt={layer.nombre}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    );
                  }

                  if (isUI) {
                    return (
                      <div
                        key={idx}
                        style={blendStyle}
                        className="w-full h-full p-6 flex flex-col justify-between pointer-events-none"
                      >
                        <div className="flex items-center justify-between">
                          <div className="px-3 py-1.5 rounded-xl bg-black/70 backdrop-blur-md border border-[#af9aca]/40 text-white flex items-center gap-2 text-xs font-bold shadow-md">
                            <Sparkles className="w-3.5 h-3.5 text-[#af9aca]" />
                            <span>HUD SEMÁNTICO KOKO</span>
                            <span className="text-white/40">•</span>
                            <span className="text-emerald-400 font-mono">η = {state8D.etica.toFixed(3)}</span>
                          </div>
                          <div className="px-3 py-1.5 rounded-xl bg-black/70 backdrop-blur-md border border-[#af9aca]/40 text-white text-xs font-mono shadow-md">
                            <span className="text-[#af9aca]">Solfeggio:</span> {closestSolfeggio}
                          </div>
                        </div>

                        <div className="flex-1 flex items-center justify-center pointer-events-none">
                          <div className="w-36 h-36 rounded-full border border-[#af9aca]/30 flex items-center justify-center">
                            <div className="w-20 h-20 rounded-full border border-dashed border-[#e94e5a]/50" />
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] font-mono text-white/90 px-3.5 py-2 rounded-xl bg-black/70 backdrop-blur-md border border-white/20 shadow-md">
                          <span>
                            C: {state8D.conceptual.toFixed(2)} • T: {state8D.temporal.toFixed(2)} • S:{' '}
                            {state8D.espacial.toFixed(2)}
                          </span>
                          <span className="text-emerald-400 font-bold">
                            Poincaré:{' '}
                            {Math.sqrt(
                              state8D.conceptual ** 2 +
                                state8D.temporal ** 2 +
                                state8D.espacial ** 2 +
                                state8D.causal ** 2
                            ).toFixed(3)}
                          </span>
                        </div>
                      </div>
                    );
                  }

                  return null;
                })}
              </div>
            ) : residuo3dUrl ? (
              <Koko3DViewport
                residuo3dUrl={residuo3dUrl}
                state8D={state8D}
                autoRotate={autoRotate3D}
                resetSignal={reset3dSignal}
                onModelInfo={setModel3dInfo}
                onLoadError={setModel3dError}
              />
            ) : (
              <canvas 
                ref={canvasRef} 
                width={800} 
                height={600} 
                className="w-full h-full object-contain"
              />
            )}

            {/* Top Overlay Badge */}
            <div
              className={`absolute top-4 left-4 flex items-center gap-2 px-3 py-1.5 rounded-xl border border-white/10 text-white text-xs ${
                residuo3dUrl ? 'bg-[#1D1D1B]/85' : 'bg-black/60 backdrop-blur-md'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-[#af9aca]" />
              <span className="font-semibold">
                {activeModulos && activeModulos.length > 0
                  ? `Sistema Modular • ${activeModulos.length} Módulos`
                  : activeComposicion && activeComposicion.length > 0
                    ? `Composición • ${activeComposicion.length} Capas`
                    : residuo3dUrl
                      ? 'Capa 4 • Universo 3D'
                      : residuoAudioUrl
                        ? 'Capa 4 • Audio Resonante 8D'
                        : residuoImageUrl
                          ? 'Capa 4 • Residuo Multimedia'
                          : 'Fractal Biótico Barnsley IFS'}
              </span>
              <span className="text-[#af9aca]">•</span>
              <span className="text-white/70">
                {activeModulos && activeModulos.length > 0
                  ? isolatedModuleIndex !== null
                    ? 'Ejecución Aislada'
                    : 'Lazy + Sandbox'
                  : activeComposicion && activeComposicion.length > 0
                    ? 'Pila Multicapa 8D'
                    : residuo3dUrl
                      ? model3dInfo
                        ? `${model3dInfo.format} (${model3dInfo.vertices} v)`
                        : 'Cargando...'
                      : residuoAudioUrl
                        ? isPlayingAudio
                          ? 'Reproduciendo'
                          : 'Listo'
                        : residuoImageUrl
                          ? residuoBlendMode === 'mix'
                            ? 'Mezcla 8D'
                            : 'Imagen Real'
                          : '8D Resonante'}
              </span>
            </div>

            {/* Top Right Controls */}
            {activeModulos && activeModulos.length > 0 ? (
              <div className="absolute top-4 right-4 z-40 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    clearFirmaState();
                    setState8D(DEFAULT_STATE);
                  }}
                  title="Restablecer sliders a valores base"
                  className="bg-[#1D1D1B]/85 hover:bg-black px-2.5 py-1.5 rounded-xl border border-white/15 text-white text-[11px] font-bold flex items-center gap-1 transition-all"
                >
                  <RotateCcw className="w-3 h-3 text-[#af9aca]" />
                  Reset Sliders
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveModulos(null);
                    setModuleActiveMap({});
                    setIsolatedModuleIndex(null);
                  }}
                  title="Cerrar Sistema Modular"
                  className="bg-[#1D1D1B]/85 hover:bg-[#e94e5a] p-1.5 rounded-xl border border-white/15 text-white transition-all"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : activeComposicion && activeComposicion.length > 0 ? (
              <div className="absolute top-4 right-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    clearFirmaState();
                    setState8D(DEFAULT_STATE);
                  }}
                  title="Restablecer sliders a valores base"
                  className="bg-black/65 hover:bg-black/80 backdrop-blur-md px-2.5 py-1.5 rounded-xl border border-white/15 text-white text-[11px] font-bold flex items-center gap-1 transition-all"
                >
                  <RotateCcw className="w-3 h-3 text-[#af9aca]" />
                  Reset Sliders
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveComposicion(null);
                    setInjectedResiduoLine(null);
                  }}
                  title="Cerrar Composición Multicapa"
                  className="bg-black/65 hover:bg-[#e94e5a] backdrop-blur-md p-1.5 rounded-xl border border-white/15 text-white transition-all"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : residuoImageUrl && !residuo3dUrl ? (
              <div className="absolute top-4 right-4 flex items-center gap-2 flex-wrap justify-end">
                <button
                  type="button"
                  onClick={() => {
                    clearFirmaState();
                    setState8D(DEFAULT_STATE);
                  }}
                  title="Quitar filtros 8D y volver a los valores base sin perder la imagen"
                  className="bg-black/65 hover:bg-black/80 backdrop-blur-md px-2.5 py-1.5 rounded-xl border border-white/15 text-white text-[11px] font-bold flex items-center gap-1 transition-all"
                >
                  <RotateCcw className="w-3 h-3 text-[#af9aca]" />
                  Restablecer Imagen
                </button>
                <button
                  type="button"
                  onClick={() => setResiduoBlendMode((m) => (m === 'replace' ? 'mix' : 'replace'))}
                  className="bg-black/65 hover:bg-black/80 backdrop-blur-md px-2.5 py-1.5 rounded-xl border border-[#af9aca]/40 text-white text-[11px] font-bold transition-all"
                >
                  {residuoBlendMode === 'replace' ? 'Mezclar Fractal' : 'Solo Imagen'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearFirmaState();
                    setResiduoImageUrl(null);
                    setInjectedResiduoLine(null);
                    setActiveManifiesto((prev) => (prev?.tipo === 'image' ? undefined : prev));
                  }}
                  title="Quitar imagen de Capa 4"
                  className="bg-black/65 hover:bg-[#e94e5a] backdrop-blur-md p-1.5 rounded-xl border border-white/15 text-white transition-all"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : null}

            {/* Quick Play/Pause Overlay when Audio Residuo is loaded */}
            {residuoAudioUrl && !residuo3dUrl && !isListeningMic && (
              <div className="absolute bottom-4 left-4 right-4 bg-black/70 backdrop-blur-md p-3 rounded-xl border border-[#af9aca]/40 text-white flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    data-testid="audio-play-toggle"
                    onClick={toggleAudioPlayback}
                    className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all shrink-0 ${
                      isPlayingAudio
                        ? 'bg-[#e94e5a] text-white shadow-md shadow-[#e94e5a]/30'
                        : 'bg-[#af9aca] hover:bg-[#9e88ba] text-white shadow-md'
                    }`}
                  >
                    {isPlayingAudio ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    {isPlayingAudio ? 'Pausar Audio' : 'Reproducir Audio'}
                  </button>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Volume2 className="w-3.5 h-3.5 text-[#af9aca] shrink-0" />
                      <span className="truncate">
                        {activeManifiesto?.descripcion ?? 'Pista Web Audio 8D'}
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-white/75 truncate">
                      {(() => {
                        const p = computeAudio8DParams(state8D);
                        const panLabel =
                          Math.abs(p.pan) < 0.08
                            ? 'Centro'
                            : p.pan < 0
                              ? `Izq ${Math.round(Math.abs(p.pan) * 100)}%`
                              : `Der ${Math.round(p.pan * 100)}%`;
                        return `Vel ${p.playbackRate.toFixed(2)}x • Filtro ${Math.round(p.filterHz)}Hz • Pan ${panLabel} • Eco ${Math.round(p.delay1Wet * 100)}%`;
                      })()}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {audioDurationSec !== null && (
                    <span className="text-[10px] font-mono text-white/70 hidden sm:inline">
                      {audioDurationSec.toFixed(1)}s
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      stopAudioSource(true);
                      clearFirmaState();
                      setResiduoAudioUrl(null);
                      setInjectedResiduoLine(null);
                      setActiveManifiesto((prev) => (prev?.tipo === 'audio' ? undefined : prev));
                    }}
                    title="Quitar audio de Capa 4"
                    className="bg-white/10 hover:bg-[#e94e5a] p-1.5 rounded-lg text-white transition-all"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* 3D HUD Overlay when 3D Residuo is loaded (opaque without backdrop-blur over WebGL) */}
            {residuo3dUrl && !isListeningMic && (
              <div
                data-testid="3d-hud-bar"
                className="absolute bottom-4 left-4 right-4 bg-[#1D1D1B]/90 p-3 rounded-xl border border-[#af9aca]/40 text-white flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    data-testid="3d-autorotate-toggle"
                    onClick={() => setAutoRotate3D((v) => !v)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                      autoRotate3D
                        ? 'bg-[#af9aca] text-white shadow-sm'
                        : 'bg-white/10 hover:bg-white/20 text-white'
                    }`}
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    {autoRotate3D ? 'Auto-Rotar: ON' : 'Auto-Rotar: OFF'}
                  </button>
                  <button
                    type="button"
                    data-testid="3d-reset-view"
                    onClick={() => {
                      clearFirmaState();
                      setReset3dSignal((n) => n + 1);
                      setState8D({ ...DEFAULT_STATE, energetica: 0.65 });
                    }}
                    title="Restablecer cámara y parámetros 8D"
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/20 text-white transition-all shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[#af9aca]" />
                    Vista / 8D
                  </button>
                  <div className="text-[10px] font-mono text-white/80 truncate hidden md:block">
                    {(() => {
                      const t3d = compute3D8DTelemetry(state8D);
                      return `Esc ${t3d.scale.toFixed(2)}x • Vel ${t3d.speed.toFixed(2)}x • Hue ${t3d.hueDeg}° • ${t3d.wireframe ? 'Wireframe' : 'Sólido'}`;
                    })()}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    clearFirmaState();
                    setResiduo3dUrl(null);
                    setModel3dInfo(null);
                    setModel3dError(null);
                    setInjectedResiduoLine(null);
                    setActiveManifiesto((prev) => (prev?.tipo === '3d' ? undefined : prev));
                  }}
                  title="Quitar modelo 3D de Capa 4"
                  className="bg-white/10 hover:bg-[#e94e5a] p-1.5 rounded-lg text-white transition-all shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Live Audio Frequency Indicator */}
            {isListeningMic && (
              <div className="absolute bottom-4 left-4 right-4 bg-black/70 backdrop-blur-md p-3 rounded-xl border border-[#e94e5a]/40 text-white flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-3 h-3 rounded-full bg-[#e94e5a] animate-ping" />
                  <div>
                    <div className="text-xs font-bold text-[#e94e5a]">Micrófono Activo</div>
                    <div className="text-xs text-white/90">{closestSolfeggio}</div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-mono font-bold text-white">{detectedHz ?? 528} Hz</div>
                  <div className="text-[10px] text-white/60">Modulando Resonancia (ω)</div>
                </div>
              </div>
            )}
          </div>

          {/* Layers Inspector Panel (Sistema Multicapa COMPOSICION) */}
          {activeComposicion && activeComposicion.length > 0 && (
            <div
              data-testid="composition-layers-panel"
              className="bg-white/85 backdrop-blur-md rounded-2xl p-4 border border-[#af9aca]/40 shadow-sm"
            >
              <div className="flex items-center justify-between mb-3 border-b border-[#af9aca]/20 pb-2">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#af9aca]" />
                  <span className="text-xs font-bold uppercase tracking-wider text-[#1D1D1B]">
                    Capas de Composición ({activeComposicion.length})
                  </span>
                </div>
                <span className="text-[10px] font-bold text-[#1D1D1B]/60 uppercase tracking-widest font-mono">
                  Z: [{activeComposicion[0]?.z} .. {activeComposicion[activeComposicion.length - 1]?.z}]
                </span>
              </div>

              <div className="flex flex-col gap-2">
                {[...activeComposicion].reverse().map((layer, revIdx) => {
                  const actualIdx = activeComposicion.length - 1 - revIdx;
                  const isVisible = layerVisibility[actualIdx] !== false;
                  return (
                    <div
                      key={actualIdx}
                      className={`flex items-center justify-between p-2.5 rounded-xl border transition-all ${
                        isVisible
                          ? 'bg-white/80 border-[#af9aca]/30 shadow-sm text-[#1D1D1B]'
                          : 'bg-black/5 border-transparent opacity-50 text-[#1D1D1B]/50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => toggleLayerVisibility(actualIdx)}
                          title={isVisible ? 'Ocultar capa' : 'Mostrar capa'}
                          className="p-1 rounded-lg hover:bg-black/5 text-[#af9aca]"
                        >
                          {isVisible ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4 text-gray-400" />}
                        </button>
                        <div className="flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-[#E3E0D2] text-[#1D1D1B]">
                            Z: {layer.z}
                          </span>
                          <span className="text-xs font-bold truncate">{layer.nombre}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => cycleLayerBlendMode(actualIdx)}
                          title="Cambiar modo de fusión"
                          className="px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold bg-[#af9aca]/20 text-[#1D1D1B] hover:bg-[#af9aca]/35 transition-all"
                        >
                          {layer.modo}
                        </button>
                        <div className="flex items-center gap-1">
                          <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.05"
                            value={layer.opacidad}
                            onChange={(e) => setLayerOpacity(actualIdx, parseFloat(e.target.value))}
                            className="w-16 h-1 bg-[#E3E0D2] rounded-lg appearance-none cursor-pointer accent-[#af9aca]"
                            title={`Opacidad: ${Math.round(layer.opacidad * 100)}%`}
                          />
                          <span className="text-[10px] font-mono text-[#1D1D1B]/70 w-8 text-right">
                            {Math.round(layer.opacidad * 100)}%
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Modules Inspector Panel (Sistema Modular Lazy & Sandbox) */}
          {activeModulos && activeModulos.length > 0 && (
            <div
              data-testid="modules-inspector-panel"
              className="bg-white/85 backdrop-blur-md rounded-2xl p-4 border border-[#af9aca]/40 shadow-sm"
            >
              <div className="flex items-center justify-between mb-3 border-b border-[#af9aca]/20 pb-2">
                <div className="flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-[#e94e5a]" />
                  <span className="text-xs font-bold uppercase tracking-wider text-[#1D1D1B]">
                    Módulos del Sistema ({activeModulos.length})
                  </span>
                </div>
                <span className="text-[10px] font-bold text-[#1D1D1B]/60 uppercase tracking-widest font-mono">
                  Lazy + Sandbox + Aislamiento
                </span>
              </div>

              <div className="flex flex-col gap-2">
                {[...activeModulos].reverse().map((mod, revIdx) => {
                  const actualIdx = activeModulos.length - 1 - revIdx;
                  const isActive = moduleActiveMap[actualIdx] ?? !mod.lazy;
                  const isIsolated = isolatedModuleIndex === actualIdx;
                  return (
                    <div
                      key={`${mod.nombre}-${actualIdx}`}
                      data-testid={`module-inspector-row-${actualIdx}`}
                      className={`flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl border transition-all ${
                        isIsolated
                          ? 'bg-amber-50/90 border-amber-400 shadow-sm text-[#1D1D1B]'
                          : isActive
                            ? 'bg-white/85 border-[#af9aca]/35 shadow-sm text-[#1D1D1B]'
                            : 'bg-black/5 border-dashed border-[#af9aca]/25 text-[#1D1D1B]/75'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-[#E3E0D2] text-[#1D1D1B]">
                          Z:{mod.z}
                        </span>
                        <span className="text-xs font-bold truncate">{mod.nombre}</span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-[#af9aca]/20 text-[#1D1D1B] uppercase">
                          {mod.tipo}
                        </span>
                        {mod.sandbox && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-100 text-emerald-800 flex items-center gap-1">
                            <Lock className="w-2.5 h-2.5" />
                            Sandbox
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          data-testid={`toggle-module-active-${actualIdx}`}
                          onClick={() => handleToggleModuleActive(actualIdx)}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-all ${
                            isActive
                              ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                              : 'bg-[#E3E0D2] text-[#1D1D1B] hover:bg-[#d5d1c0]'
                          }`}
                        >
                          <Power className="w-3 h-3" />
                          {isActive ? 'Activo' : 'Dormido (Lazy)'}
                        </button>

                        <button
                          type="button"
                          data-testid={`isolate-module-${actualIdx}`}
                          onClick={() => handleIsolateModule(actualIdx)}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 transition-all ${
                            isIsolated
                              ? 'bg-amber-400 text-[#1D1D1B] hover:bg-amber-300'
                              : 'bg-[#1D1D1B] text-white hover:bg-black'
                          }`}
                        >
                          <Terminal className="w-3 h-3" />
                          {isIsolated ? 'Salir Aislado' : 'Ejecutar Módulo Aislado'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {audioDecodeError && (
            <div className="bg-[#e94e5a]/10 border border-[#e94e5a]/40 text-[#e94e5a] rounded-2xl px-4 py-2.5 text-xs font-bold">
              {audioDecodeError}
            </div>
          )}

          {model3dError && (
            <div className="bg-[#e94e5a]/10 border border-[#e94e5a]/40 text-[#e94e5a] rounded-2xl px-4 py-2.5 text-xs font-bold">
              {model3dError}
            </div>
          )}

          {/* Design System Enlazado (Capa 1 REFERENCIA + SNAPSHOT + Rollback) */}
          {activeReferencia && (
            <div
              data-testid="design-system-badge"
              className="bg-white/85 backdrop-blur-md rounded-2xl px-4 py-3 border border-[#af9aca]/50 shadow-sm flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#af9aca]/20 text-[#1D1D1B] flex items-center justify-center shrink-0">
                  <Link2 className="w-4 h-4 text-[#af9aca]" />
                </div>
                <span className="text-xs font-bold text-[#1D1D1B] truncate">
                  {`🔗 Design System: ${activeReferencia.archivo} (Importados: ${
                    activeReferencia.importedKeys.length > 0
                      ? activeReferencia.importedKeys.join(', ')
                      : 'Todos'
                  })`}
                </span>
              </div>
              <button
                type="button"
                data-testid="rollback-import-button"
                onClick={handleRollbackImport}
                disabled={!canRollback}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-[#e94e5a] hover:bg-[#d63d49] disabled:opacity-40 text-white shadow-sm transition-all shrink-0"
              >
                <Undo2 className="w-3.5 h-3.5" />
                Deshacer Importación
              </button>
            </div>
          )}

          {rollbackNotice && (
            <div
              data-testid="rollback-notice-banner"
              className="bg-white/85 backdrop-blur-md rounded-2xl px-4 py-2.5 border border-emerald-500/40 shadow-sm flex items-center justify-between gap-3 text-xs font-semibold text-[#1D1D1B]"
            >
              <span>{rollbackNotice}</span>
              <button
                type="button"
                onClick={() => setRollbackNotice(null)}
                className="px-2 py-0.5 rounded-lg bg-[#E3E0D2] hover:bg-[#d7d3c2] text-[#1D1D1B] text-[11px] font-bold"
              >
                Cerrar
              </button>
            </div>
          )}

          {activeTopology && activeTopology.size > 0 && (() => {
            const entries = Array.from(activeTopology.entries());
            const botonEntry = entries.find(([k]) => k.toLowerCase() === 'boton_pastilla');
            const glassEntry = entries.find(([k]) => k.toLowerCase() === 'fondo_glass');
            const botonCss = botonEntry ? parametroToDisplayString(botonEntry[1]) : null;
            const glassCss = glassEntry ? parametroToDisplayString(glassEntry[1]) : null;
            return (
              <div
                data-testid="design-system-tokens-panel"
                className="bg-white/85 backdrop-blur-md rounded-2xl p-4 border border-[#af9aca]/40 shadow-sm space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Palette className="w-4 h-4 text-[#af9aca]" />
                    <span className="text-[11px] font-bold uppercase tracking-widest text-[#1D1D1B]">
                      Tokens Topológicos Activos ({entries.length})
                    </span>
                  </div>
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-[#af9aca]/15 text-[#1D1D1B]">
                    TOPOLOGICOS
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {entries.map(([key, val]) => {
                    const display = parametroToDisplayString(val);
                    const isColor =
                      /^#[0-9a-fA-F]{3,8}$/.test(display.trim()) ||
                      /^rgba?\(/i.test(display.trim());
                    return (
                      <div
                        key={key}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#E3E0D2]/50 border border-[#af9aca]/25"
                      >
                        <span className="text-[11px] font-bold text-[#1D1D1B] shrink-0">{key}</span>
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isColor && (
                            <span
                              className="w-3.5 h-3.5 rounded-full border border-[#1D1D1B]/20 shrink-0"
                              style={{ backgroundColor: display.trim() }}
                            />
                          )}
                          <span className="text-[11px] font-mono text-[#1D1D1B]/80 truncate">
                            {display}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {(botonCss || glassCss) && (
                  <div className="pt-2 border-t border-[#af9aca]/20 flex flex-wrap items-center gap-3">
                    {botonCss && (
                      <button
                        type="button"
                        data-testid="preview-boton-pastilla"
                        style={parseCssStyleObject(botonCss)}
                        className="text-xs shadow-sm transition-transform active:scale-95"
                      >
                        Botón Pastilla (Heredado)
                      </button>
                    )}
                    {glassCss && (
                      <div
                        data-testid="preview-fondo-glass"
                        style={parseCssStyleObject(glassCss)}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold text-[#1D1D1B]"
                      >
                        Fondo Glass (Heredado)
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Manifiesto Semántico (Capa 0) */}
          {activeManifiesto && (
            <div
              data-testid="manifiesto-banner"
              className="bg-white/80 backdrop-blur-md rounded-2xl px-4 py-3 border border-[#af9aca]/40 shadow-sm flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#af9aca]/15 text-[#af9aca] flex items-center justify-center shrink-0">
                  {activeManifiesto.icono === 'mountain' ? (
                    <Mountain className="w-4 h-4" />
                  ) : activeManifiesto.icono === 'audio' || activeManifiesto.tipo === 'audio' ? (
                    <Music className="w-4 h-4" />
                  ) : activeManifiesto.icono === '3d' || activeManifiesto.tipo === '3d' ? (
                    <Box className="w-4 h-4" />
                  ) : activeManifiesto.icono === 'medico' || activeManifiesto.tipo === 'medico' ? (
                    <Dna className="w-4 h-4" />
                  ) : activeManifiesto.icono === 'image' || activeManifiesto.tipo === 'image' ? (
                    <ImageIcon className="w-4 h-4" />
                  ) : (
                    <FileText className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-widest text-[#af9aca]">
                    Manifiesto Semántico
                  </div>
                  <div className="text-xs font-semibold text-[#1D1D1B] truncate">
                    {activeManifiesto.descripcion ?? 'Objeto multimedia .koko v2.0'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {activeManifiesto.tipo && (
                  <span className="px-2 py-0.5 rounded-md bg-[#E3E0D2] text-[#1D1D1B] font-mono text-[10px] font-bold uppercase">
                    {activeManifiesto.tipo}
                  </span>
                )}
                {activeManifiesto.formato && (
                  <span className="px-2 py-0.5 rounded-md bg-[#af9aca]/20 text-[#1D1D1B] font-mono text-[10px] font-bold uppercase">
                    .{activeManifiesto.formato}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Sello Post-Cuántico Verificado (Capa 0 FIRMA) */}
          {firmaVerificada && signedFirmaBlock && (
            <div
              data-testid="firma-verified-badge"
              className="bg-white/85 backdrop-blur-md rounded-2xl px-4 py-3 border border-emerald-500/45 shadow-sm flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-700 flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-widest text-emerald-700">
                    Sello de Integridad Post-Cuántico Verificado
                  </div>
                  <div className="text-xs font-mono text-[#1D1D1B]/80 truncate">
                    {signedFirmaBlock.algoritmo} • {signedFirmaBlock.hash?.slice(0, 27)}…
                  </div>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 shrink-0">
                Íntegro
              </span>
            </div>
          )}

          {/* Constitutional Invariant Banner */}
          <div className="bg-white/80 backdrop-blur-md rounded-2xl p-4 border border-[#af9aca]/40 shadow-sm flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[#1D1D1B]">Invariante Ética Constitucional</div>
                <div className="text-xs text-[#1D1D1B]/70">
                  η = <span className="font-mono font-bold text-emerald-600">{state8D.etica.toFixed(3)}</span> (Límite Canónico: [0.85, 0.99])
                </div>
              </div>
            </div>

            <div className="text-right">
              {lyapunovData.estable && lyapunovData.traza < 0 ? (
                <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                  ✅ Inmune &amp; Estable
                </span>
              ) : (
                <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-[#e94e5a]/15 text-[#e94e5a]">
                  ⚠️ Inestable
                </span>
              )}
            </div>
          </div>

          {/* Vista accesible de imagen con caption (AyniContentRenderer) */}
          {residuoImageUrl && activeResiduoCaption && (
            <AyniContentRenderer
              src={residuoImageUrl}
              caption={activeResiduoCaption}
              accessibleMode={accessibleMode}
              className="bg-white/80 backdrop-blur-md p-3 border border-[#af9aca]/40 shadow-sm"
            />
          )}

          {/* Panel de Historial de Seeds (Resumen + aria-label accesible) */}
          {activeHistorial &&
            ((activeHistorial.seedEntries && activeHistorial.seedEntries.length > 0) ||
              activeHistorial.seeds.length > 0) && (
              <AyniHistorialPanel
                historial={activeHistorial}
                accessibleMode={accessibleMode}
              />
            )}

          {/* Panel de Transparencia de Telemetría Declarativa (Fase E.5) */}
          <AyniTransparencyPanel
            key={activeManifestName || activeTelemetriaRima || openedFileBanner?.filename || 'default'}
            rimaName={activeManifestName || activeTelemetriaRima}
            onOpenConsentModal={
              activeTelemetria
                ? () => {
                    setPendingConsentTelemetria(activeTelemetria);
                    setPendingConsentRima(activeTelemetriaRima);
                    setConsentModalOpen(true);
                  }
                : undefined
            }
            onRevokeAll={() => {
              if (!activeTelemetria) return;
              const revokedMap: Record<string, boolean> = {};
              for (const d of activeTelemetria.datos_permitidos) {
                revokedMap[d.nombre] = false;
              }
              setActiveTelemetriaConsentMap(revokedMap);
              if (typeof window !== 'undefined' && window.localStorage) {
                try {
                  const storageKey = computeTelemetryFingerprint(
                    activeTelemetriaRima,
                    activeTelemetria
                  );
                  window.localStorage.setItem(
                    storageKey,
                    JSON.stringify({
                      accepted: false,
                      consentMap: revokedMap,
                      revokedAll: true,
                    } satisfies TelemetryConsentDecision)
                  );
                } catch {
                  // Ignorar
                }
              }
            }}
          />
        </div>

        {/* Right Column: Dynamic AST Layout (si existe) o 8D Sliders & Lyapunov Status */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          {editingNavNodeId && activeNavTree && (() => {
            const editingNode =
              activeNavTree.nodes.find((n) => n.id === editingNavNodeId) ?? null;
            if (!editingNode) return null;
            const topoEntries = activeTopology ? Array.from(activeTopology.entries()) : [];
            const getTopoColor = (names: string[]): string | undefined => {
              const match = topoEntries.find(([k]) => names.includes(k.toLowerCase()));
              if (!match) return undefined;
              const val = parametroToDisplayString(match[1]).trim();
              return /^#[0-9a-fA-F]{3,8}$/.test(val) || /^rgba?\(/i.test(val) ? val : undefined;
            };
            const navTheme: KokoTheme = activeUiTree?.theme ?? {
              background: getTopoColor(['fondo', 'background', 'bg']) ?? '#E3E0D2',
              primary: getTopoColor(['paleta', 'primary']) ?? '#af9aca',
              accent: getTopoColor(['acento', 'accent']) ?? '#e94e5a',
              tokens: [],
            };
            return (
              <AyniNodeEditor
                node={editingNode}
                theme={navTheme}
                accessibilityMode={accessibleMode}
                onSave={handleSaveEditedNavNode}
                onCancel={() => setEditingNavNodeId(null)}
              />
            );
          })()}
          {selectedNavNode && !editingNavNodeId && (() => {
            const topoEntries = activeTopology ? Array.from(activeTopology.entries()) : [];
            const getTopoColor = (names: string[]): string | undefined => {
              const match = topoEntries.find(([k]) => names.includes(k.toLowerCase()));
              if (!match) return undefined;
              const val = parametroToDisplayString(match[1]).trim();
              return /^#[0-9a-fA-F]{3,8}$/.test(val) || /^rgba?\(/i.test(val) ? val : undefined;
            };
            const navTheme: KokoTheme = activeUiTree?.theme ?? {
              background: getTopoColor(['fondo', 'background', 'bg']) ?? '#E3E0D2',
              primary: getTopoColor(['paleta', 'primary']) ?? '#af9aca',
              accent: getTopoColor(['acento', 'accent']) ?? '#e94e5a',
              tokens: [],
            };
            const resolvedResiduo = resolveResiduoForNavNode(selectedNavNode, {
              image: residuoImageUrl,
              audio: residuoAudioUrl,
              model3d: residuo3dUrl,
              caption: activeResiduoCaption,
            });
            return (
              <AyniNodeContentPanel
                node={selectedNavNode}
                theme={navTheme}
                residuoUrl={resolvedResiduo?.url ?? null}
                residuoKind={resolvedResiduo?.kind ?? null}
                residuoCaption={resolvedResiduo?.caption ?? null}
                accessibilityMode={accessibleMode}
                onClose={() => setSelectedNavNode(null)}
                onViewResiduoOnCanvas={
                  resolvedResiduo ? () => setTreeMode(false) : undefined
                }
                onActivateModulo={handleActivateModuleById}
              />
            );
          })()}
          {activeLayout && activeLayout.length > 0 ? (
            <KokoDynamicLayout
              sections={activeLayout}
              state8D={state8D}
              lyapunovData={lyapunovData}
              manifestName={activeManifestName}
              closestSolfeggio={closestSolfeggio}
              onResetToSliders={() => setActiveLayout(undefined)}
            />
          ) : (
            <>
          <div className="bg-white/80 backdrop-blur-md rounded-2xl p-5 border border-[#af9aca]/40 shadow-sm flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-[#af9aca]/20 pb-3">
              <h2 className="text-sm font-bold uppercase tracking-wider text-[#1D1D1B] flex items-center gap-2">
                <Sliders className="w-4 h-4 text-[#af9aca]" />
                Espacio Semántico 8D
              </h2>
              <span className={`text-xs font-mono font-bold ${lyapunovData.norma < 0.999 ? 'text-[#af9aca]' : 'text-[#e94e5a]'}`}>
                ‖x‖ = {lyapunovData.norma.toFixed(4)} {lyapunovData.norma < 0.999 ? '< 1.0' : '≥ 1.0'}
              </span>
            </div>

            {/* 8 Sliders */}
            <div className="space-y-3.5">
              {/* 1. Conceptual */}
              <div>
                <div className="flex justify-between text-xs font-bold mb-1">
                  <span className="text-[#1D1D1B]">1. Conceptual (Recursión / Ramas)</span>
                  <span className="font-mono text-[#af9aca]">{state8D.conceptual.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min="0.0"
                  max="0.95"
                  step="0.01"
                  value={state8D.conceptual}
                  onChange={e => handleSliderChange('conceptual', parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-[#E3E0D2] rounded-lg appearance-none cursor-pointer accent-[#af9aca]"
                />
              </div>

              {/* 2. Temporal */}
              <div>
                <div className="flex justify-between text-xs font-bold mb-1">
                  <span className="text-[#1D1D1B]">2. Temporal (Ritmo / Velocidad)</span>
                  <span className="font-mono text-[#af9aca]">{state8D.temporal.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min="0.0"
                  max="0.95"
                  step="0.01"
                  value={state8D.temporal}
                  onChange={e => handleSliderChange('temporal', parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-[#E3E0D2] rounded-lg appearance-none cursor-pointer accent-[#af9aca]"
                />
              </div>

              {/* 3. Espacial */}
              <div>
                <div className="flex justify-between text-xs font-bold mb-1">
                  <span className="text-[#1D1D1B]">3. Espacial (Escala Poincaré)</span>
                  <span className="font-mono text-[#af9aca]">{state8D.espacial.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min="0.0"
                  max="0.95"
                  step="0.01"
                  value={state8D.espacial}
                  onChange={e => handleSliderChange('espacial', parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-[#E3E0D2] rounded-lg appearance-none cursor-pointer accent-[#af9aca]"
                />
              </div>

              {/* 4. Causal */}
              <div>
                <div className="flex justify-between text-xs font-bold mb-1">
                  <span className="text-[#1D1D1B]">4. Causal (Asimetría Direccional)</span>
                  <span className="font-mono text-[#af9aca]">{state8D.causal.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min="0.0"
                  max="0.90"
                  step="0.01"
                  value={state8D.causal}
                  onChange={e => handleSliderChange('causal', parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-[#E3E0D2] rounded-lg appearance-none cursor-pointer accent-[#af9aca]"
                />
              </div>

              {/* 5. Ética */}
              <div>
                <div className="flex justify-between text-xs font-bold mb-1">
                  <span className="text-[#1D1D1B] flex items-center gap-1.5">
                    5. Ética (Luminiscencia Coherente) 
                    <span className="text-[10px] text-emerald-600 font-semibold">≥ 0.85</span>
                  </span>
                  <span className="font-mono text-emerald-600 font-bold">{state8D.etica.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min="0.85"
                  max="0.99"
                  step="0.01"
                  value={state8D.etica}
                  onChange={e => handleSliderChange('etica', parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-emerald-100 rounded-lg appearance-none cursor-pointer accent-emerald-600"
                />
              </div>

              {/* 6. Energética */}
              <div>
                <div className="flex justify-between text-xs font-bold mb-1">
                  <span className="text-[#1D1D1B]">6. Energética (Densidad Esporas)</span>
                  <span className="font-mono text-[#af9aca]">{state8D.energetica.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min="0.01"
                  max="0.90"
                  step="0.01"
                  value={state8D.energetica}
                  onChange={e => handleSliderChange('energetica', parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-[#E3E0D2] rounded-lg appearance-none cursor-pointer accent-[#af9aca]"
                />
              </div>

              {/* 7. Resonancia */}
              <div>
                <div className="flex justify-between text-xs font-bold mb-1">
                  <span className="text-[#1D1D1B]">7. Resonancia (ω Solfeggio)</span>
                  <span className="font-mono text-[#e94e5a] font-bold">{(state8D.resonancia * 1000).toFixed(0)} Hz ({state8D.resonancia.toFixed(3)})</span>
                </div>
                <input
                  type="range"
                  min="0.174"
                  max="0.963"
                  step="0.001"
                  value={state8D.resonancia}
                  onChange={e => handleSliderChange('resonancia', parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-rose-100 rounded-lg appearance-none cursor-pointer accent-[#e94e5a]"
                />
              </div>

              {/* 8. Incertidumbre */}
              <div>
                <div className="flex justify-between text-xs font-bold mb-1">
                  <span className="text-[#1D1D1B]">8. Incertidumbre (Dispersión)</span>
                  <span className="font-mono text-[#af9aca]">{state8D.incertidumbre.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min="0.05"
                  max="0.45"
                  step="0.01"
                  value={state8D.incertidumbre}
                  onChange={e => handleSliderChange('incertidumbre', parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-[#E3E0D2] rounded-lg appearance-none cursor-pointer accent-[#af9aca]"
                />
              </div>
            </div>
          </div>

          {/* Lyapunov Spectrum Box */}
          <div className="bg-white/80 backdrop-blur-md rounded-2xl p-4 border border-[#af9aca]/40 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#1D1D1B] flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-emerald-600" />
                Espectro de Lyapunov (Benettin QR)
              </span>
              <span className={`text-xs font-mono font-bold ${lyapunovData.traza < 0 ? 'text-emerald-600' : 'text-[#e94e5a]'}`}>
                Tr(J) = {lyapunovData.traza.toFixed(3)} {lyapunovData.traza < 0 ? '< 0' : '≥ 0'}
              </span>
            </div>

            <div className="grid grid-cols-4 gap-1.5 font-mono text-[10px] text-center">
              {lyapunovData.spectrum.map((val, idx) => (
                <div key={idx} className="bg-[#E3E0D2] p-1.5 rounded-lg border border-[#af9aca]/20">
                  <div className="text-[9px] text-[#1D1D1B]/60">λ_{idx + 1}</div>
                  <div className={`font-bold ${val < 0 ? 'text-emerald-700' : 'text-[#e94e5a]'}`}>{val.toFixed(3)}</div>
                </div>
              ))}
            </div>
          </div>
            </>
          )}
        </div>

      </div>

      {/* Renderizado de Componentes Semánticos Ayni (con descripcion heredada y modo accesible) */}
      {activeUiTree && activeUiTree.sections.length > 0 && (
        <div className="max-w-7xl mx-auto mt-6">
          <AyniRenderer
            tree={activeUiTree}
            state8D={state8D}
            modulos={activeModulos}
            indice={activeIndice}
            accessibleMode={accessibleMode}
          />
        </div>
      )}

      {/* Code Modal */}
      <AnimatePresence>
        {showCodeModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-3xl p-6 max-w-2xl w-full border border-[#af9aca]/40 shadow-2xl flex flex-col max-h-[85vh]"
            >
              <div className="flex items-center justify-between pb-4 border-b border-[#af9aca]/20">
                <div className="flex items-center gap-2">
                  <Code className="w-5 h-5 text-[#af9aca]" />
                  <h3 className="font-bold text-lg text-[#1D1D1B]">Código .koko v2.0 (Sintaxis Plana sin Llaves)</h3>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleCopyCode}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-[#af9aca] text-white hover:bg-[#9e88ba] transition-all"
                  >
                    {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copiado' : 'Copiar'}
                  </button>
                  <button
                    onClick={() => setShowCodeModal(false)}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#E3E0D2] hover:bg-[#d6d3c4] text-[#1D1D1B] transition-all"
                  >
                    Cerrar
                  </button>
                </div>
              </div>

              <div className="mt-4 flex-1 overflow-auto bg-[#1D1D1B] text-emerald-400 font-mono text-xs p-4 rounded-2xl border border-white/10 leading-relaxed select-text">
                <pre>{kokoCode}</pre>
              </div>

              <div className="mt-4 flex items-center justify-between text-xs text-[#1D1D1B]/70">
                <span>Totalmente compatible con KoriVM y EBNF v2.0</span>
                <button
                  onClick={handleDownloadKoko}
                  className="text-xs font-bold text-[#1D1D1B] underline hover:text-[#af9aca]"
                >
                  Descargar como hello_world_v2.koko
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Modal de Consentimiento Granular para Telemetría Declarativa (Primera Ejecución) */}
      {(pendingConsentTelemetria ?? activeTelemetria) && (
        <TelemetryConsentModal
          open={consentModalOpen}
          rimaName={pendingConsentRima || activeTelemetriaRima}
          telemetria={(pendingConsentTelemetria ?? activeTelemetria)!}
          initialConsentMap={activeTelemetriaConsentMap}
          onDecision={handleTelemetryConsentDecision}
          onClose={() => setConsentModalOpen(false)}
        />
      )}
    </div>
    </AyniAccessibilityProvider>
  );
}
