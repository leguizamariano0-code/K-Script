// Puente WebAssembly (Rust korivm) ↔ TypeScript para K-Script / .koko v2.0.
// Usa el motor Rust WASM como primario y cae automáticamente a TS (evaluatorV2)
// si el módulo WASM falla al cargar o instanciar.

import initWasm, { eval_koko, korivm_version, type InitInput } from './wasm/korivm';
import type { LayoutSection, Parametro, Vector8, WeightsBlock } from './ast';
import {
  evaluate as evaluateV2,
  type EvaluationResult,
  type Value,
} from './evaluatorV2';
import { parse as parseV2 } from './parserV2';

export type KoriEngineKind = 'wasm' | 'ts-fallback';

export interface WasmEngineStats {
  ready: boolean;
  engine: KoriEngineKind;
  wasmVersion: string | null;
  initDurationMs: number | null;
  lastEvalDurationMs: number | null;
  lastError: string | null;
}

export interface WasmEvaluationMeta {
  evaluation: EvaluationResult;
  rimaName: string;
  version: string;
  engine: KoriEngineKind;
  evalDurationMs: number;
  initDurationMs: number | null;
  wasmVersion: string | null;
}

interface RawWasmSuccess {
  ok: true;
  rimaName: string;
  version: string;
  finalState: number[];
  poincareNorm: number;
  invariantsPreserved: boolean;
  topology: Record<string, unknown>;
  weights: WeightsBlock | null;
  layout?: LayoutSection[];
  lastValue: Value;
  history: string[];
}

interface RawWasmError {
  ok: false;
  stage: 'parse' | 'eval';
  error: string;
}

type RawWasmResponse = RawWasmSuccess | RawWasmError;

let wasmReady = false;
let wasmDegraded = false;
let initPromise: Promise<boolean> | null = null;
let wasmVersion: string | null = null;
let initDurationMs: number | null = null;
let lastEvalDurationMs: number | null = null;
let lastError: string | null = null;

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function jsonToParametro(raw: unknown): Parametro {
  if (typeof raw === 'number') {
    return Number.isInteger(raw)
      ? { kind: 'Integer', value: raw }
      : { kind: 'Number', value: raw };
  }
  if (typeof raw === 'string') {
    if (raw.startsWith('@') && raw.length > 1) {
      return { kind: 'Reference', value: raw.slice(1) };
    }
    return { kind: 'String', value: raw };
  }
  if (Array.isArray(raw)) {
    return { kind: 'Array', value: raw.map(jsonToParametro) };
  }
  if (raw && typeof raw === 'object') {
    const entries = Object.entries(raw as Record<string, unknown>);
    if (entries.length === 1) {
      const [key, val] = entries[0];
      return { kind: 'KeyValue', value: { key, value: jsonToParametro(val) } };
    }
  }
  return { kind: 'String', value: String(raw ?? '') };
}

function normalizeVector8(arr: number[]): Vector8 {
  return [
    Number(arr[0] ?? 0),
    Number(arr[1] ?? 0),
    Number(arr[2] ?? 0),
    Number(arr[3] ?? 0),
    Number(arr[4] ?? 0.85),
    Number(arr[5] ?? 0),
    Number(arr[6] ?? 0.5),
    Number(arr[7] ?? 0),
  ];
}

function mapWasmResponseToEvaluationResult(raw: RawWasmSuccess): EvaluationResult {
  const topology = new Map<string, Parametro>();
  if (raw.topology && typeof raw.topology === 'object') {
    for (const [key, val] of Object.entries(raw.topology)) {
      topology.set(key, jsonToParametro(val));
    }
  }

  return {
    finalState: normalizeVector8(raw.finalState),
    poincareNorm: Number(raw.poincareNorm),
    invariantsPreserved: Boolean(raw.invariantsPreserved),
    topology,
    weights: raw.weights ?? undefined,
    layout: Array.isArray(raw.layout) ? raw.layout : [],
    lastValue: raw.lastValue ?? { kind: 'Null' },
    history: Array.isArray(raw.history) ? raw.history : [],
  };
}

