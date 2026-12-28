// Puente WebAssembly (Rust korivm) ↔ TypeScript para K-Script / .koko v2.0.
// Usa el motor Rust WASM como primario y cae automáticamente a TS (evaluatorV2)
// si el módulo WASM falla al cargar o instanciar.

import initWasm, {
  eval_koko,
  eval_koko_with_pk,
  korivm_version,
  type InitInput,
} from './wasm/korivm';

export function hasV3WasmSupport(): boolean {
  return typeof eval_koko_with_pk === 'function';
}
import {
  decodeBase64,
  encodeBase64,
  matchesMagicBytes,
  parseResiduoData,
  type CapaItem,
  type HistorialBlock,
  type IndexBlock,
  type ModuloItem,
  type ReferenciaResult,
  type FirmaBlock,
  type LayoutSection,
  type Manifiesto,
  type Parametro,
  type RecursosBlock,
  type ResiduoItem,
  type TelemetriaBlock,
  type TelemetriaLogEntry,
  type Vector8,
  type WeightsBlock,
} from './ast';
import type { KokoNavTree } from './navAst';
import type { KokoUiTree } from './uiAst';
import {
  evaluate as evaluateV2,
  evaluateAsync as evaluateV2Async,
  type CompressionStats,
  type EvaluateOptions,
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
  uiTree?: KokoUiTree | null;
  nav_tree?: KokoNavTree | null;
  manifiesto?: {
    tipo?: string | null;
    descripcion?: string | null;
    icono?: string | null;
    formato?: string | null;
    codificacion?: string | null;
  } | null;
  indice?: IndexBlock | null;
  historial?: HistorialBlock | null;
  recursos_declarados?: {
    memoriaMax?: string | null;
    gpuMax?: string | null;
    cpuMax?: string | null;
  } | null;
  firma?: {
    algoritmo: string;
    hash?: string | null;
    sello?: string | null;
    publicKey?: string | null;
  } | null;
  firmaVerificada?: boolean;
  composicion?: CapaItem[] | null;
  modulos?: ModuloItem[] | null;
  telemetria?: TelemetriaBlock | null;
  historial_telemetria?: Array<Omit<TelemetriaLogEntry, 'id' | 'timestamp'>> | null;
  referencia?: ReferenciaResult | null;
  referencias?: ReferenciaResult[] | null;
  snapshotCount?: number;
  canRollback?: boolean;
  residuo_renderizable?: string | null;
  residuo_audio?: string | null;
  residuo_3d?: string | null;
  residuo_caption?: string | null;
  residuo_items?: Array<{
    tipo?: string | null;
    mime?: string | null;
    data_url?: string | null;
    dataUrl?: string | null;
    caption?: string | null;
  }> | null;
  compressionStats?: CompressionStats | null;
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
let compiledWasmModule: WebAssembly.Module | null = null;

export function getCompiledWasmModule(): WebAssembly.Module | null {
  return compiledWasmModule;
}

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

  const manifiesto: Manifiesto | undefined = raw.manifiesto
    ? {
        ...(raw.manifiesto.tipo != null ? { tipo: raw.manifiesto.tipo } : {}),
        ...(raw.manifiesto.descripcion != null
          ? { descripcion: raw.manifiesto.descripcion }
          : {}),
        ...(raw.manifiesto.icono != null ? { icono: raw.manifiesto.icono } : {}),
        ...(raw.manifiesto.formato != null ? { formato: raw.manifiesto.formato } : {}),
        ...(raw.manifiesto.codificacion != null
          ? { codificacion: raw.manifiesto.codificacion }
          : {}),
      }
    : undefined;

  const payloadUrl = raw.residuo_renderizable ?? raw.residuo_audio ?? raw.residuo_3d;
  if (manifiesto?.tipo && payloadUrl) {
    const decoded = parseResiduoData(payloadUrl, manifiesto.tipo);
    const bytes = decoded?.bytes ?? new Uint8Array(0);
    const magicOk = matchesMagicBytes(manifiesto.tipo, bytes);
    if (magicOk === false) {
      throw new Error(
        `[eval] Magic Bytes mismatch: el archivo no es un ${manifiesto.tipo} válido`
      );
    }
    const fmt = manifiesto.formato?.trim().toLowerCase();
    if (fmt === 'avif' || fmt === 'webp' || fmt === 'opus' || fmt === 'aac') {
      if (matchesMagicBytes(fmt, bytes) !== true) {
        throw new Error(
          `[eval] Magic Bytes mismatch: el archivo no es un ${manifiesto.formato} válido`
        );
      }
    }
  }

  const firma: FirmaBlock | undefined = raw.firma
    ? {
        algoritmo: raw.firma.algoritmo,
        ...(raw.firma.hash != null ? { hash: raw.firma.hash } : {}),
        ...(raw.firma.sello != null ? { sello: raw.firma.sello } : {}),
        ...(raw.firma.publicKey != null ? { publicKey: raw.firma.publicKey } : {}),
      }
    : undefined;

  const recursosDeclarados: RecursosBlock | undefined = raw.recursos_declarados
    ? {
        ...(raw.recursos_declarados.memoriaMax != null
          ? { memoriaMax: raw.recursos_declarados.memoriaMax }
          : {}),
        ...(raw.recursos_declarados.gpuMax != null
          ? { gpuMax: raw.recursos_declarados.gpuMax }
          : {}),
        ...(raw.recursos_declarados.cpuMax != null
          ? { cpuMax: raw.recursos_declarados.cpuMax }
          : {}),
      }
    : undefined;

  const residuoItems: ResiduoItem[] | undefined = Array.isArray(raw.residuo_items)
    ? raw.residuo_items.map((item) => {
        const dataUrl = item.data_url ?? item.dataUrl ?? undefined;
        return {
          ...(item.tipo != null ? { tipo: item.tipo } : {}),
          ...(item.mime != null ? { mime: item.mime } : {}),
          ...(dataUrl !== undefined ? { dataUrl } : {}),
          ...(item.caption != null ? { caption: item.caption } : {}),
        };
      })
    : undefined;

  const indice: IndexBlock = raw.indice
    ? {
        modules: raw.indice.modules.map((m) => ({
          ...m,
          ...(m.descripcion != null ? { descripcion: m.descripcion } : {}),
        })),
      }
    : { modules: [] };

  const modulos: ModuloItem[] | undefined = Array.isArray(raw.modulos)
    ? raw.modulos.map((m) => ({
        ...m,
        ...(m.descripcion != null ? { descripcion: m.descripcion } : {}),
      }))
    : undefined;

  const historial: HistorialBlock | undefined = raw.historial
    ? {
        seeds: raw.historial.seeds,
        ...(raw.historial.seedEntries
          ? {
              seedEntries: raw.historial.seedEntries.map((s) => ({
                ...s,
                ...(s.resumen != null ? { resumen: s.resumen } : {}),
              })),
            }
          : {}),
      }
    : undefined;

  return {
    finalState: normalizeVector8(raw.finalState),
    poincareNorm: Number(raw.poincareNorm),
    invariantsPreserved: Boolean(raw.invariantsPreserved),
    topology,
    weights: raw.weights ?? undefined,
    layout: Array.isArray(raw.layout) ? raw.layout : [],
    ...(raw.uiTree ? { uiTree: raw.uiTree } : {}),
    ...(raw.nav_tree
      ? {
          nav_tree: {
            nodes: raw.nav_tree.nodes.map((n) => ({
              id: n.id,
              ...(n.padre != null ? { padre: n.padre } : {}),
              posicion: { ...n.posicion },
              ...(n.icono != null ? { icono: n.icono } : {}),
              ...(n.descripcion != null ? { descripcion: n.descripcion } : {}),
              ...(n.contenido != null ? { contenido: n.contenido } : {}),
              hijos: Array.isArray(n.hijos) ? [...n.hijos] : [],
              editable: Boolean(n.editable),
            })),
            ...(raw.nav_tree.root_node != null ? { root_node: raw.nav_tree.root_node } : {}),
          },
        }
      : {}),
    ...(manifiesto ? { manifiesto } : {}),
    indice,
    ...(historial ? { historial } : {}),
    ...(recursosDeclarados ? { recursos_declarados: recursosDeclarados } : {}),
    ...(firma ? { firma } : {}),
    firmaVerificada: Boolean(raw.firmaVerificada),
    ...(Array.isArray(raw.composicion)
      ? { composicion: raw.composicion, capas: raw.composicion }
      : {}),
    ...(modulos ? { modulos } : {}),
    ...(raw.telemetria ? { telemetria: raw.telemetria } : {}),
    historial_telemetria: Array.isArray(raw.historial_telemetria)
      ? raw.historial_telemetria.map((e, idx) => ({
          id: `wasm_tel_${idx}`,
          timestamp: Date.now(),
          modulo: e.modulo,
          dato: e.dato,
          destino: e.destino,
          protocolo: e.protocolo,
          permitido: Boolean(e.permitido),
          motivo: e.motivo,
        }))
      : [],
    ...(raw.referencia ? { referencia: raw.referencia } : {}),
    ...(Array.isArray(raw.referencias) ? { referencias: raw.referencias } : {}),
    ...(raw.snapshotCount !== undefined ? { snapshotCount: raw.snapshotCount } : {}),
    ...(raw.canRollback !== undefined ? { canRollback: raw.canRollback } : {}),
    residuo_renderizable: raw.residuo_renderizable ?? undefined,
    residuo_audio: raw.residuo_audio ?? undefined,
    residuo_3d: raw.residuo_3d ?? undefined,
    ...(raw.residuo_caption != null ? { residuo_caption: raw.residuo_caption } : {}),
    ...(residuoItems && residuoItems.length > 0 ? { residuo_items: residuoItems } : {}),
    ...(raw.compressionStats ? { compressionStats: raw.compressionStats } : {}),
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
      let resolvedInput: InitInput | undefined = moduleOrPath;
      if (moduleOrPath instanceof WebAssembly.Module) {
        compiledWasmModule = moduleOrPath;
      } else if (
        moduleOrPath instanceof ArrayBuffer ||
        ArrayBuffer.isView(moduleOrPath)
      ) {
        compiledWasmModule = await WebAssembly.compile(moduleOrPath as BufferSource);
        resolvedInput = compiledWasmModule;
      } else if (
        compiledWasmModule === null &&
        typeof window !== 'undefined' &&
        typeof fetch === 'function'
      ) {
        const targetUrl =
          moduleOrPath === undefined
            ? new URL('./wasm/korivm_bg.wasm', import.meta.url)
            : typeof moduleOrPath === 'string' || moduleOrPath instanceof URL
              ? moduleOrPath
              : null;
        if (targetUrl) {
          try {
            const resp = await fetch(targetUrl);
            if (resp.ok) {
              const bytes = await resp.arrayBuffer();
              compiledWasmModule = await WebAssembly.compile(bytes);
              resolvedInput = compiledWasmModule;
            }
          } catch {
            // Dejar que initWasm maneje la carga estándar si fetch falla
          }
        }
      }

      await initWasm(
        resolvedInput !== undefined ? { module_or_path: resolvedInput } : undefined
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
export async function evaluateKokoWasm(
  source: string,
  pkOrOptions?: Uint8Array | EvaluateOptions
): Promise<EvaluationResult> {
  const { evaluation } = await evaluateKokoWasmWithMeta(source, pkOrOptions);
  return evaluation;
}

/**
 * Variante con telemetría de ejecución (`engine`, `evalDurationMs`, `rimaName`).
 */
export async function evaluateKokoWasmWithMeta(
  source: string,
  pkOrOptions?: Uint8Array | EvaluateOptions
): Promise<WasmEvaluationMeta> {
  const expectedPublicKey =
    pkOrOptions instanceof Uint8Array ? pkOrOptions : pkOrOptions?.expectedPublicKey;
  const hasRuntimeCapabilities =
    pkOrOptions !== undefined &&
    !(pkOrOptions instanceof Uint8Array) &&
    pkOrOptions.runtimeCapabilities !== undefined;
  if (
    hasRuntimeCapabilities ||
    source.includes('COMPOSICION') ||
    source.includes('MODULO') ||
    source.includes('MODULOS') ||
    source.includes('CAPA:') ||
    source.includes('REFERENCIA') ||
    source.includes('SNAPSHOT') ||
    /\bRECURSOS\s*:/i.test(source) ||
    /\bINDICE\s*:/i.test(source) ||
    /\bHISTORIAL\s*:/i.test(source) ||
    /\bSEED\s*:/i.test(source) ||
    /\b(?:CAPACIDADES|PUEDE_LLAMAR|NO_PUEDE_LLAMAR|LLAMAR)\s*:/i.test(source) ||
    /\bTELEMETR[IÍ]A\s*:/i.test(source) ||
    /\bCodificaci[oó]n\s*\[/i.test(source) ||
    /\bUi\s*:/i.test(source) ||
    /\[(?:\^|\^S|<\||<\|T|□|\|>|v)\]/.test(source)
  ) {
    return evaluateWithTsFallback(source, pkOrOptions);
  }

  const ready = await initWasmEngine();

  if (ready) {
    const t0 = nowMs();
    let jsonStr: string;
    try {
      jsonStr =
        expectedPublicKey && typeof eval_koko_with_pk === 'function'
          ? eval_koko_with_pk(source, encodeBase64(expectedPublicKey))
          : eval_koko(source);
    } catch (wasmTrap) {
      wasmReady = false;
      wasmDegraded = true;
      lastError = wasmTrap instanceof Error ? wasmTrap.message : String(wasmTrap);
      console.warn('[wasmBridge] Error en runtime WASM; cambiando a fallback TS:', lastError);
      return evaluateWithTsFallback(source, pkOrOptions);
    }

    const parsed = JSON.parse(jsonStr) as RawWasmResponse;
    lastEvalDurationMs = Number((nowMs() - t0).toFixed(4));

    if (!parsed.ok) {
      throw new Error(`[${parsed.stage}] ${parsed.error}`);
    }

    const evaluation = mapWasmResponseToEvaluationResult(parsed);
    if (expectedPublicKey) {
      const pkB64 = evaluation.firma?.publicKey;
      const decodedPk = pkB64 ? decodeBase64(pkB64) : null;
      if (
        !evaluation.firmaVerificada ||
        (decodedPk &&
          (decodedPk.length !== expectedPublicKey.length ||
            !decodedPk.every((b, i) => b === expectedPublicKey[i])))
      ) {
        throw new Error(
          '[eval] Archivo adulterado o firma inválida (PublicKey no coincide con la esperada)'
        );
      }
    }

    return {
      evaluation,
      rimaName: parsed.rimaName,
      version: parsed.version,
      engine: 'wasm',
      evalDurationMs: lastEvalDurationMs,
      initDurationMs,
      wasmVersion,
    };
  }

  return evaluateWithTsFallback(source, pkOrOptions);
}

async function evaluateWithTsFallback(
  source: string,
  pkOrOptions?: Uint8Array | EvaluateOptions
): Promise<WasmEvaluationMeta> {
  const t0 = nowMs();
  const rima = parseV2(source);
  const hasModules = rima.statements.some((s) => s.node.kind === 'Modulos');
  let evaluation: EvaluationResult;
  if (hasModules) {
    const baseOpts: EvaluateOptions =
      pkOrOptions instanceof Uint8Array
        ? { expectedPublicKey: pkOrOptions }
        : { ...(pkOrOptions ?? {}) };
    const evalOpts: EvaluateOptions = {
      ...baseOpts,
      wasmModule:
        baseOpts.wasmModule !== undefined ? baseOpts.wasmModule : compiledWasmModule,
    };
    evaluation = await evaluateV2Async(rima, evalOpts);
  } else {
    evaluation = evaluateV2(rima, pkOrOptions);
  }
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