/**
 * Inicializa el runtime WebAssembly de Rust (`korivm`).
 * Retorna `true` si WASM quedó listo, o `false` si se activó el fallback a TypeScript.
 */
export async function initWasmEngine(moduleOrPath?: InitInput): Promise<boolean> {
  if (wasmReady) return true;
  if (wasmDegraded && moduleOrPath === undefined) return false;
  if (initPromise && moduleOrPath === undefined) return initPromise;

  const runInit = async (): Promise<boolean> => {
    const t0 = nowMs();
    try {
      await initWasm(
        moduleOrPath !== undefined ? { module_or_path: moduleOrPath } : undefined
      );
      wasmVersion = korivm_version();
      initDurationMs = Number((nowMs() - t0).toFixed(3));
      wasmReady = true;
      wasmDegraded = false;
      lastError = null;
      return true;
    } catch (err) {
      initDurationMs = Number((nowMs() - t0).toFixed(3));
      wasmReady = false;
      wasmDegraded = true;
      lastError = err instanceof Error ? err.message : String(err);
      console.warn('[wasmBridge] No se pudo cargar korivm WASM; usando fallback TS:', lastError);
      return false;
    }
  };

  if (moduleOrPath !== undefined) {
    initPromise = runInit();
    return initPromise;
  }

  initPromise = runInit();
  return initPromise;
}

/**
 * Evalúa un programa `.koko` v2.0 / K-Script usando Rust WASM como primario
 * y TypeScript (`evaluatorV2`) como fallback si el runtime WASM no está disponible.
 */
export async function evaluateKokoWasm(source: string): Promise<EvaluationResult> {
  const { evaluation } = await evaluateKokoWasmWithMeta(source);
  return evaluation;
}

/**
 * Variante con telemetría de ejecución (`engine`, `evalDurationMs`, `rimaName`).
 */
export async function evaluateKokoWasmWithMeta(source: string): Promise<WasmEvaluationMeta> {
  const ready = await initWasmEngine();

  if (ready) {
    const t0 = nowMs();
    let jsonStr: string;
    try {
      jsonStr = eval_koko(source);
    } catch (wasmTrap) {
      wasmReady = false;
      wasmDegraded = true;
      lastError = wasmTrap instanceof Error ? wasmTrap.message : String(wasmTrap);
      console.warn('[wasmBridge] Error en runtime WASM; cambiando a fallback TS:', lastError);
      return evaluateWithTsFallback(source);
    }

    const parsed = JSON.parse(jsonStr) as RawWasmResponse;
    lastEvalDurationMs = Number((nowMs() - t0).toFixed(4));

    if (!parsed.ok) {
      throw new Error(`[${parsed.stage}] ${parsed.error}`);
    }

    return {
      evaluation: mapWasmResponseToEvaluationResult(parsed),
      rimaName: parsed.rimaName,
      version: parsed.version,
      engine: 'wasm',
      evalDurationMs: lastEvalDurationMs,
      initDurationMs,
      wasmVersion,
    };
  }

  return evaluateWithTsFallback(source);
}

function evaluateWithTsFallback(source: string): WasmEvaluationMeta {
  const t0 = nowMs();
  const rima = parseV2(source);
  const evaluation = evaluateV2(rima);
  lastEvalDurationMs = Number((nowMs() - t0).toFixed(4));

  return {
    evaluation,
    rimaName: rima.name,
    version: rima.version,
    engine: 'ts-fallback',
    evalDurationMs: lastEvalDurationMs,
    initDurationMs,
    wasmVersion,
  };
}

export function getWasmEngineStats(): WasmEngineStats {
  return {
    ready: wasmReady || wasmDegraded,
    engine: wasmReady ? 'wasm' : 'ts-fallback',
    wasmVersion,
    initDurationMs,
    lastEvalDurationMs,
    lastError,
  };
}
