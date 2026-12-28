// Módulo `evaluatorV2`: ejecuta un AST `Rima` produciendo un estado 8D + diagnósticos.
// Port directo de `korivm/src/kscript/evaluator.rs` a TypeScript estricto.
// Alineado con `src/kscript/ast.ts`, `parserV2.ts` y `dictionary.ts`.

import type {
  Rima,
  Statement,
  Command,
  Parametro,
  InvariantExpr,
  FirmaBlock,
  CapaItem,
  ModuloItem,
  ModuleCallExpr,
  Manifiesto,
  IndexBlock,
  HistorialBlock,
  RecursosBlock,
  ReferenciaBlock,
  ReferenciaResult,
  SnapshotBlock,
  WeightsBlock,
  Vector8,
  LayoutSection,
  Seed,
  SeedChange,
  TelemetriaBlock,
  TelemetriaDestino,
  DatoPermitido,
  TelemetriaWhitelistEntry,
  TelemetriaLogEntry,
  ResiduoItem,
} from './ast';
import {
  buildTelemetriaWhitelist,
  canonicalSeedPayload,
  computeIndiceRoot,
  computeModuleHash,
  decodeBase64,
  encodeBase64,
  formatBytesHuman,
  matchesMagicBytes,
  normalizeBlake3Hash,
  normalizeBlake3Prefixed,
  parseCpuPercent,
  parseMemoryBudgetBytes,
  parseResiduoData,
  sniff3dMime,
  sniffAudioMime,
  sniffImageMime,
  validateWeightsSum,
} from './ast';
import { KSCRIPT_VERBS } from './dictionary';
import { MLDSA44Engine, Blake3, type MLDSAPrivateKey } from '../koko/crypto';
import { ParserV2 } from './parserV2';
import { decompressBytesGzipSync, isGzipCodificacion } from '../lib/kokoCompression';
import {
  cloneNavNode,
  type KokoNavTree,
  type NavNode,
} from './navAst';
import {
  buildUiTreeFromSections,
  type KokoUiSection,
  type KokoUiTree,
} from './uiAst';
import {
  killWorker,
  runHeavyCpuWorkload,
  sendToWorker,
  spawnModuleWorker,
  type WorkerErrorReport,
  type WorkerPartialEvaluation,
} from './workerRuntime';

// ============================================================================
// VALORES
// ============================================================================

export type Value =
  | { kind: 'Null' }
  | { kind: 'Bool'; value: boolean }
  | { kind: 'Integer'; value: number }
  | { kind: 'Number'; value: number }
  | { kind: 'String'; value: string }
  | { kind: 'Vector8'; value: Vector8 }
  | { kind: 'Array'; value: Value[] }
  | { kind: 'Effect'; effectType: string; payload: string };

export function valueKindName(v: Value): string {
  switch (v.kind) {
    case 'Null':
      return 'Null';
    case 'Bool':
      return 'Bool';
    case 'Integer':
      return 'Integer';
    case 'Number':
      return 'Number';
    case 'String':
      return 'String';
    case 'Vector8':
      return 'Vector8';
    case 'Array':
      return 'Array';
    case 'Effect':
      return 'Effect';
  }
}

// ============================================================================
// ERRORES
// ============================================================================

export type EvalErrorDetail =
  | { kind: 'InvariantViolation'; name: string; expected: string; actual: number }
  | { kind: 'PoincareViolation'; norm: number }
  | { kind: 'EthicsFloorViolation'; floor: number; actual: number }
  | { kind: 'WeightsInvalid'; message: string }
  | { kind: 'ManifestMismatch'; expected: string; actual?: string }
  | { kind: 'MagicBytesMismatch'; tipo: string }
  | { kind: 'InvalidCompression'; reason: string }
  | { kind: 'InvalidSignature'; reason: string }
  | { kind: 'ReferenceNotFound'; archivo: string }
  | { kind: 'InsufficientResources'; required: string; available: string }
  | { kind: 'IndexModuleNotFound'; name: string }
  | { kind: 'IndexHashMismatch'; name: string; expected: string; actual: string }
  | { kind: 'IndexDependencyNotFound'; module: string; dep: string }
  | { kind: 'IndexCycleDetected'; module: string }
  | { kind: 'CapabilityDenied'; module: string; capability: string }
  | { kind: 'CallNotAllowed'; module: string; action: string }
  | { kind: 'ExplicitlyForbidden'; module: string; action: string }
  | { kind: 'TelemetryRequired'; modulo: string; action: string }
  | { kind: 'TelemetryViolation'; modulo: string; dato: string; destino: string; motivo: string }
  | { kind: 'NavDuplicateNode'; id: string }
  | { kind: 'NavParentNotFound'; node: string; parent: string }
  | { kind: 'NavChildNotFound'; node: string; child: string }
  | { kind: 'NavCycleDetected'; node: string }
  | { kind: 'NavReferenceNotFound'; node: string; refKind: string; target: string }
  | { kind: 'NotImplemented'; verb: string; subject: string }
  | { kind: 'UnknownVerb'; verb: string }
  | { kind: 'Other'; message: string };

function formatEvalError(d: EvalErrorDetail): string {
  switch (d.kind) {
    case 'InvariantViolation':
      return `invariante '${d.name}' violado: esperado ${d.expected}, obtenido ${d.actual}`;
    case 'PoincareViolation':
      return `norma de Poincaré ${d.norm.toFixed(4)} excede el límite 0.999`;
    case 'EthicsFloorViolation':
      return `piso ético ${d.floor.toFixed(2)} violado (actual: ${d.actual.toFixed(2)})`;
    case 'WeightsInvalid':
      return `pesos inválidos: ${d.message}`;
    case 'ManifestMismatch':
      return d.actual !== undefined
        ? `inconsistencia de seguridad: MANIFIESTO declara Tipo["${d.expected}"] pero RESIDUO tiene Tipo["${d.actual}"]`
        : `inconsistencia de seguridad: MANIFIESTO declara Tipo["${d.expected}"] pero RESIDUO no declara Tipo`;
    case 'MagicBytesMismatch':
      return `Magic Bytes mismatch: el archivo no es un ${d.tipo} válido`;
    case 'InvalidCompression':
      return `Compresión inválida: ${d.reason}`;
    case 'InvalidSignature':
      return `Archivo adulterado o firma inválida (${d.reason})`;
    case 'ReferenceNotFound':
      return `referencia a Design System no encontrada: '${d.archivo}'`;
    case 'InsufficientResources':
      return `Recursos insuficientes: el archivo requiere ${d.required}, el dispositivo tiene ${d.available}`;
    case 'IndexModuleNotFound':
      return `módulo '${d.name}' declarado en INDICE no existe en el archivo`;
    case 'IndexHashMismatch':
      return `hash BLAKE3 de módulo '${d.name}' no coincide con INDICE (esperado ${d.expected}, obtenido ${d.actual})`;
    case 'IndexDependencyNotFound':
      return `dependencia '${d.dep}' del módulo '${d.module}' en INDICE no existe`;
    case 'IndexCycleDetected':
      return `ciclo detectado en grafo de dependencias INDICE en módulo '${d.module}'`;
    case 'CapabilityDenied':
      return `capacidad '${d.capability}' denegada para el módulo '${d.module}'`;
    case 'CallNotAllowed':
      return `llamada '${d.action}' no permitida para el módulo '${d.module}' (ausente en PUEDE_LLAMAR)`;
    case 'ExplicitlyForbidden':
      return `llamada '${d.action}' explícitamente prohibida para el módulo '${d.module}' (NO_PUEDE_LLAMAR)`;
    case 'TelemetryRequired':
      return `red bloqueada para módulo '${d.modulo}': el archivo no declara bloque TELEMETRIA para '${d.action}'`;
    case 'TelemetryViolation':
      return `violación de telemetría en '${d.modulo}': dato '${d.dato}' -> '${d.destino}' (${d.motivo})`;
    case 'NavDuplicateNode':
      return `nodo de navegación duplicado: '${d.id}'`;
    case 'NavParentNotFound':
      return `nodo padre '${d.parent}' referenciado por '${d.node}' no existe`;
    case 'NavChildNotFound':
      return `nodo hijo '${d.child}' declarado por '${d.node}' no existe`;
    case 'NavCycleDetected':
      return `ciclo detectado en árbol de navegación NODO en '${d.node}'`;
    case 'NavReferenceNotFound':
      return `referencia ${d.refKind} '${d.target}' en NODO '${d.node}' no existe`;
    case 'NotImplemented':
      return `verbo '${d.verb}' sobre sujeto '${d.subject}' no implementado en MVP`;
    case 'UnknownVerb':
      return `verbo desconocido: '${d.verb}'`;
    case 'Other':
      return d.message;
  }
}

export class EvalError extends Error {
  public readonly detail: EvalErrorDetail;

  constructor(detail: EvalErrorDetail) {
    super(formatEvalError(detail));
    this.name = 'EvalError';
    this.detail = detail;
  }
}

// ============================================================================
// CONTEXTO DE EJECUCIÓN
// ============================================================================

export type LayoutTree =
  | { kind: 'Map'; sections: LayoutSection[] }
  | {
      kind: 'Grid';
      orientation: 'Vertical' | 'Horizontal' | 'WithColumns';
      columns?: number;
      cells: Array<{ label: string; value: Value; weight?: number }>;
    };

export interface SnapshotRecord {
  label?: string;
  state: Vector8;
  topology: Map<string, Parametro>;
  referencia?: ReferenciaResult;
  referencias: ReferenciaResult[];
}

export interface RuntimeCapabilities {
  maxMemory?: string | number;
  maxGpu?: string | number;
  maxCpuPercent?: number;
}

export interface EvaluateOptions {
  expectedPublicKey?: Uint8Array;
  references?: Record<string, string>;
  runtimeCapabilities?: RuntimeCapabilities;
  wasmModule?: WebAssembly.Module | null;
  useWorkers?: boolean;
  onWorkerError?: (report: WorkerErrorReport) => void;
}

const DEFAULT_MASTER_BRAND_KOKO = `RIMA: MasterBrand_DesignSystem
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

const CUSTOM_DESIGN_SYSTEM_REGISTRY = new Map<string, string>([
  ['ayni_master_brand.koko', DEFAULT_MASTER_BRAND_KOKO],
  ['master_brand.koko', DEFAULT_MASTER_BRAND_KOKO],
  ['mi_marca.koko', DEFAULT_MASTER_BRAND_KOKO],
]);

export function registerDesignSystem(archivo: string, source: string): void {
  const clean = archivo.trim();
  if (!clean) return;
  CUSTOM_DESIGN_SYSTEM_REGISTRY.set(clean, source);
  const base = clean.split(/[\\/]/).pop();
  if (base) {
    CUSTOM_DESIGN_SYSTEM_REGISTRY.set(base, source);
  }
}

export function getBuiltinDesignSystems(): Record<string, string> {
  return Object.fromEntries(CUSTOM_DESIGN_SYSTEM_REGISTRY.entries());
}

export interface ExecutionContext {
  state: Vector8;
  invariants: InvariantExpr[];
  frequencies: number[];
  weights?: WeightsBlock;
  topology: Map<string, Parametro>;
  variables: Map<string, Value>;
  layout: LayoutSection[];
  layoutTrees: LayoutTree[];
  uiSections: KokoUiSection[];
  navNodes: NavNode[];
  navTree?: KokoNavTree;
  manifiesto?: Manifiesto;
  indice: IndexBlock;
  historial?: HistorialBlock;
  recursosDeclarados?: RecursosBlock;
  runtimeCapabilities?: RuntimeCapabilities;
  composicion: CapaItem[];
  modulos: ModuloItem[];
  moduleCalls: ModuleCallExpr[];
  telemetria?: TelemetriaBlock;
  historial_telemetria: TelemetriaLogEntry[];
  referencia?: ReferenciaResult;
  referencias: ReferenciaResult[];
  snapshots: SnapshotRecord[];
  referencesRegistry: Map<string, string>;
  visitedRefs: Set<string>;
  firma?: FirmaBlock;
  firmaCount: number;
  firmaVerificada: boolean;
  residuoRenderizable?: string;
  residuoAudio?: string;
  residuo3d?: string;
  residuoCaption?: string;
  residuoItems: ResiduoItem[];
  residuoIds: Set<string>;
  hasResidue: boolean;
  residueTipo?: string;
  residueBytes?: Uint8Array;
  residueDecodeFailed: boolean;
  compressionStats?: CompressionStats;
  workerStats?: WorkerExecutionStats;
  lastResult: Value;
  history: string[];
}

export interface WorkerExecutionStats {
  spawnedCount: number;
  completedCount: number;
  failedCount: number;
  totalWallTimeMs: number;
  parallelSpeedup?: boolean;
}

export interface CompressionStats {
  codificacion: string;
  compressedBytes: number;
  decompressedBytes: number;
  ratioPct: number;
}

export function createContext(): ExecutionContext {
  return {
    // [c, t, s, ch, et, en, res, inc]
    state: [0, 0, 0, 0, 0.85, 0, 0.5, 0],
    invariants: [],
    frequencies: [0.174, 0.285, 0.396, 0.417, 0.432, 0.528, 0.639, 0.741, 0.852, 0.963],
    weights: undefined,
    topology: new Map(),
    variables: new Map(),
    layout: [],
    layoutTrees: [],
    uiSections: [],
    navNodes: [],
    navTree: undefined,
    manifiesto: undefined,
    indice: { modules: [] },
    historial: undefined,
    recursosDeclarados: undefined,
    runtimeCapabilities: undefined,
    composicion: [],
    modulos: [],
    moduleCalls: [],
    telemetria: undefined,
    historial_telemetria: [],
    referencia: undefined,
    referencias: [],
    snapshots: [],
    referencesRegistry: new Map(CUSTOM_DESIGN_SYSTEM_REGISTRY),
    visitedRefs: new Set(),
    firma: undefined,
    firmaCount: 0,
    firmaVerificada: false,
    residuoRenderizable: undefined,
    residuoAudio: undefined,
    residuo3d: undefined,
    residuoCaption: undefined,
    residuoItems: [],
    residuoIds: new Set(),
    hasResidue: false,
    residueTipo: undefined,
    residueBytes: undefined,
    residueDecodeFailed: false,
    compressionStats: undefined,
    workerStats: undefined,
    lastResult: { kind: 'Null' },
    history: [],
  };
}

// ============================================================================
// RESULTADO
// ============================================================================

export interface EvaluationResult {
  finalState: Vector8;
  poincareNorm: number;
  invariantsPreserved: boolean;
  topology: Map<string, Parametro>;
  weights?: WeightsBlock;
  layout?: LayoutSection[];
  layoutTrees?: LayoutTree[];
  uiTree?: KokoUiTree;
  nav_tree?: KokoNavTree;
  manifiesto?: Manifiesto;
  indice: IndexBlock;
  historial?: HistorialBlock;
  recursos_declarados?: RecursosBlock;
  composicion?: CapaItem[];
  capas?: CapaItem[];
  modulos?: ModuloItem[];
  telemetria?: TelemetriaBlock;
  historial_telemetria: TelemetriaLogEntry[];
  referencia?: ReferenciaResult;
  referencias?: ReferenciaResult[];
  snapshotCount?: number;
  canRollback?: boolean;
  firma?: FirmaBlock;
  firmaVerificada?: boolean;
  residuo_renderizable?: string;
  residuo_audio?: string;
  residuo_3d?: string;
  residuo_caption?: string;
  residuo_items?: ResiduoItem[];
  compressionStats?: CompressionStats;
  workerStats?: WorkerExecutionStats;
  lastValue: Value;
  history: string[];
}

// ============================================================================
// HELPERS
// ============================================================================

const POINCARE_LIMIT = 0.999;
const POINCARE_SAFE_RADIUS = 0.998999;

/** Proyecta las 4 primeras coords al disco de Poincaré (radio seguro 0.998999). */
function projectOntoDisk(state: Vector8): void {
  const norm = Math.sqrt(
    state[0] ** 2 + state[1] ** 2 + state[2] ** 2 + state[3] ** 2
  );
  if (norm >= POINCARE_LIMIT) {
    const factor = POINCARE_SAFE_RADIUS / norm;
    for (let d = 0; d < 4; d++) {
      state[d] *= factor;
    }
  }
}

function enforceEthicsFloor(state: Vector8, floor: number): void {
  state[4] = Math.max(state[4], floor);
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

/** Normaliza Hz al rango [0, 1] usando la tabla Solfeggio. */
export function normalizeSolfeggio(hz: number): number {
  const TABLE: ReadonlyArray<readonly [number, number]> = [
    [174.0, 0.0],
    [285.0, 0.125],
    [396.0, 0.25],
    [417.0, 0.375],
    [528.0, 0.5],
    [639.0, 0.625],
    [741.0, 0.75],
    [852.0, 0.875],
    [963.0, 1.0],
  ];
  let best = TABLE[0];
  let bestDist = Math.abs(best[0] - hz);
  for (const row of TABLE) {
    const d = Math.abs(row[0] - hz);
    if (d < bestDist) {
      bestDist = d;
      best = row;
    }
  }
  return best[1];
}

function paramToValue(p: Parametro): Value {
  switch (p.kind) {
    case 'Integer':
      return { kind: 'Integer', value: p.value };
    case 'Number':
    case 'Hertz':
      return { kind: 'Number', value: p.value };
    case 'String':
    case 'Identifier':
      return { kind: 'String', value: p.value };
    case 'Reference':
      return { kind: 'String', value: `@${p.value}` };
    case 'Array':
      return { kind: 'Array', value: p.value.map(paramToValue) };
    case 'KeyValue':
      return {
        kind: 'String',
        value: `${p.value.key}:${paramValueToString(p.value.value)}`,
      };
    case 'BinaryOp':
      return { kind: 'Null' };
    case 'ResiduoData':
      return {
        kind: 'String',
        value: `data:${p.value.mimeType};base64,${p.value.base64}`,
      };
  }
}

function paramValueToString(p: Parametro): string {
  switch (p.kind) {
    case 'Integer':
    case 'Number':
    case 'Hertz':
      return String(p.value);
    case 'String':
    case 'Identifier':
    case 'Reference':
      return p.value;
    case 'Array':
      return `[${p.value.map(paramValueToString).join(', ')}]`;
    case 'KeyValue':
      return `${p.value.key}:${paramValueToString(p.value.value)}`;
    case 'BinaryOp':
      return '(expr)';
    case 'ResiduoData':
      return `data:${p.value.mimeType};base64,${p.value.base64}`;
  }
}

function cloneLayoutSections(sections: LayoutSection[]): LayoutSection[] {
  return sections.map((s) => ({
    name: s.name,
    isLeaf: s.isLeaf,
    children: cloneLayoutSections(s.children),
  }));
}

function cloneParametro(p: Parametro): Parametro {
  switch (p.kind) {
    case 'Array':
      return { kind: 'Array', value: p.value.map(cloneParametro) };
    case 'KeyValue':
      return {
        kind: 'KeyValue',
        value: { key: p.value.key, value: cloneParametro(p.value.value) },
      };
    case 'BinaryOp':
      return {
        kind: 'BinaryOp',
        op: p.op,
        left: cloneParametro(p.left),
        right: cloneParametro(p.right),
      };
    case 'ResiduoData':
      return {
        kind: 'ResiduoData',
        value: {
          mimeType: p.value.mimeType,
          base64: p.value.base64,
          bytes: new Uint8Array(p.value.bytes),
        },
      };
    default:
      return { ...p };
  }
}

function cloneTopologyMap(map: Map<string, Parametro>): Map<string, Parametro> {
  const out = new Map<string, Parametro>();
  for (const [k, v] of map.entries()) {
    out.set(k, cloneParametro(v));
  }
  return out;
}

function cloneReferenciaResult(r: ReferenciaResult): ReferenciaResult {
  return {
    archivo: r.archivo,
    importar: [...r.importar],
    importedKeys: [...r.importedKeys],
  };
}

function captureSnapshot(ctx: ExecutionContext, label?: string): void {
  ctx.snapshots.push({
    ...(label !== undefined ? { label } : {}),
    state: [...ctx.state] as Vector8,
    topology: cloneTopologyMap(ctx.topology),
    ...(ctx.referencia ? { referencia: cloneReferenciaResult(ctx.referencia) } : {}),
    referencias: ctx.referencias.map(cloneReferenciaResult),
  });
  ctx.history.push(
    `SNAPSHOT${label ? ` (${label})` : ''}: estado 8D y ${ctx.topology.size} topológicos guardados`
  );
}

function resolveReferenceSource(ctx: ExecutionContext, archivo: string): string | undefined {
  const trimmed = archivo.trim();
  const candidates = [
    trimmed,
    trimmed.replace(/^\.\//, '').replace(/^\//, ''),
    trimmed.split(/[\\/]/).pop() ?? trimmed,
  ];
  for (const cand of candidates) {
    const found = ctx.referencesRegistry.get(cand);
    if (found !== undefined) return found;
  }
  const lowerCandidates = candidates.map((c) => c.toLowerCase());
  for (const [k, v] of ctx.referencesRegistry.entries()) {
    const kl = k.toLowerCase();
    const base = (k.split(/[\\/]/).pop() ?? k).toLowerCase();
    if (lowerCandidates.includes(kl) || lowerCandidates.includes(base)) {
      return v;
    }
  }
  return undefined;
}

// ============================================================================
// EVALUADOR
// ============================================================================

export class Evaluator {
  public static evaluate(
    rima: Rima,
    pkOrOptions?: Uint8Array | EvaluateOptions
  ): EvaluationResult {
    const ctx = Evaluator.evaluateToContext(rima, pkOrOptions);
    return Evaluator.contextToResult(ctx);
  }

  public static async evaluateAsync(
    rima: Rima,
    pkOrOptions?: Uint8Array | EvaluateOptions
  ): Promise<EvaluationResult> {
    const options =
      pkOrOptions && !(pkOrOptions instanceof Uint8Array) ? pkOrOptions : undefined;
    const expectedPublicKey =
      pkOrOptions instanceof Uint8Array ? pkOrOptions : options?.expectedPublicKey;

    const ctx = Evaluator.prepareEvaluationContext(rima, pkOrOptions);
    await Evaluator.executeActiveModulesAsync(rima, ctx, options);
    Evaluator.finalizeEvaluationContext(rima, ctx, expectedPublicKey);
    return Evaluator.contextToResult(ctx);
  }

  public static evaluateToContext(
    rima: Rima,
    pkOrOptions?: Uint8Array | EvaluateOptions
  ): ExecutionContext {
    const expectedPublicKey =
      pkOrOptions instanceof Uint8Array ? pkOrOptions : pkOrOptions?.expectedPublicKey;
    const ctx = Evaluator.prepareEvaluationContext(rima, pkOrOptions);
    Evaluator.finalizeEvaluationContext(rima, ctx, expectedPublicKey);
    return ctx;
  }

  private static prepareEvaluationContext(
    rima: Rima,
    pkOrOptions?: Uint8Array | EvaluateOptions
  ): ExecutionContext {
    const extraRefs =
      pkOrOptions && !(pkOrOptions instanceof Uint8Array) ? pkOrOptions.references : undefined;
    const runtimeCaps =
      pkOrOptions && !(pkOrOptions instanceof Uint8Array)
        ? pkOrOptions.runtimeCapabilities
        : undefined;

    const ctx = createContext();
    ctx.runtimeCapabilities = runtimeCaps;
    if (extraRefs) {
      for (const [k, v] of Object.entries(extraRefs)) {
        ctx.referencesRegistry.set(k, v);
        const base = k.split(/[\\/]/).pop();
        if (base) {
          ctx.referencesRegistry.set(base, v);
        }
      }
    }

    // Fase 0: leer INDICE primero (Merkle DAG) antes de procesar el resto
    for (const stmt of rima.statements) {
      if (stmt.node.kind === 'Index') {
        ctx.indice.modules.push(...stmt.node.index.modules.map((m) => ({ ...m, deps: [...m.deps] })));
        ctx.history.push(`indice: ${stmt.node.index.modules.length} módulos indexados`);
      }
    }

    // Fase 1: procesar statements declarativos y commands
    for (const stmt of rima.statements) {
      Evaluator.executeStatement(ctx, stmt);
    }

    return ctx;
  }

  private static finalizeEvaluationContext(
    rima: Rima,
    ctx: ExecutionContext,
    expectedPublicKey?: Uint8Array
  ): void {
    // Fase 2: validar presupuestos RECURSOS, INDICE, capacidades, invariantes, Manifiesto <-> Residuo y FIRMA
    Evaluator.validateRecursos(ctx);
    Evaluator.validateIndice(ctx);
    Evaluator.validateNavTree(ctx);
    Evaluator.validateModuleCalls(ctx);
    Evaluator.validateInvariants(ctx);
    Evaluator.validateManifiesto(ctx);
    Evaluator.validateFirma(rima, ctx, expectedPublicKey);

    // Fase 3: piso ético global (0.85)
    if (ctx.state[4] < 0.85) {
      throw new EvalError({
        kind: 'EthicsFloorViolation',
        floor: 0.85,
        actual: ctx.state[4],
      });
    }

    // Fase 4: norma de Poincaré
    const poincareNorm = Math.sqrt(
      ctx.state[0] ** 2 + ctx.state[1] ** 2 + ctx.state[2] ** 2 + ctx.state[3] ** 2
    );
    if (poincareNorm >= POINCARE_LIMIT) {
      throw new EvalError({ kind: 'PoincareViolation', norm: poincareNorm });
    }
  }

  private static async executeActiveModulesAsync(
    rima: Rima,
    ctx: ExecutionContext,
    options?: EvaluateOptions
  ): Promise<void> {
    const activeModules = ctx.modulos.filter((m) => !m.lazy);
    if (activeModules.length === 0) return;

    const useWorkers = options?.useWorkers !== false;
    const wasmModule = options?.wasmModule ?? null;
    const sandboxedModules = useWorkers ? activeModules.filter((m) => m.sandbox) : [];
    const mainModules = activeModules.filter((m) => !m.sandbox || !useWorkers);

    const nowFn = () =>
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();

    let completedCount = 0;
    let failedCount = 0;

    // 1. Pre-instanciar todos los Workers aislados para módulos Sandbox[true]
    const preparedWorkers = await Promise.all(
      sandboxedModules.map(async (mod, idx) => {
        const workerId = `${rima.name}:${mod.nombre}:${idx}`;
        mod.executionTarget = 'worker';
        mod.workerId = workerId;
        try {
          await spawnModuleWorker(
            workerId,
            wasmModule,
            {
              state: [...ctx.state] as Vector8,
              ...(ctx.telemetria ? { telemetria: ctx.telemetria } : {}),
            },
            {
              onError: options?.onWorkerError,
            }
          );
          return { mod, idx, workerId, spawnError: null as string | null };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return { mod, idx, workerId, spawnError: msg };
        }
      })
    );

    const tExecStart = nowFn();

    // 2. Despachar EXEC_MODULE por postMessage (Transferable) en paralelo hacia los Workers
    const workerTasks = preparedWorkers.map(async ({ mod, idx, workerId, spawnError }) => {
      if (spawnError !== null) {
        mod.estado = 'failed';
        mod.activo = false;
        mod.error = spawnError;
        failedCount += 1;
        ctx.topology.set(`worker_${mod.nombre}_status`, { kind: 'String', value: 'failed' });
        ctx.history.push(`worker[${mod.nombre}]: fallo aislado (${spawnError})`);
        return;
      }

      try {
        const encoder = new TextEncoder();
        const nameBytes = encoder.encode(mod.nombre).slice(0, 14);
        const payloadBytes = new Uint8Array(2 + nameBytes.length);
        payloadBytes[0] = (idx + 1) & 0xff;
        payloadBytes[1] = mod.z & 0xff;
        payloadBytes.set(nameBytes, 2);

        const response = await sendToWorker(workerId, {
          type: 'EXEC_MODULE',
          module: mod,
          state: [...ctx.state] as Vector8,
          ...(ctx.telemetria ? { telemetria: ctx.telemetria } : {}),
          payloadBuffer: payloadBytes.buffer,
        });

        const partial: WorkerPartialEvaluation | undefined = response.partial;
        mod.estado = 'activo';
        mod.activo = true;
        mod.executionTarget = 'worker';
        mod.workerId = workerId;
        mod.durationMs = partial?.durationMs;
        delete mod.error;

        if (partial) {
          for (const [key, val] of partial.topologyEntries ?? []) {
            if (typeof val === 'number') {
              ctx.topology.set(
                key,
                Number.isInteger(val) ? { kind: 'Integer', value: val } : { kind: 'Number', value: val }
              );
            } else if (val !== undefined) {
              ctx.topology.set(key, { kind: 'String', value: String(val) });
            }
          }
          for (const [key, val] of partial.variables ?? []) {
            if (typeof val === 'number') {
              ctx.variables.set(
                key,
                Number.isInteger(val) ? { kind: 'Integer', value: val } : { kind: 'Number', value: val }
              );
            } else if (val !== undefined) {
              ctx.variables.set(key, { kind: 'String', value: String(val) });
            }
          }
          if (partial.telemetriaEvents && partial.telemetriaEvents.length > 0) {
            ctx.historial_telemetria.push(...partial.telemetriaEvents);
          }
          for (const line of partial.history) {
            ctx.history.push(line);
          }
        }
        completedCount += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        mod.estado = 'failed';
        mod.activo = false;
        mod.executionTarget = 'worker';
        mod.workerId = workerId;
        mod.error = msg;
        failedCount += 1;
        ctx.topology.set(`worker_${mod.nombre}_status`, { kind: 'String', value: 'failed' });
        ctx.history.push(`worker[${mod.nombre}]: fallo aislado (${msg})`);
      } finally {
        await killWorker(workerId);
      }
    });

    // Asegurar que los mensajes EXEC_MODULE se envíen a los Worker threads antes de trabajo CPU en el hilo principal
    if (preparedWorkers.length > 0) {
      await Promise.resolve();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }

    // 3. Ejecutar módulos no-sandbox (Sandbox[false]) en el hilo principal en paralelo con los Workers
    for (const mod of mainModules) {
      mod.executionTarget = 'main';
      if (/heavy\s*:|compute\s*:/i.test(mod.recurso)) {
        const work = runHeavyCpuWorkload(mod.recurso);
        mod.durationMs = work.durationMs;
        mod.estado = 'activo';
        mod.activo = true;
        ctx.topology.set(`main_${mod.nombre}_status`, { kind: 'String', value: 'completed' });
        ctx.topology.set(`main_${mod.nombre}_duration_ms`, {
          kind: 'Number',
          value: work.durationMs,
        });
        ctx.variables.set(`module_${mod.nombre}_checksum`, {
          kind: 'Number',
          value: work.checksum,
        });
        ctx.history.push(
          `main[${mod.nombre}]: heavy work completado (${work.iterations} iters, ${work.durationMs}ms)`
        );
      } else {
        mod.estado = 'activo';
        mod.activo = true;
        ctx.history.push(`main[${mod.nombre}]: módulo ejecutado en hilo principal`);
      }
    }

    await Promise.all(workerTasks);

    const totalWallTimeMs = Number((nowFn() - tExecStart).toFixed(3));
    const mainHeavyMs = mainModules.reduce((acc, m) => acc + (m.durationMs ?? 0), 0);
    const workerHeavyMs = sandboxedModules
      .filter((m) => m.estado === 'activo')
      .reduce((acc, m) => acc + (m.durationMs ?? 0), 0);
    const parallelSpeedup =
      mainHeavyMs > 20 && workerHeavyMs > 20
        ? totalWallTimeMs < (mainHeavyMs + workerHeavyMs) * 0.85
        : undefined;

    ctx.workerStats = {
      spawnedCount: sandboxedModules.length,
      completedCount,
      failedCount,
      totalWallTimeMs,
      ...(parallelSpeedup !== undefined ? { parallelSpeedup } : {}),
    };
  }

  public static contextToResult(ctx: ExecutionContext): EvaluationResult {
    const poincareNorm = Math.sqrt(
      ctx.state[0] ** 2 + ctx.state[1] ** 2 + ctx.state[2] ** 2 + ctx.state[3] ** 2
    );
    return {
      finalState: [...ctx.state] as Vector8,
      poincareNorm,
      invariantsPreserved: true,
      topology: cloneTopologyMap(ctx.topology),
      weights: ctx.weights,
      ...(ctx.layout.length > 0 ? { layout: ctx.layout } : {}),
      ...(ctx.layoutTrees.length > 0 ? { layoutTrees: ctx.layoutTrees } : {}),
      ...(ctx.uiSections.length > 0
        ? { uiTree: buildUiTreeFromSections(ctx.uiSections) }
        : {}),
      ...(ctx.navTree
        ? {
            nav_tree: {
              nodes: ctx.navTree.nodes.map(cloneNavNode),
              ...(ctx.navTree.root_node !== undefined
                ? { root_node: ctx.navTree.root_node }
                : {}),
            },
          }
        : {}),
      ...(ctx.manifiesto ? { manifiesto: ctx.manifiesto } : {}),
      indice: {
        modules: ctx.indice.modules.map((m) => ({
          ...m,
          deps: [...m.deps],
          capacidades: [...m.capacidades],
          puede_llamar: [...m.puede_llamar],
          no_puede_llamar: [...m.no_puede_llamar],
        })),
      },
      ...(ctx.historial
        ? {
            historial: {
              seeds: [...ctx.historial.seeds],
              ...(ctx.historial.seedEntries && ctx.historial.seedEntries.length > 0
                ? { seedEntries: ctx.historial.seedEntries.map(cloneSeed) }
                : {}),
            },
          }
        : {}),
      ...(ctx.recursosDeclarados ? { recursos_declarados: ctx.recursosDeclarados } : {}),
      ...(ctx.composicion.length > 0
        ? { composicion: ctx.composicion, capas: ctx.composicion }
        : {}),
      ...(ctx.modulos.length > 0 ? { modulos: ctx.modulos } : {}),
      ...(ctx.telemetria ? { telemetria: cloneTelemetriaBlock(ctx.telemetria) } : {}),
      historial_telemetria: ctx.historial_telemetria.map((e) => ({ ...e })),
      ...(ctx.referencia ? { referencia: cloneReferenciaResult(ctx.referencia) } : {}),
      ...(ctx.referencias.length > 0
        ? { referencias: ctx.referencias.map(cloneReferenciaResult) }
        : {}),
      snapshotCount: ctx.snapshots.length,
      canRollback: ctx.snapshots.length > 0,
      ...(ctx.firma ? { firma: ctx.firma } : {}),
      firmaVerificada: ctx.firmaVerificada,
      ...(ctx.residuoRenderizable ? { residuo_renderizable: ctx.residuoRenderizable } : {}),
      ...(ctx.residuoAudio ? { residuo_audio: ctx.residuoAudio } : {}),
      ...(ctx.residuo3d ? { residuo_3d: ctx.residuo3d } : {}),
      ...(ctx.residuoCaption !== undefined ? { residuo_caption: ctx.residuoCaption } : {}),
      ...(ctx.residuoItems.length > 0
        ? { residuo_items: ctx.residuoItems.map((item) => ({ ...item })) }
        : {}),
      ...(ctx.compressionStats ? { compressionStats: ctx.compressionStats } : {}),
      ...(ctx.workerStats ? { workerStats: ctx.workerStats } : {}),
      lastValue: ctx.lastResult,
      history: [...ctx.history],
    };
  }

  public static rollback(ctx: ExecutionContext): boolean {
    const snap = ctx.snapshots.pop();
    if (!snap) return false;

    for (let i = 0; i < 8; i++) {
      ctx.state[i] = snap.state[i];
    }
    ctx.topology = cloneTopologyMap(snap.topology);
    ctx.referencia = snap.referencia ? cloneReferenciaResult(snap.referencia) : undefined;
    ctx.referencias = snap.referencias.map(cloneReferenciaResult);
    ctx.history.push(
      `rollback: estado 8D y ${ctx.topology.size} topológicos restaurados${snap.label ? ` desde '${snap.label}'` : ''}`
    );
    return true;
  }

  public static authorizeModuleAction(
    target: { modulos?: readonly ModuloItem[]; indice: IndexBlock },
    moduleName: string,
    action: string,
    requiredCapability?: string
  ): void {
    authorizeModulePolicy(
      target.modulos ?? [],
      target.indice,
      moduleName,
      requiredCapability,
      action
    );
  }

  // ---- Dispatcher ----

  private static executeStatement(ctx: ExecutionContext, stmt: Statement): void {
    const node = stmt.node;

    switch (node.kind) {
      // ---- Capa 0 ----
      case 'HeaderField':
        if (node.key.toUpperCase() === 'FIRMA') {
          ctx.firmaCount += 1;
        }
        ctx.variables.set(node.key, paramToValue(node.value));
        ctx.history.push(`header ${node.key} = ${paramValueToString(node.value)}`);
        return;

      case 'Firma':
        ctx.firmaCount += 1;
        if (!ctx.firma) {
          ctx.firma = node.firma;
        }
        ctx.history.push(`firma declarada: ${node.firma.algoritmo}`);
        return;

      case 'Manifiesto': {
        const m = node.manifiesto;
        ctx.manifiesto = {
          ...(ctx.manifiesto ?? {}),
          ...(m.tipo !== undefined ? { tipo: m.tipo } : {}),
          ...(m.descripcion !== undefined ? { descripcion: m.descripcion } : {}),
          ...(m.icono !== undefined ? { icono: m.icono } : {}),
          ...(m.formato !== undefined ? { formato: m.formato } : {}),
          ...(m.codificacion !== undefined ? { codificacion: m.codificacion } : {}),
        };
        if (m.tipo !== undefined) {
          ctx.variables.set('manifiesto_tipo', { kind: 'String', value: m.tipo });
        }
        if (m.descripcion !== undefined) {
          ctx.variables.set('manifiesto_descripcion', { kind: 'String', value: m.descripcion });
        }
        if (m.icono !== undefined) {
          ctx.variables.set('manifiesto_icono', { kind: 'String', value: m.icono });
        }
        if (m.formato !== undefined) {
          ctx.variables.set('manifiesto_formato', { kind: 'String', value: m.formato });
        }
        if (m.codificacion !== undefined) {
          ctx.variables.set('manifiesto_codificacion', { kind: 'String', value: m.codificacion });
        }
        ctx.history.push(`manifiesto: tipo=${m.tipo ?? 'none'}`);
        return;
      }

      case 'Index':
        // Ya indexado en Fase 0 antes de ejecutar los statements.
        return;

      case 'Historial': {
        const existingSeeds = ctx.historial?.seeds ?? [];
        const existingEntries = ctx.historial?.seedEntries ?? [];
        const nextEntries = [
          ...existingEntries,
          ...(node.historial.seedEntries ?? []).map(cloneSeed),
        ];
        ctx.historial = {
          seeds: [...existingSeeds, ...node.historial.seeds],
          ...(nextEntries.length > 0 ? { seedEntries: nextEntries } : {}),
        };
        ctx.history.push(
          `historial: ${node.historial.seeds.length} seeds (${nextEntries.length} detallados)`
        );
        return;
      }

      case 'Seed': {
        const seed = cloneSeed(node.seed);
        const existingSeeds = ctx.historial?.seeds ?? [];
        const existingEntries = ctx.historial?.seedEntries ?? [];
        const label = seed.id && seed.id.length > 0 ? seed.id : seed.after_root;
        const nextSeeds =
          label && !existingSeeds.includes(label) ? [...existingSeeds, label] : [...existingSeeds];
        ctx.historial = {
          seeds: nextSeeds,
          seedEntries: [...existingEntries, seed],
        };
        ctx.history.push(`seed: ${label || 'sin-id'} (${seed.changes.length} cambios)`);
        return;
      }

      case 'Recursos': {
        const r = node.recursos;
        ctx.recursosDeclarados = {
          ...(ctx.recursosDeclarados ?? {}),
          ...(r.memoriaMax !== undefined ? { memoriaMax: r.memoriaMax } : {}),
          ...(r.gpuMax !== undefined ? { gpuMax: r.gpuMax } : {}),
          ...(r.cpuMax !== undefined ? { cpuMax: r.cpuMax } : {}),
        };
        if (r.memoriaMax !== undefined) {
          ctx.variables.set('recursos_memoria_max', { kind: 'String', value: r.memoriaMax });
        }
        if (r.gpuMax !== undefined) {
          ctx.variables.set('recursos_gpu_max', { kind: 'String', value: r.gpuMax });
        }
        if (r.cpuMax !== undefined) {
          ctx.variables.set('recursos_cpu_max', { kind: 'String', value: r.cpuMax });
        }
        ctx.history.push(
          `recursos: mem=${r.memoriaMax ?? 'none'}, gpu=${r.gpuMax ?? 'none'}, cpu=${r.cpuMax ?? 'none'}`
        );
        return;
      }

      case 'Composicion':
        ctx.composicion.push(...node.capas);
        ctx.composicion.sort((a, b) => a.z - b.z);
        ctx.history.push(`composicion: ${ctx.composicion.length} capas`);
        return;

      case 'Modulos': {
        const initialized: ModuloItem[] = node.modulos.map((m) => {
          const entry = ctx.indice.modules.find((e) => e.name === m.nombre);
          const capacidades = mergeUniqueStrings(m.capacidades, entry?.capacidades);
          const puede_llamar = mergeUniqueStrings(m.puede_llamar, entry?.puede_llamar);
          const no_puede_llamar = mergeUniqueStrings(m.no_puede_llamar, entry?.no_puede_llamar);
          const restringido =
            capacidades.length > 0 || puede_llamar.length > 0 || no_puede_llamar.length > 0;
          const descripcion = m.descripcion ?? entry?.descripcion;
          return {
            ...m,
            capacidades,
            puede_llamar,
            no_puede_llamar,
            restringido,
            ...(descripcion !== undefined ? { descripcion } : {}),
            activo: !m.lazy,
            estado: m.lazy ? 'dormido_lazy' : 'activo',
          };
        });
        ctx.modulos.push(...initialized);
        ctx.modulos.sort((a, b) => a.z - b.z);
        const activeCount = ctx.modulos.filter((m) => m.activo).length;
        const lazyCount = ctx.modulos.length - activeCount;
        const sandboxCount = ctx.modulos.filter((m) => m.sandbox).length;
        ctx.history.push(
          `modulos: ${ctx.modulos.length} módulos (${activeCount} activos, ${lazyCount} lazy, ${sandboxCount} sandbox)`
        );
        return;
      }

      case 'Telemetria': {
        const t = node.telemetria;
        const current: TelemetriaBlock = ctx.telemetria ?? {
          proposito: '',
          destinos: [],
          datos_permitidos: [],
          datos_prohibidos: [],
          frecuencia: '',
          retencion: '',
          consentimiento: '',
          whitelist: [],
        };
        if (t.proposito.trim()) current.proposito = t.proposito;
        if (t.frecuencia.trim()) current.frecuencia = t.frecuencia;
        if (t.retencion.trim()) current.retencion = t.retencion;
        if (t.consentimiento.trim()) current.consentimiento = t.consentimiento;
        for (const dest of t.destinos) {
          if (
            !current.destinos.some(
              (d) => d.url === dest.url && d.protocolo === dest.protocolo
            )
          ) {
            current.destinos.push({ ...dest });
          }
        }
        for (const dato of t.datos_permitidos) {
          if (
            !current.datos_permitidos.some(
              (d) => d.nombre.toLowerCase() === dato.nombre.toLowerCase()
            )
          ) {
            current.datos_permitidos.push({ ...dato });
          }
        }
        current.datos_prohibidos = mergeUniqueStrings(
          current.datos_prohibidos,
          t.datos_prohibidos
        );
        current.whitelist = buildTelemetriaWhitelist(
          current.destinos,
          current.datos_permitidos,
          current.datos_prohibidos
        );
        ctx.telemetria = current;
        if (current.proposito) {
          ctx.variables.set('telemetria_proposito', { kind: 'String', value: current.proposito });
        }
        if (current.frecuencia) {
          ctx.variables.set('telemetria_frecuencia', { kind: 'String', value: current.frecuencia });
        }
        if (current.retencion) {
          ctx.variables.set('telemetria_retencion', { kind: 'String', value: current.retencion });
        }
        if (current.consentimiento) {
          ctx.variables.set('telemetria_consentimiento', {
            kind: 'String',
            value: current.consentimiento,
          });
        }
        ctx.history.push(
          `telemetria: ${current.destinos.length} destinos, ${current.datos_permitidos.length} datos permitidos, ${current.whitelist.length} whitelist`
        );
        return;
      }

      case 'Invariant':
        ctx.invariants.push(node.invariant);
        ctx.history.push(
          `invariant ${node.invariant.subject} ${node.invariant.op} ${node.invariant.value}`
        );
        if (node.invariant.subject.toLowerCase() === 'etica' && node.invariant.op === 'Gte') {
          enforceEthicsFloor(ctx.state, node.invariant.value);
        }
        return;

      case 'Frequencies':
        ctx.frequencies = node.frequencies.slice();
        ctx.history.push(`frequencies: ${node.frequencies.length} valores`);
        return;

      // ---- Capa 1 ----
      case 'Topology':
        for (const item of node.items) {
          ctx.topology.set(item.key, item.value);
        }
        ctx.history.push(`topology: ${node.items.length} items`);
        return;

      case 'Snapshot': {
        const snap = node.snapshot;
        const snapshotTopology = cloneTopologyMap(ctx.topology);
        if (snap.topology && snap.topology.length > 0) {
          for (const item of snap.topology) {
            snapshotTopology.set(item.key, cloneParametro(item.value));
          }
        }
        const snapshotState: Vector8 = snap.state ? ([...snap.state] as Vector8) : ([...ctx.state] as Vector8);
        ctx.snapshots.push({
          ...(snap.label !== undefined ? { label: snap.label } : {}),
          state: snapshotState,
          topology: snapshotTopology,
          ...(ctx.referencia ? { referencia: cloneReferenciaResult(ctx.referencia) } : {}),
          referencias: ctx.referencias.map(cloneReferenciaResult),
        });
        ctx.history.push(
          `SNAPSHOT${snap.label ? ` (${snap.label})` : ''}: estado 8D y ${snapshotTopology.size} topológicos guardados`
        );
        return;
      }

      case 'Referencia': {
        const refBlock: ReferenciaBlock = node.referencia;
        // 1. Tomar SNAPSHOT del estado actual antes de aplicar la referencia
        captureSnapshot(ctx, refBlock.snapshot ?? `antes de ${refBlock.archivo}`);

        // 2. Cargar y evaluar el archivo maestro referenciado
        const refKey = refBlock.archivo.trim().toLowerCase();
        if (ctx.visitedRefs.has(refKey)) {
          throw new EvalError({
            kind: 'Other',
            message: `referencia circular detectada en Design System '${refBlock.archivo}'`,
          });
        }

        const masterSource = resolveReferenceSource(ctx, refBlock.archivo);
        if (masterSource === undefined) {
          throw new EvalError({ kind: 'ReferenceNotFound', archivo: refBlock.archivo });
        }

        ctx.visitedRefs.add(refKey);
        let masterResult: EvaluationResult;
        try {
          const masterRima = ParserV2.parse(masterSource);
          const masterCtx = createContext();
          masterCtx.referencesRegistry = ctx.referencesRegistry;
          masterCtx.visitedRefs = new Set(ctx.visitedRefs);
          for (const stmt of masterRima.statements) {
            Evaluator.executeStatement(masterCtx, stmt);
          }
          masterResult = Evaluator.contextToResult(masterCtx);
        } finally {
          ctx.visitedRefs.delete(refKey);
        }

        // 3. Filtrar TOPOLOGICOS del maestro según lista Importar (o todos si Importar está vacío/ausente)
        const importedKeys: string[] = [];
        if (refBlock.importar.length === 0) {
          for (const [k, v] of masterResult.topology.entries()) {
            ctx.topology.set(k, cloneParametro(v));
            importedKeys.push(k);
          }
        } else {
          for (const requestedKey of refBlock.importar) {
            let matchedKey: string | undefined;
            let matchedVal: Parametro | undefined;
            if (masterResult.topology.has(requestedKey)) {
              matchedKey = requestedKey;
              matchedVal = masterResult.topology.get(requestedKey);
            } else {
              const reqLower = requestedKey.toLowerCase();
              for (const [mk, mv] of masterResult.topology.entries()) {
                if (mk.toLowerCase() === reqLower) {
                  matchedKey = mk;
                  matchedVal = mv;
                  break;
                }
              }
            }
            if (matchedKey !== undefined && matchedVal !== undefined) {
              ctx.topology.set(matchedKey, cloneParametro(matchedVal));
              importedKeys.push(matchedKey);
            }
          }
        }

        const refRes: ReferenciaResult = {
          archivo: refBlock.archivo,
          importar: [...refBlock.importar],
          importedKeys,
        };
        ctx.referencia = refRes;
        ctx.referencias.push(refRes);
        ctx.history.push(
          `referencia: ${refBlock.archivo} (importados: ${importedKeys.length > 0 ? importedKeys.join(', ') : 'ninguno'})`
        );
        return;
      }

      // ---- Capa 2 ----
      case 'CausalNode':
        ctx.history.push(
          `causal node ${node.node.id} (deps: ${node.node.dependsOn.length})`
        );
        return;

      case 'CausalOrder':
        ctx.history.push(`causal order: ${node.order.length} nodos`);
        return;

      // ---- Capa 3 ----
      case 'Resonance':
        for (let d = 0; d < 4; d++) {
          ctx.state[d] = node.vector[d];
        }
        ctx.state[4] = Math.max(0.85, node.vector[4]);
        ctx.state[5] = clamp01(node.vector[5]);
        ctx.state[6] = clamp01(node.vector[6]);
        ctx.state[7] = clamp01(node.vector[7]);
        projectOntoDisk(ctx.state);
        ctx.history.push(`resonance: [${ctx.state.map((x) => x.toFixed(3)).join(', ')}]`);
        return;

      case 'Trajectory': {
        ctx.history.push(`trajectory: ${node.points.length} puntos`);
        const last = node.points[node.points.length - 1];
        if (last) {
          for (let d = 0; d < 4; d++) {
            ctx.state[d] = last.vector[d];
          }
          ctx.state[4] = Math.max(0.85, last.vector[4]);
          ctx.state[5] = clamp01(last.vector[5]);
          ctx.state[6] = clamp01(last.vector[6]);
          ctx.state[7] = clamp01(last.vector[7]);
          projectOntoDisk(ctx.state);
        }
        return;
      }

      case 'Harmonics':
        ctx.history.push(`harmonics: ${node.entries.length} entradas`);
        for (const e of node.entries) {
          ctx.variables.set(`harmonic_${e.label}`, { kind: 'Number', value: e.freqHz });
        }
        return;

      // ---- Capa 4 ----
      case 'Residue': {
        ctx.hasResidue = true;
        let declaredTipo: string | undefined;
        let declaredMime: string | undefined;
        let residueCodificacion: string | undefined;
        let residueCaption: string | undefined;
        const initialItemsLen = ctx.residuoItems.length;

        for (const p of node.params) {
          const kl = p.key.toLowerCase();
          if ((kl === 'tipo' || kl === 'type') && (p.value.kind === 'String' || p.value.kind === 'Identifier')) {
            declaredTipo = p.value.value.toLowerCase();
            ctx.residueTipo = p.value.value;
          } else if (
            (kl === 'mime' || kl === 'mimetype' || kl === 'formato') &&
            (p.value.kind === 'String' || p.value.kind === 'Identifier')
          ) {
            declaredMime = p.value.value;
          } else if (
            (kl === 'codificacion' || kl === 'codificación' || kl === 'encoding') &&
            (p.value.kind === 'String' || p.value.kind === 'Identifier')
          ) {
            residueCodificacion = p.value.value;
          } else if (
            (kl === 'caption' ||
              kl === 'alt' ||
              kl === 'leyenda' ||
              kl === 'epigrafe' ||
              kl === 'epígrafe') &&
            (p.value.kind === 'String' || p.value.kind === 'Identifier')
          ) {
            const trimmed = p.value.value.trim();
            if (trimmed) {
              residueCaption = trimmed;
              ctx.residuoCaption = trimmed;
            }
          } else if (
            (kl === 'id' || kl === 'nombre' || kl === 'name') &&
            (p.value.kind === 'String' || p.value.kind === 'Identifier')
          ) {
            const trimmed = p.value.value.trim();
            if (trimmed) {
              ctx.residuoIds.add(trimmed);
            }
          }
        }

        const activeCodificacion = residueCodificacion ?? ctx.manifiesto?.codificacion;
        const useGzip = isGzipCodificacion(activeCodificacion);

        const META_KEYS = new Set([
          'id',
          'name',
          'tipo',
          'type',
          'mime',
          'mimetype',
          'formato',
          'codificacion',
          'codificación',
          'encoding',
          'descripcion',
          'caption',
          'alt',
          'leyenda',
          'epigrafe',
          'epígrafe',
          'icono',
          'nombre',
          'algoritmo',
          'mascara',
          'blend',
          'opacidad',
          'normaruido',
          'lyapunov',
          'limiteentropia',
        ]);

        for (const p of node.params) {
          ctx.variables.set(`residue_${p.key}`, paramToValue(p.value));
          const kl = p.key.toLowerCase();
          let rd = null;
          if (p.value.kind === 'ResiduoData') {
            rd = p.value.value;
          } else if (p.value.kind === 'String' && !META_KEYS.has(kl)) {
            rd = parseResiduoData(p.value.value, declaredMime ?? declaredTipo);
            if (!rd) {
              ctx.residueDecodeFailed = true;
            }
          }

          if (rd && rd.bytes.length > 0 && useGzip) {
            const compressedBytes = rd.bytes.length;
            let decompressed: Uint8Array;
            try {
              decompressed = decompressBytesGzipSync(rd.bytes);
            } catch (err) {
              throw new EvalError({
                kind: 'InvalidCompression',
                reason: `error al descomprimir RESIDUO gzip: ${err instanceof Error ? err.message : String(err)}`,
              });
            }
            if (decompressed.length === 0) {
              throw new EvalError({
                kind: 'InvalidCompression',
                reason: 'flujo gzip descomprimido vacío',
              });
            }
            const decompressedBytes = decompressed.length;
            const ratioPct =
              decompressedBytes > 0
                ? Number((((decompressedBytes - compressedBytes) / decompressedBytes) * 100).toFixed(1))
                : 0;
            const updatedMime =
              rd.mimeType === 'application/gzip' ||
              rd.mimeType === 'application/x-gzip' ||
              rd.mimeType === 'application/octet-stream'
                ? sniffImageMime(decompressed) ??
                  sniffAudioMime(decompressed) ??
                  sniff3dMime(decompressed) ??
                  rd.mimeType
                : rd.mimeType;
            const decompressedB64 = encodeBase64(decompressed);
            ctx.compressionStats = {
              codificacion: activeCodificacion ?? 'gzip+base64',
              compressedBytes,
              decompressedBytes,
              ratioPct,
            };
            ctx.history.push(
              `residue gunzip: ${compressedBytes} -> ${decompressedBytes} bytes (${ratioPct.toFixed(1)}%)`
            );
            rd = {
              mimeType: updatedMime,
              base64: decompressedB64,
              bytes: decompressed,
            };
          }

          if (rd && rd.bytes.length > 0) {
            if (!ctx.residueBytes) {
              ctx.residueBytes = rd.bytes;
            }
            const isAudioHint =
              (declaredTipo !== undefined &&
                (declaredTipo === 'audio' ||
                  declaredTipo === 'sonido' ||
                  declaredTipo === 'musica' ||
                  declaredTipo === 'música' ||
                  declaredTipo.startsWith('audio/'))) ||
              kl === 'audio' ||
              kl === 'sonido' ||
              kl === 'musica' ||
              rd.mimeType.startsWith('audio/') ||
              sniffAudioMime(rd.bytes) !== null;

            const is3dHint =
              !isAudioHint &&
              ((declaredTipo !== undefined &&
                (declaredTipo === '3d' ||
                  declaredTipo === 'modelo' ||
                  declaredTipo === 'modelo3d' ||
                  declaredTipo === 'gltf' ||
                  declaredTipo === 'glb' ||
                  declaredTipo === 'obj' ||
                  declaredTipo.startsWith('model/'))) ||
                kl === 'modelo' ||
                kl === 'modelo3d' ||
                kl === 'mesh' ||
                kl === 'gltf' ||
                kl === 'glb' ||
                kl === 'obj' ||
                kl === '3d' ||
                rd.mimeType.startsWith('model/') ||
                sniff3dMime(rd.bytes) !== null);

            const isImageHint =
              !isAudioHint &&
              !is3dHint &&
              ((declaredTipo !== undefined &&
                (declaredTipo === 'image' ||
                  declaredTipo === 'imagen' ||
                  declaredTipo === 'foto' ||
                  declaredTipo.startsWith('image/'))) ||
                kl === 'imagen' ||
                kl === 'image' ||
                kl === 'foto' ||
                rd.mimeType.startsWith('image/') ||
                sniffImageMime(rd.bytes) !== null);

            if (isAudioHint) {
              let finalMime: string;
              if (declaredMime !== undefined) {
                if (declaredMime.includes('/')) {
                  finalMime = declaredMime;
                } else if (declaredMime.toLowerCase() === 'ogg' && rd.mimeType === 'audio/opus') {
                  finalMime = 'audio/ogg';
                } else if (rd.mimeType.startsWith('audio/')) {
                  finalMime = rd.mimeType;
                } else {
                  const m = declaredMime.toLowerCase();
                  if (m === 'mp3') finalMime = 'audio/mp3';
                  else if (m === 'mpeg') finalMime = 'audio/mpeg';
                  else if (m === 'ogg') finalMime = 'audio/ogg';
                  else if (m === 'opus') finalMime = 'audio/opus';
                  else if (m === 'aac') finalMime = 'audio/aac';
                  else if (m === 'wav') finalMime = 'audio/wav';
                  else finalMime = sniffAudioMime(rd.bytes) ?? 'audio/wav';
                }
              } else if (rd.mimeType.startsWith('audio/')) {
                finalMime = rd.mimeType;
              } else {
                finalMime = sniffAudioMime(rd.bytes) ?? 'audio/wav';
              }
              const dataUrl = `data:${finalMime};base64,${rd.base64}`;
              ctx.residuoAudio = dataUrl;
              ctx.residuoItems.push({
                tipo: declaredTipo ?? 'audio',
                mime: finalMime,
                dataUrl,
                ...(residueCaption !== undefined ? { caption: residueCaption } : {}),
              });
              ctx.history.push(
                `residue decoded audio: ${finalMime} (${rd.bytes.length} bytes)`
              );
            } else if (is3dHint) {
              let finalMime: string;
              if (declaredMime !== undefined) {
                if (declaredMime.includes('/')) {
                  finalMime = declaredMime;
                } else if (rd.mimeType.startsWith('model/')) {
                  finalMime = rd.mimeType;
                } else {
                  const m = declaredMime.toLowerCase();
                  if (m === 'glb' || m === 'gltf-binary') finalMime = 'model/gltf-binary';
                  else if (m === 'gltf' || m === 'gltf+json') finalMime = 'model/gltf+json';
                  else if (m === 'obj') finalMime = 'model/obj';
                  else finalMime = sniff3dMime(rd.bytes) ?? 'model/gltf-binary';
                }
              } else if (rd.mimeType.startsWith('model/')) {
                finalMime = rd.mimeType;
              } else {
                finalMime = sniff3dMime(rd.bytes) ?? 'model/gltf-binary';
              }
              const dataUrl = `data:${finalMime};base64,${rd.base64}`;
              ctx.residuo3d = dataUrl;
              ctx.residuoItems.push({
                tipo: declaredTipo ?? '3d',
                mime: finalMime,
                dataUrl,
                ...(residueCaption !== undefined ? { caption: residueCaption } : {}),
              });
              ctx.history.push(
                `residue decoded 3d: ${finalMime} (${rd.bytes.length} bytes)`
              );
            } else if (isImageHint) {
              const finalMime =
                declaredMime !== undefined
                  ? declaredMime.includes('/')
                    ? declaredMime
                    : rd.mimeType.startsWith('image/')
                      ? rd.mimeType
                      : `image/${declaredMime.toLowerCase()}`
                  : rd.mimeType.startsWith('image/')
                    ? rd.mimeType
                    : sniffImageMime(rd.bytes) ?? 'image/png';
              const dataUrl = `data:${finalMime};base64,${rd.base64}`;
              ctx.residuoRenderizable = dataUrl;
              ctx.residuoItems.push({
                tipo: declaredTipo ?? 'image',
                mime: finalMime,
                dataUrl,
                ...(residueCaption !== undefined ? { caption: residueCaption } : {}),
              });
              ctx.history.push(
                `residue decoded image: ${finalMime} (${rd.bytes.length} bytes)`
              );
            }
          }
        }
        if (ctx.residuoItems.length === initialItemsLen && residueCaption !== undefined) {
          ctx.residuoItems.push({
            ...(declaredTipo !== undefined ? { tipo: declaredTipo } : {}),
            ...(declaredMime !== undefined ? { mime: declaredMime } : {}),
            caption: residueCaption,
          });
        }
        ctx.history.push(`residue: ${node.params.length} params`);
        return;
      }

      // ---- Pesos ----
      case 'Weights': {
        const check = validateWeightsSum(node.weights);
        if (!check.ok) {
          throw new EvalError({ kind: 'WeightsInvalid', message: check.error });
        }
        ctx.weights = node.weights;
        ctx.history.push('weights validados (suma = 1.0)');
        return;
      }

      // ---- K-Script ----
      case 'Command': {
        const value = Evaluator.executeCommand(ctx, node.command);
        ctx.lastResult = value;
        ctx.variables.set('@last', value);
        return;
      }

      case 'Pipeline':
        for (const sub of node.statements) {
          Evaluator.executeStatement(ctx, sub);
        }
        return;

      case 'Layout': {
        const resolvedCells: Array<{ label: string; value: Value; weight?: number }> = [];
        const sectionChildren: LayoutSection[] = [];
        for (const cell of node.layout.cells) {
          Evaluator.executeStatement(ctx, cell.content);
          const cellLabel =
            cell.content.node.kind === 'Command'
              ? `${cell.content.node.command.verb.rawName}:${cell.content.node.command.subject.rawName}`
              : cell.content.node.kind;
          resolvedCells.push({
            label: cellLabel,
            value: ctx.lastResult,
            ...(cell.weight !== undefined ? { weight: cell.weight } : {}),
          });
          sectionChildren.push({ name: cellLabel, children: [], isLeaf: true });
        }
        const tree: LayoutTree =
          node.layout.kind === 'WithColumns'
            ? {
                kind: 'Grid',
                orientation: 'WithColumns',
                columns: node.layout.n,
                cells: resolvedCells,
              }
            : {
                kind: 'Grid',
                orientation: node.layout.kind,
                cells: resolvedCells,
              };
        ctx.layoutTrees.push(tree);
        const groupName =
          node.layout.kind === 'WithColumns'
            ? `Grid(${node.layout.n})`
            : node.layout.kind;
        ctx.layout.push({
          name: groupName,
          children: sectionChildren,
          isLeaf: false,
        });
        ctx.history.push(
          `layout ${node.layout.kind} ejecutado (${resolvedCells.length} celdas)`
        );
        return;
      }

      case 'LayoutMap': {
        const resolved = cloneLayoutSections(node.map.sections);
        for (const section of resolved) {
          ctx.layout.push(section);
        }
        ctx.layoutTrees.push({ kind: 'Map', sections: resolved });
        const summary = resolved.map((s) => s.name).join(' / ');
        ctx.history.push(`layout map ejecutado: [${summary}]`);
        return;
      }

      case 'UiSection':
        ctx.uiSections.push(node.section);
        ctx.history.push(
          `ui section '${node.section.name}': ${node.section.windRose.declaredSlots.length} slots`
        );
        return;

      case 'Nodo':
        ctx.navNodes.push(cloneNavNode(node.node));
        ctx.history.push(`nodo declarado: '${node.node.id}'`);
        return;

      case 'ModuleCall':
        ctx.moduleCalls.push(node.call);
        return;

      case 'Comment':
        return;
    }
  }

  // ---- Ejecución de commands ----

  private static executeCommand(ctx: ExecutionContext, cmd: Command): Value {
    const verbDef =
      cmd.verb.canonicalId !== null ? KSCRIPT_VERBS[cmd.verb.canonicalId] : undefined;

    // 1. Metadata del verbo al estado
    if (verbDef) {
      ctx.state[3] = Math.max(-0.999, Math.min(0.999, ctx.state[3] + verbDef.causalImpact * 0.1));
      ctx.state[5] = clamp01(ctx.state[5] + verbDef.energyCost * 0.05);
      enforceEthicsFloor(ctx.state, verbDef.ethicalFloor);
    }

    // 2. Parámetros
    let outputHint = '';
    for (const p of cmd.params) {
      if (p.kind === 'Hertz') {
        ctx.state[6] = normalizeSolfeggio(p.value);
        outputHint = ` @${p.value}Hz`;
      } else if (p.kind === 'Number') {
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] + p.value * 0.01));
      } else if (p.kind === 'String') {
        outputHint += ` "${p.value}"`;
      }
    }

    // 3. Tiempo / condición (MVP: registrar)
    if (cmd.time) {
      ctx.history.push(`tiempo: ${cmd.time.kind}`);
    }
    if (cmd.condition) {
      ctx.history.push(`condición: ${cmd.condition.kind}`);
    }

    // 4. Proyectar al disco
    projectOntoDisk(ctx.state);

    // 5. Resolver nombre canónico para el handler (alias -> canónico)
    const handlerKey = verbDef
      ? verbDef.name.toLowerCase()
      : cmd.verb.rawName.toLowerCase();

    // 6. Verb-specific output
    let value: Value;
    switch (handlerKey) {
      case 'visualizar':
      case 'proyectar':
        value = {
          kind: 'Effect',
          effectType: 'render',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}${outputHint}`,
        };
        break;
      case 'hablar':
      case 'transmitir':
        value = {
          kind: 'Effect',
          effectType: 'audio',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}${outputHint}`,
        };
        break;
      case 'guardar':
        value = {
          kind: 'Effect',
          effectType: 'persist',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}${outputHint}`,
        };
        break;
      case 'notificar':
        value = {
          kind: 'Effect',
          effectType: 'alert',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;

      case 'sentir':
      case 'escuchar':
      case 'ver':
      case 'escanear':
      case 'monitorear':
      case 'detectar':
        value = { kind: 'Vector8', value: [...ctx.state] as Vector8 };
        break;

      case 'recordar':
      case 'aprender':
      case 'codificar':
        ctx.variables.set(`stored_${cmd.subject.rawName}`, {
          kind: 'Vector8',
          value: [...ctx.state] as Vector8,
        });
        value = { kind: 'Vector8', value: [...ctx.state] as Vector8 };
        break;

      case 'armonizar':
      case 'resonar':
      case 'modular':
      case 'calibrar':
      case 'sintetizar':
        value = { kind: 'Vector8', value: [...ctx.state] as Vector8 };
        break;

      case 'ejecutar':
      case 'iterar':
      case 'esperar':
        value = { kind: 'Bool', value: true };
        break;

      // --- Lote 1: Verbos No-Core (Manipulación de Sistema y Memoria) ---
      case 'crear':
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] + 0.1));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'create',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'destruir':
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] - 0.1));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'destroy',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'mover':
        ctx.state[2] = Math.max(-0.999, Math.min(0.999, ctx.state[2] + 0.05));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'move',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'copiar':
        ctx.state[5] = clamp01(ctx.state[5] + 0.02);
        value = {
          kind: 'Effect',
          effectType: 'copy',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'pegar':
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] + 0.02));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'paste',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'filtrar':
        ctx.state[7] = clamp01(ctx.state[7] - 0.05);
        value = { kind: 'Vector8', value: [...ctx.state] as Vector8 };
        break;
      case 'ordenar':
        ctx.state[7] = clamp01(ctx.state[7] - 0.1);
        value = { kind: 'Vector8', value: [...ctx.state] as Vector8 };
        break;
      case 'agrupar':
        ctx.state[2] = Math.max(-0.999, Math.min(0.999, ctx.state[2] + 0.03));
        projectOntoDisk(ctx.state);
        value = { kind: 'Vector8', value: [...ctx.state] as Vector8 };
        break;
      case 'abrir':
        ctx.state[1] = Math.max(-0.999, Math.min(0.999, ctx.state[1] + 0.05));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'open',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'cerrar':
        ctx.state[1] = Math.max(-0.999, Math.min(0.999, ctx.state[1] - 0.05));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'close',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;

      // --- Lote 2: Verbos No-Core (Cognitivos y Creativos) ---
      case 'buscar':
        ctx.state[1] = Math.max(-0.999, Math.min(0.999, ctx.state[1] + 0.05));
        ctx.state[7] = clamp01(ctx.state[7] - 0.05);
        projectOntoDisk(ctx.state);
        value = { kind: 'Vector8', value: [...ctx.state] as Vector8 };
        break;
      case 'analizar':
        ctx.state[7] = clamp01(ctx.state[7] - 0.10);
        value = { kind: 'Vector8', value: [...ctx.state] as Vector8 };
        break;
      case 'comparar':
        ctx.state[3] = Math.max(-0.999, Math.min(0.999, ctx.state[3] + 0.05));
        ctx.state[7] = clamp01(ctx.state[7] - 0.02);
        projectOntoDisk(ctx.state);
        value = { kind: 'Vector8', value: [...ctx.state] as Vector8 };
        break;
      case 'predecir':
        ctx.state[1] = Math.max(-0.999, Math.min(0.999, ctx.state[1] + 0.10));
        ctx.state[3] = Math.max(-0.999, Math.min(0.999, ctx.state[3] + 0.05));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'predict',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'estilizar':
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] + 0.05));
        ctx.state[2] = Math.max(-0.999, Math.min(0.999, ctx.state[2] + 0.02));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'style',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'difuminar':
        ctx.state[7] = clamp01(ctx.state[7] + 0.08);
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] - 0.02));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'blur',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'sombrear':
        ctx.state[5] = clamp01(ctx.state[5] + 0.05);
        ctx.state[2] = Math.max(-0.999, Math.min(0.999, ctx.state[2] + 0.02));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'shadow',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'modelar':
        ctx.state[2] = Math.max(-0.999, Math.min(0.999, ctx.state[2] + 0.10));
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] + 0.05));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'model',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'mapear':
        ctx.state[2] = Math.max(-0.999, Math.min(0.999, ctx.state[2] + 0.05));
        ctx.state[3] = Math.max(-0.999, Math.min(0.999, ctx.state[3] + 0.05));
        projectOntoDisk(ctx.state);
        value = { kind: 'Vector8', value: [...ctx.state] as Vector8 };
        break;
      case 'reflejar':
        ctx.state[2] = Math.max(-0.999, Math.min(0.999, ctx.state[2] + 0.05));
        ctx.state[1] = Math.max(-0.999, Math.min(0.999, ctx.state[1] - 0.02));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'reflect',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;

      // --- Lote 3: Verbos No-Core (Criptográficos y de Sistema) ---
      case 'encriptar':
        ctx.state[7] = clamp01(ctx.state[7] - 0.05);
        ctx.state[4] = clamp01(ctx.state[4] + 0.02);
        value = {
          kind: 'Effect',
          effectType: 'encrypt',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'desencriptar':
        ctx.state[7] = clamp01(ctx.state[7] + 0.02);
        ctx.state[3] = Math.max(-0.999, Math.min(0.999, ctx.state[3] + 0.05));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'decrypt',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'autenticar':
        ctx.state[4] = clamp01(ctx.state[4] + 0.05);
        ctx.state[7] = clamp01(ctx.state[7] - 0.05);
        value = {
          kind: 'Effect',
          effectType: 'authenticate',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'autorizar':
        ctx.state[3] = Math.max(-0.999, Math.min(0.999, ctx.state[3] + 0.05));
        ctx.state[4] = clamp01(ctx.state[4] + 0.02);
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'authorize',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'vincular':
        ctx.state[2] = Math.max(-0.999, Math.min(0.999, ctx.state[2] + 0.05));
        ctx.state[1] = Math.max(-0.999, Math.min(0.999, ctx.state[1] + 0.02));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'link',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'compartir':
        ctx.state[2] = Math.max(-0.999, Math.min(0.999, ctx.state[2] + 0.08));
        ctx.state[1] = Math.max(-0.999, Math.min(0.999, ctx.state[1] + 0.05));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'share',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'eliminar':
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] - 0.08));
        ctx.state[2] = Math.max(-0.999, Math.min(0.999, ctx.state[2] - 0.05));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'delete',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'reiniciar':
        ctx.state[1] = 0.0;
        ctx.state[3] = 0.0;
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'restart',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'expandir':
        ctx.state[2] = Math.max(-0.999, Math.min(0.999, ctx.state[2] + 0.10));
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] + 0.02));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'expand',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'contraer':
        ctx.state[2] = Math.max(-0.999, Math.min(0.999, ctx.state[2] - 0.10));
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] - 0.02));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'contract',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;

      // --- Lote 4: Verbos No-Core (Economía, Control y Meta) ---
      case 'extraer':
        ctx.state[2] = Math.max(-0.999, Math.min(0.999, ctx.state[2] - 0.05));
        ctx.state[5] = clamp01(ctx.state[5] - 0.05);
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'extract',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'configurar':
        ctx.state[3] = Math.max(-0.999, Math.min(0.999, ctx.state[3] + 0.02));
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] + 0.02));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'configure',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'protocolo':
        ctx.state[3] = Math.max(-0.999, Math.min(0.999, ctx.state[3] + 0.10));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'protocol',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'reforzar':
        ctx.state[5] = clamp01(ctx.state[5] + 0.05);
        ctx.state[3] = Math.max(-0.999, Math.min(0.999, ctx.state[3] + 0.05));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'reinforce',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'traducir':
        ctx.state[7] = clamp01(ctx.state[7] - 0.05);
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] + 0.05));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'translate',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'olvidar':
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] - 0.10));
        ctx.state[7] = clamp01(ctx.state[7] + 0.10);
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'forget',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'detener':
        ctx.state[1] = 0.0;
        ctx.state[5] = 0.0;
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'halt',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'decodificar':
        ctx.state[7] = clamp01(ctx.state[7] - 0.08);
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] + 0.08));
        projectOntoDisk(ctx.state);
        value = { kind: 'Vector8', value: [...ctx.state] as Vector8 };
        break;
      case 'cobrar':
        ctx.state[5] = clamp01(ctx.state[5] - 0.02);
        ctx.state[3] = Math.max(-0.999, Math.min(0.999, ctx.state[3] - 0.05));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'charge',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'pagar':
        ctx.state[5] = clamp01(ctx.state[5] + 0.02);
        ctx.state[3] = Math.max(-0.999, Math.min(0.999, ctx.state[3] + 0.05));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'pay',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;

      // --- Lote 5: Verbos No-Core (Biología, Simulación y Gobernanza) ---
      case 'evolucionar':
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] + 0.10));
        ctx.state[7] = clamp01(ctx.state[7] - 0.10);
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'evolve',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'hibernar':
        ctx.state[5] = clamp01(ctx.state[5] - 0.10);
        ctx.state[1] = Math.max(-0.999, Math.min(0.999, ctx.state[1] - 0.10));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'hibernate',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'orquestar':
        ctx.state[3] = Math.max(-0.999, Math.min(0.999, ctx.state[3] + 0.10));
        ctx.state[2] = Math.max(-0.999, Math.min(0.999, ctx.state[2] + 0.10));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'orchestrate',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'estimular':
        ctx.state[5] = clamp01(ctx.state[5] + 0.10);
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] + 0.05));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'stimulate',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'simular':
        ctx.state[7] = clamp01(ctx.state[7] + 0.05);
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] + 0.05));
        projectOntoDisk(ctx.state);
        value = { kind: 'Vector8', value: [...ctx.state] as Vector8 };
        break;
      case 'gobernar':
        ctx.state[4] = clamp01(ctx.state[4] + 0.05);
        ctx.state[3] = Math.max(-0.999, Math.min(0.999, ctx.state[3] + 0.05));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'govern',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'intercambiar':
        ctx.state[5] = clamp01(ctx.state[5] + 0.05);
        ctx.state[2] = Math.max(-0.999, Math.min(0.999, ctx.state[2] + 0.05));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'exchange',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'inocular':
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] + 0.08));
        ctx.state[2] = Math.max(-0.999, Math.min(0.999, ctx.state[2] + 0.02));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'inoculate',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'cosechar':
        ctx.state[5] = clamp01(ctx.state[5] + 0.10);
        ctx.state[1] = Math.max(-0.999, Math.min(0.999, ctx.state[1] + 0.05));
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'harvest',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;
      case 'meditar':
        ctx.state[7] = clamp01(ctx.state[7] - 0.15);
        ctx.state[4] = clamp01(ctx.state[4] + 0.02);
        value = {
          kind: 'Effect',
          effectType: 'meditate',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;

      // --- Lote 6: Cierre de Diccionario (73/73) ---
      case 'cultivar':
        ctx.state[0] = Math.max(-0.999, Math.min(0.999, ctx.state[0] + 0.08));
        ctx.state[2] = Math.max(-0.999, Math.min(0.999, ctx.state[2] + 0.08));
        ctx.state[5] = clamp01(ctx.state[5] + 0.05);
        projectOntoDisk(ctx.state);
        value = {
          kind: 'Effect',
          effectType: 'cultivate',
          payload: `${cmd.verb.rawName} sobre ${cmd.subject.rawName}`,
        };
        break;

      default:
        if (verbDef) {
          value = { kind: 'Null' };
        } else {
          throw new EvalError({ kind: 'UnknownVerb', verb: cmd.verb.rawName });
        }
    }

    ctx.history.push(
      `exec: ${cmd.verb.rawName}:${cmd.subject.rawName}[${cmd.params.length}] → ${valueKindName(value)}`
    );
    return value;
  }

  // ---- Validación de invariantes ----

  private static validateInvariants(ctx: ExecutionContext): void {
    for (const inv of ctx.invariants) {
      const actual = invariantValue(ctx, inv);
      if (actual === null) continue;

      let passes = false;
      switch (inv.op) {
        case 'Gte':
          passes = actual >= inv.value;
          break;
        case 'Lte':
          passes = actual <= inv.value;
          break;
        case 'Gt':
          passes = actual > inv.value;
          break;
        case 'Lt':
          passes = actual < inv.value;
          break;
        case 'Eq':
          passes = Math.abs(actual - inv.value) < 1e-9;
          break;
        case 'Neq':
          passes = Math.abs(actual - inv.value) >= 1e-9;
          break;
      }

      if (!passes) {
        throw new EvalError({
          kind: 'InvariantViolation',
          name: inv.subject,
          expected: `${inv.op} ${inv.value}`,
          actual,
        });
      }
    }
  }

  private static validateManifiesto(ctx: ExecutionContext): void {
    const expectedRaw = ctx.manifiesto?.tipo;
    if (expectedRaw === undefined || !ctx.hasResidue) return;

    const expected = expectedRaw.trim().toLowerCase();
    if (ctx.residueTipo === undefined) {
      throw new EvalError({
        kind: 'ManifestMismatch',
        expected: expectedRaw,
      });
    }

    const actual = ctx.residueTipo.trim().toLowerCase();
    const matches =
      expected === 'image'
        ? actual === 'image' || actual.startsWith('image/')
        : actual === expected;

    if (!matches) {
      throw new EvalError({
        kind: 'ManifestMismatch',
        expected: expectedRaw,
        actual: ctx.residueTipo,
      });
    }

    const magicOk = matchesMagicBytes(expected, ctx.residueBytes ?? new Uint8Array(0));
    if (magicOk === false) {
      throw new EvalError({
        kind: 'MagicBytesMismatch',
        tipo: expectedRaw,
      });
    }

    const fmtRaw = ctx.manifiesto?.formato;
    if (fmtRaw !== undefined) {
      const fmt = fmtRaw.trim().toLowerCase();
      if (fmt === 'avif' || fmt === 'webp' || fmt === 'opus' || fmt === 'aac') {
        const fmtOk = matchesMagicBytes(fmt, ctx.residueBytes ?? new Uint8Array(0));
        if (fmtOk !== true) {
          throw new EvalError({
            kind: 'MagicBytesMismatch',
            tipo: fmtRaw,
          });
        }
      }
    }
  }

  private static validateRecursos(ctx: ExecutionContext): void {
    const res = ctx.recursosDeclarados;
    const caps = ctx.runtimeCapabilities;
    if (!res || !caps) return;

    if (res.memoriaMax !== undefined && caps.maxMemory !== undefined) {
      const reqBytes = parseMemoryBudgetBytes(res.memoriaMax);
      const avail = resolveMemoryCapability(caps.maxMemory);
      if (reqBytes !== null && avail !== null && reqBytes > avail.bytes) {
        throw new EvalError({
          kind: 'InsufficientResources',
          required: res.memoriaMax,
          available: avail.label,
        });
      }
    }

    if (res.gpuMax !== undefined && caps.maxGpu !== undefined) {
      const reqBytes = parseMemoryBudgetBytes(res.gpuMax);
      const avail = resolveMemoryCapability(caps.maxGpu);
      if (reqBytes !== null && avail !== null && reqBytes > avail.bytes) {
        throw new EvalError({
          kind: 'InsufficientResources',
          required: res.gpuMax,
          available: avail.label,
        });
      }
    }

    if (res.cpuMax !== undefined && caps.maxCpuPercent !== undefined) {
      const reqPct = parseCpuPercent(res.cpuMax);
      if (reqPct !== null && reqPct > caps.maxCpuPercent) {
        throw new EvalError({
          kind: 'InsufficientResources',
          required: res.cpuMax,
          available: `${caps.maxCpuPercent}%`,
        });
      }
    }
  }

  private static validateNavTree(ctx: ExecutionContext): void {
    if (ctx.navNodes.length === 0) {
      ctx.navTree = undefined;
      return;
    }

    const nodes = ctx.navNodes.map(cloneNavNode);
    const idToIdx = new Map<string, number>();
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (idToIdx.has(node.id)) {
        throw new EvalError({ kind: 'NavDuplicateNode', id: node.id });
      }
      idToIdx.set(node.id, i);
    }

    // 1. Validar padres e hijos explícitos, y auto-asignar hijos a padres.
    for (const node of nodes) {
      if (node.padre !== undefined) {
        const parentIdx = idToIdx.get(node.padre);
        if (parentIdx === undefined) {
          throw new EvalError({
            kind: 'NavParentNotFound',
            node: node.id,
            parent: node.padre,
          });
        }
        if (!nodes[parentIdx].hijos.includes(node.id)) {
          nodes[parentIdx].hijos.push(node.id);
        }
      }
      for (const childId of node.hijos) {
        if (!idToIdx.has(childId)) {
          throw new EvalError({
            kind: 'NavChildNotFound',
            node: node.id,
            child: childId,
          });
        }
      }
    }

    // 2. Detectar ciclos en cadenas `padre` (ej. A -> B -> A o A -> A).
    const color = new Uint8Array(nodes.length); // 0 unvisited, 1 visiting, 2 visited
    for (let startIdx = 0; startIdx < nodes.length; startIdx++) {
      if (color[startIdx] !== 0) continue;
      let curr: number | undefined = startIdx;
      const pathIndices: number[] = [];
      while (curr !== undefined) {
        if (color[curr] === 1) {
          throw new EvalError({ kind: 'NavCycleDetected', node: nodes[curr].id });
        }
        if (color[curr] === 2) break;
        color[curr] = 1;
        pathIndices.push(curr);
        const parentId: string | undefined = nodes[curr].padre;
        curr = parentId !== undefined ? idToIdx.get(parentId) : undefined;
      }
      for (const idx of pathIndices) {
        color[idx] = 2;
      }
    }

    // 2b. Detectar ciclos en `hijos` explícitos.
    const childColor = new Uint8Array(nodes.length);
    const dfsChildren = (idx: number): void => {
      childColor[idx] = 1;
      for (const childId of nodes[idx].hijos) {
        const cIdx = idToIdx.get(childId);
        if (cIdx === undefined) continue;
        if (childColor[cIdx] === 1) {
          throw new EvalError({ kind: 'NavCycleDetected', node: nodes[cIdx].id });
        }
        if (childColor[cIdx] === 0) {
          dfsChildren(cIdx);
        }
      }
      childColor[idx] = 2;
    };
    for (let i = 0; i < nodes.length; i++) {
      if (childColor[i] === 0) {
        dfsChildren(i);
      }
    }

    // 3. Validar referencias `Residuo` y `Modulo`.
    const moduleNames = new Set<string>();
    for (const m of ctx.modulos) moduleNames.add(m.nombre);
    for (const e of ctx.indice.modules) moduleNames.add(e.name);

    for (const node of nodes) {
      if (!node.contenido) continue;
      if (node.contenido.kind === 'Residuo') {
        if (!ctx.residuoIds.has(node.contenido.id)) {
          throw new EvalError({
            kind: 'NavReferenceNotFound',
            node: node.id,
            refKind: 'Residuo',
            target: node.contenido.id,
          });
        }
      } else if (node.contenido.kind === 'Modulo') {
        if (!moduleNames.has(node.contenido.id)) {
          throw new EvalError({
            kind: 'NavReferenceNotFound',
            node: node.id,
            refKind: 'Modulo',
            target: node.contenido.id,
          });
        }
      }
    }

    const rootNode = nodes.find((n) => n.padre === undefined)?.id;
    ctx.navTree = {
      nodes,
      ...(rootNode !== undefined ? { root_node: rootNode } : {}),
    };
  }

  private static validateIndice(ctx: ExecutionContext): void {
    if (ctx.indice.modules.length === 0) return;

    const modMap = new Map<string, ModuloItem>();
    for (const m of ctx.modulos) {
      modMap.set(m.nombre, m);
    }

    const indexNames = new Set<string>();
    const depsMap = new Map<string, string[]>();
    for (const entry of ctx.indice.modules) {
      indexNames.add(entry.name);
      depsMap.set(entry.name, entry.deps);
    }

    for (const entry of ctx.indice.modules) {
      const mod = modMap.get(entry.name);
      if (!mod) {
        throw new EvalError({
          kind: 'IndexModuleNotFound',
          name: entry.name,
        });
      }

      const actual = mod.hash ?? computeModuleHash(mod.recurso);
      const expectedNorm = normalizeBlake3Hash(entry.hash);
      const actualNorm = normalizeBlake3Hash(actual);
      if (!expectedNorm || expectedNorm !== actualNorm) {
        throw new EvalError({
          kind: 'IndexHashMismatch',
          name: entry.name,
          expected: entry.hash,
          actual,
        });
      }

      for (const dep of entry.deps) {
        if (!indexNames.has(dep) && !modMap.has(dep)) {
          throw new EvalError({
            kind: 'IndexDependencyNotFound',
            module: entry.name,
            dep,
          });
        }
      }
    }

    // 3-color DFS cycle detection: 0 = unvisited, 1 = visiting, 2 = visited
    const state = new Map<string, number>();
    const visit = (node: string): void => {
      const st = state.get(node) ?? 0;
      if (st === 1) {
        throw new EvalError({ kind: 'IndexCycleDetected', module: node });
      }
      if (st === 2) return;
      state.set(node, 1);
      for (const dep of depsMap.get(node) ?? []) {
        visit(dep);
      }
      state.set(node, 2);
    };

    for (const entry of ctx.indice.modules) {
      visit(entry.name);
    }
  }

  private static validateModuleCalls(ctx: ExecutionContext): void {
    for (const call of ctx.moduleCalls) {
      Evaluator.authorizeModuleAction(ctx, call.module, call.action, call.requiredCapability);
      if (isNetworkModuleAction(call.action)) {
        const target = parseNetworkCallTarget(
          call.action,
          call.requiredCapability,
          ctx.telemetria
        );
        authorizeNetworkRequest(
          ctx.telemetria,
          {
            modulo: call.module,
            dato: target.dato,
            destino: target.destino,
            protocolo: target.protocolo,
          },
          ctx.historial_telemetria
        );
      }
      ctx.history.push(`llamar: ${call.module} -> ${call.action} autorizado`);
    }
  }

  private static validateFirma(
    rima: Rima,
    ctx: ExecutionContext,
    expectedPublicKey?: Uint8Array
  ): void {
    const firma = ctx.firma;
    if (!firma) return;

    if (ctx.firmaCount > 1) {
      throw new EvalError({
        kind: 'InvalidSignature',
        reason: 'múltiples bloques FIRMA detectados',
      });
    }

    if (firma.algoritmo.trim().toUpperCase() !== 'ML-DSA-44') {
      throw new EvalError({
        kind: 'InvalidSignature',
        reason: `algoritmo no soportado: '${firma.algoritmo}'`,
      });
    }

    const payload = rima.signedPayload;
    if (payload === undefined) {
      throw new EvalError({
        kind: 'InvalidSignature',
        reason: 'contenido canónico firmado no disponible',
      });
    }

    const declaredHashRaw = firma.hash?.trim();
    if (!declaredHashRaw) {
      throw new EvalError({
        kind: 'InvalidSignature',
        reason: 'falta campo Hash en FIRMA',
      });
    }

    if (declaredHashRaw.slice(0, 7).toLowerCase() !== 'blake3:') {
      throw new EvalError({
        kind: 'InvalidSignature',
        reason: 'Hash debe usar prefijo blake3:',
      });
    }

    const declaredHex = declaredHashRaw.slice(7);
    if (!/^[0-9a-fA-F]{64}$/.test(declaredHex)) {
      throw new EvalError({
        kind: 'InvalidSignature',
        reason: 'formato de hash BLAKE3 inválido',
      });
    }

    const msgBytes = new TextEncoder().encode(payload);
    const computedHex = Blake3.hex(msgBytes);
    if (declaredHex.toLowerCase() !== computedHex.toLowerCase()) {
      throw new EvalError({
        kind: 'InvalidSignature',
        reason: 'hash BLAKE3 no coincide con el contenido',
      });
    }

    if (!firma.sello) {
      throw new EvalError({
        kind: 'InvalidSignature',
        reason: 'falta campo Sello en FIRMA',
      });
    }
    const sigBytes = decodeBase64(firma.sello);
    if (!sigBytes || sigBytes.length !== 2420) {
      throw new EvalError({
        kind: 'InvalidSignature',
        reason: 'Sello Base64 o longitud de firma ML-DSA-44 inválida',
      });
    }

    let pkBytes: Uint8Array;
    if (firma.publicKey) {
      const decodedPk = decodeBase64(firma.publicKey);
      if (!decodedPk || decodedPk.length !== 1312) {
        throw new EvalError({
          kind: 'InvalidSignature',
          reason: 'PublicKey Base64 o longitud ML-DSA-44 inválida',
        });
      }
      if (expectedPublicKey) {
        if (
          expectedPublicKey.length !== decodedPk.length ||
          !decodedPk.every((b, i) => b === expectedPublicKey[i])
        ) {
          throw new EvalError({
            kind: 'InvalidSignature',
            reason: 'PublicKey embebida no coincide con la llave esperada',
          });
        }
      }
      pkBytes = decodedPk;
    } else if (expectedPublicKey) {
      if (expectedPublicKey.length !== 1312) {
        throw new EvalError({
          kind: 'InvalidSignature',
          reason: 'longitud de llave pública esperada inválida',
        });
      }
      pkBytes = expectedPublicKey;
    } else {
      throw new EvalError({
        kind: 'InvalidSignature',
        reason: 'falta PublicKey para verificar el Sello ML-DSA-44',
      });
    }

    if (!MLDSA44Engine.verify(msgBytes, sigBytes, pkBytes)) {
      throw new EvalError({
        kind: 'InvalidSignature',
        reason: 'firma ML-DSA-44 inválida',
      });
    }

    ctx.firmaVerificada = true;
    ctx.history.push('firma verificada: ML-DSA-44 + blake3');
  }
}

function resolveMemoryCapability(
  spec: string | number
): { bytes: number; label: string } | null {
  if (typeof spec === 'number') {
    if (!Number.isFinite(spec) || spec < 0) return null;
    return { bytes: Math.round(spec), label: formatBytesHuman(spec) };
  }
  const bytes = parseMemoryBudgetBytes(spec);
  if (bytes === null) return null;
  return { bytes, label: spec.trim() };
}

function mergeUniqueStrings(base: readonly string[] | undefined, extra: readonly string[] | undefined): string[] {
  const out: string[] = [];
  for (const val of base ?? []) {
    if (!out.includes(val)) out.push(val);
  }
  for (const val of extra ?? []) {
    if (!out.includes(val)) out.push(val);
  }
  return out;
}

function capabilityActionMatches(pattern: string, action: string): boolean {
  const p = pattern.trim();
  const a = action.trim();
  if (!p || !a) return false;
  if (p === '*' || p === a) return true;
  if (p.endsWith('.*')) {
    const prefix = p.slice(0, -2);
    return a === prefix || a.startsWith(`${prefix}.`);
  }
  return !p.includes('.') && a.startsWith(`${p}.`);
}

function capabilityMatches(declared: string, required: string): boolean {
  const d = declared.trim();
  const r = required.trim();
  if (!d || !r) return false;
  if (d === '*' || d === r) return true;
  if (d.endsWith(':*')) {
    const scope = d.slice(0, -2);
    return r === scope || r.startsWith(`${scope}:`);
  }
  return false;
}

function authorizeModulePolicy(
  modulos: readonly ModuloItem[],
  indice: IndexBlock,
  moduleName: string,
  requiredCapability: string | undefined,
  action: string
): void {
  const mod = modulos.find((m) => m.nombre === moduleName);
  const entry = indice.modules.find((e) => e.name === moduleName);

  const capacidades = mergeUniqueStrings(mod?.capacidades, entry?.capacidades);
  const puedeLlamar = mergeUniqueStrings(mod?.puede_llamar, entry?.puede_llamar);
  const noPuedeLlamar = mergeUniqueStrings(mod?.no_puede_llamar, entry?.no_puede_llamar);
  const restringido =
    Boolean(mod?.restringido) ||
    capacidades.length > 0 ||
    puedeLlamar.length > 0 ||
    noPuedeLlamar.length > 0;

  if (!restringido) {
    return;
  }

  const actionTrimmed = action.trim();
  if (actionTrimmed && noPuedeLlamar.some((p) => capabilityActionMatches(p, actionTrimmed))) {
    throw new EvalError({
      kind: 'ExplicitlyForbidden',
      module: moduleName,
      action: actionTrimmed,
    });
  }

  const capTrimmed = requiredCapability?.trim();
  if (capTrimmed && !capacidades.some((d) => capabilityMatches(d, capTrimmed))) {
    throw new EvalError({
      kind: 'CapabilityDenied',
      module: moduleName,
      capability: capTrimmed,
    });
  }

  if (actionTrimmed && !puedeLlamar.some((p) => capabilityActionMatches(p, actionTrimmed))) {
    throw new EvalError({
      kind: 'CallNotAllowed',
      module: moduleName,
      action: actionTrimmed,
    });
  }
}

function invariantValue(ctx: ExecutionContext, inv: InvariantExpr): number | null {
  switch (inv.subject.toLowerCase()) {
    case 'etica':
    case 'ética':
    case 'η':
      return ctx.state[4];
    case 'incertidumbre':
    case 'υ':
      return ctx.state[7];
    case 'causalidad':
    case 'χ':
      return ctx.state[3];
    case 'energetica':
    case 'energética':
    case 'ε':
      return ctx.state[5];
    case 'resonancia':
    case 'ω':
      return ctx.state[6];
    default:
      return null;
  }
}

// ============================================================================
// FACADE
// ============================================================================

export function evaluate(
  rima: Rima,
  pkOrOptions?: Uint8Array | EvaluateOptions
): EvaluationResult {
  return Evaluator.evaluate(rima, pkOrOptions);
}

export async function evaluateAsync(
  rima: Rima,
  pkOrOptions?: Uint8Array | EvaluateOptions
): Promise<EvaluationResult> {
  return Evaluator.evaluateAsync(rima, pkOrOptions);
}

export function rollback(ctx: ExecutionContext): boolean {
  return Evaluator.rollback(ctx);
}

export function authorizeModuleAction(
  target: { modulos?: readonly ModuloItem[]; indice: IndexBlock },
  moduleName: string,
  action: string,
  requiredCapability?: string
): void {
  Evaluator.authorizeModuleAction(target, moduleName, action, requiredCapability);
}

// ============================================================================
// FASE E.5: TELEMETRÍA DECLARATIVA (WHITELIST, RANGOS Y CONSENTIMIENTO)
// ============================================================================

export interface NetworkTelemetryRequest {
  modulo?: string;
  dato?: string;
  datos?: string[];
  valoresNumericos?: Record<string, number>;
  valorNum?: number;
  destino: string;
  protocolo?: string;
}

export interface TelemetryEnforcementOptions {
  consentMap?: Readonly<Record<string, boolean>>;
  revokedAll?: boolean;
  onLog?: (entry: TelemetriaLogEntry) => void;
}

let telemetryLogCounter = 0;

function createTelemetriaLogEntry(
  modulo: string,
  dato: string,
  destino: string,
  protocolo: string,
  permitido: boolean,
  motivo: string
): TelemetriaLogEntry {
  telemetryLogCounter += 1;
  return {
    id: `tel_${Date.now()}_${telemetryLogCounter}`,
    timestamp: Date.now(),
    modulo,
    dato,
    destino,
    protocolo,
    permitido,
    motivo,
  };
}

function cloneTelemetriaBlock(t: TelemetriaBlock): TelemetriaBlock {
  return {
    proposito: t.proposito,
    destinos: t.destinos.map((d) => ({ ...d })),
    datos_permitidos: t.datos_permitidos.map((d) => ({ ...d })),
    datos_prohibidos: [...t.datos_prohibidos],
    frecuencia: t.frecuencia,
    retencion: t.retencion,
    consentimiento: t.consentimiento,
    whitelist: t.whitelist.map((w) => ({ ...w })),
  };
}

function isNetworkModuleAction(action: string): boolean {
  const lower = action.trim().toLowerCase();
  return (
    lower.startsWith('red.') ||
    lower.startsWith('net.') ||
    lower.startsWith('network.') ||
    lower.startsWith('telemetria.') ||
    lower.startsWith('http.') ||
    lower.startsWith('https.') ||
    lower.startsWith('ws.') ||
    lower.startsWith('wss.') ||
    lower === 'fetch' ||
    lower === 'xhr' ||
    lower === 'xmlhttprequest' ||
    lower === 'websocket' ||
    lower === 'sendbeacon' ||
    lower === 'webtransport' ||
    lower === 'eventsource'
  );
}

function parseNetworkCallTarget(
  action: string,
  requiredCapability?: string,
  telemetria?: TelemetriaBlock
): { dato: string; destino: string; protocolo: string } {
  let dato = '';
  if (requiredCapability) {
    const idx = requiredCapability.indexOf(':');
    if (idx !== -1) {
      const rhs = requiredCapability.slice(idx + 1).trim();
      if (rhs && rhs !== 'write' && rhs !== 'read' && rhs !== 'send') {
        dato = rhs;
      }
    }
  }
  if (!dato && telemetria && telemetria.datos_permitidos.length > 0) {
    dato = telemetria.datos_permitidos[0].nombre;
  }
  if (!dato) {
    dato = action.trim();
  }
  const firstDest = telemetria?.destinos[0];
  return {
    dato,
    destino: firstDest?.url ?? action.trim(),
    protocolo: firstDest?.protocolo ?? 'HTTPS',
  };
}

export function normalizeTelemetryUrlBase(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  return trimmed.split(/[?#]/)[0]?.toLowerCase() ?? '';
}

function extractUrlHost(raw: string): string | null {
  const lower = raw.trim().toLowerCase();
  const schemeIdx = lower.indexOf('://');
  const afterScheme = schemeIdx !== -1 ? lower.slice(schemeIdx + 3) : lower;
  const authority = afterScheme.split(/[/?#]/)[0];
  return authority ? authority : null;
}

export function telemetryDestinationMatches(declaredUrl: string, requestedUrl: string): boolean {
  const dec = normalizeTelemetryUrlBase(declaredUrl);
  const req = normalizeTelemetryUrlBase(requestedUrl);
  if (!dec || !req) return false;
  if (dec === '*' || dec === req) return true;
  if (req.startsWith(`${dec}/`)) return true;
  const decHost = extractUrlHost(dec);
  const reqHost = extractUrlHost(req);
  if (decHost && reqHost && decHost === reqHost && !dec.includes('/')) {
    return true;
  }
  return false;
}

export function telemetryProtocolMatches(
  declaredProto: string,
  requestedProto: string,
  url: string
): boolean {
  const dec = declaredProto.trim().toUpperCase();
  const req = requestedProto.trim().toUpperCase();
  if (!dec || dec === '*') return true;

  let effectiveReq = req;
  if (!effectiveReq) {
    const lowerUrl = url.trim().toLowerCase();
    if (lowerUrl.startsWith('wss://')) effectiveReq = 'WSS';
    else if (lowerUrl.startsWith('ws://')) effectiveReq = 'WS';
    else if (lowerUrl.startsWith('https://')) effectiveReq = 'HTTPS';
    else if (lowerUrl.startsWith('http://')) effectiveReq = 'HTTP';
    else effectiveReq = dec;
  }

  if (dec === effectiveReq) return true;
  switch (dec) {
    case 'HTTPS':
    case 'FETCH':
    case 'XHR':
    case 'BEACON':
    case 'EVENTSOURCE':
      return (
        effectiveReq === 'HTTPS' ||
        effectiveReq === 'FETCH' ||
        effectiveReq === 'XHR' ||
        effectiveReq === 'BEACON' ||
        effectiveReq === 'EVENTSOURCE' ||
        effectiveReq === 'WEBTRANSPORT'
      );
    case 'HTTP':
      return (
        effectiveReq === 'HTTP' ||
        effectiveReq === 'HTTPS' ||
        effectiveReq === 'FETCH' ||
        effectiveReq === 'XHR' ||
        effectiveReq === 'BEACON' ||
        effectiveReq === 'EVENTSOURCE'
      );
    case 'WSS':
    case 'WEBSOCKET':
      return effectiveReq === 'WSS' || effectiveReq === 'WEBSOCKET';
    case 'WS':
      return effectiveReq === 'WS' || effectiveReq === 'WSS' || effectiveReq === 'WEBSOCKET';
    case 'WEBTRANSPORT':
      return effectiveReq === 'WEBTRANSPORT' || effectiveReq === 'HTTPS';
    case 'MQTT/TLS':
    case 'MQTTS':
      return (
        effectiveReq === 'MQTT/TLS' ||
        effectiveReq === 'MQTTS' ||
        effectiveReq === 'WSS' ||
        effectiveReq === 'HTTPS'
      );
    default:
      return false;
  }
}

export function telemetryValueInRange(value: number, rangeSpec: string): boolean {
  const clean = rangeSpec.trim();
  const idx = clean.indexOf('..');
  if (idx === -1) return true;
  const minVal = Number(clean.slice(0, idx).trim());
  const maxVal = Number(clean.slice(idx + 2).trim());
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return true;
  return Number.isFinite(value) && value >= minVal && value <= maxVal;
}

export function authorizeNetworkRequest(
  telemetria: TelemetriaBlock | undefined,
  request: NetworkTelemetryRequest,
  historialLog?: TelemetriaLogEntry[],
  options?: TelemetryEnforcementOptions
): TelemetriaLogEntry {
  const modClean = request.modulo?.trim() || 'runtime';
  const destClean = request.destino.trim();
  const protoClean = request.protocolo?.trim() || '';
  const requestedDatos = Array.from(
    new Set(
      [
        ...(request.dato ? [request.dato.trim()] : []),
        ...(request.datos ?? []).map((d) => d.trim()),
        ...Object.keys(request.valoresNumericos ?? {}).map((k) => k.trim()),
      ].filter(Boolean)
    )
  );
  const primaryDato = requestedDatos[0] ?? '';

  const recordAndThrow = (
    datoLabel: string,
    motivo: string,
    requiredErr = false
  ): never => {
    const entry = createTelemetriaLogEntry(
      modClean,
      datoLabel,
      destClean,
      protoClean || 'HTTPS',
      false,
      motivo
    );
    historialLog?.push(entry);
    options?.onLog?.(entry);
    if (requiredErr) {
      throw new EvalError({
        kind: 'TelemetryRequired',
        modulo: modClean,
        action: destClean || datoLabel || 'network',
      });
    }
    throw new EvalError({
      kind: 'TelemetryViolation',
      modulo: modClean,
      dato: datoLabel,
      destino: destClean,
      motivo,
    });
  };

  if (!telemetria) {
    recordAndThrow(
      primaryDato || '*',
      `el archivo .koko no declara bloque TELEMETRIA para '${destClean || primaryDato || 'red'}'`,
      true
    );
  }
  const tel = telemetria!;

  if (options?.revokedAll) {
    recordAndThrow(primaryDato || '*', 'Todos los permisos de telemetría fueron revocados por el usuario');
  }

  if (!destClean) {
    recordAndThrow(primaryDato || '*', 'Destino vacío no autorizado en TELEMETRIA.DESTINOS');
  }

  for (const d of requestedDatos) {
    if (tel.datos_prohibidos.some((p) => p.trim().toLowerCase() === d.toLowerCase())) {
      recordAndThrow(d, 'Dato prohibido explícitamente en DATOS_PROHIBIDOS');
    }
  }

  const matchingEntries = tel.whitelist.filter((w) =>
    telemetryDestinationMatches(w.destino, destClean)
  );
  if (matchingEntries.length === 0) {
    recordAndThrow(primaryDato || '*', 'Destino no autorizado en TELEMETRIA.DESTINOS');
  }

  if (requestedDatos.length === 0) {
    const protoMatch = matchingEntries.find((w) =>
      telemetryProtocolMatches(w.protocolo, protoClean, destClean)
    );
    if (!protoMatch) {
      recordAndThrow('*', `Protocolo '${protoClean || 'desconocido'}' no autorizado para '${destClean}'`);
    }
    const pm = protoMatch!;
    const entry = createTelemetriaLogEntry(
      modClean,
      pm.dato,
      destClean,
      protoClean || pm.protocolo,
      true,
      'Canal TELEMETRIA autorizado'
    );
    historialLog?.push(entry);
    options?.onLog?.(entry);
    return entry;
  }

  let effectiveProtocol = protoClean;
  for (const d of requestedDatos) {
    if (options?.consentMap) {
      const consentEntry = Object.entries(options.consentMap).find(
        ([key]) => key.trim().toLowerCase() === d.toLowerCase()
      );
      if (consentEntry && consentEntry[1] === false) {
        recordAndThrow(d, 'Permiso revocado o rechazado para este dato por el usuario');
      }
    }

    const matched = matchingEntries.find((w) => w.dato.trim().toLowerCase() === d.toLowerCase());
    if (!matched) {
      recordAndThrow(d, 'Dato no autorizado en TELEMETRIA.DATOS_PERMITIDOS');
    }
    const m = matched!;

    if (!telemetryProtocolMatches(m.protocolo, protoClean, destClean)) {
      recordAndThrow(d, `Protocolo '${protoClean}' incompatible con '${m.protocolo}'`);
    }
    if (!effectiveProtocol) {
      effectiveProtocol = m.protocolo;
    }

    const numericCandidate =
      request.valoresNumericos?.[d] ?? (d === primaryDato ? request.valorNum : undefined);
    if (numericCandidate !== undefined && Number.isFinite(numericCandidate)) {
      const spec = tel.datos_permitidos.find(
        (item) => item.nombre.trim().toLowerCase() === d.toLowerCase()
      );
      if (spec?.rango && !telemetryValueInRange(numericCandidate, spec.rango)) {
        recordAndThrow(d, `Valor ${numericCandidate} fuera de rango permitido '${spec.rango}'`);
      }
    }
  }

  const entry = createTelemetriaLogEntry(
    modClean,
    requestedDatos.join(', '),
    destClean,
    effectiveProtocol || 'HTTPS',
    true,
    'Whitelist TELEMETRIA verificada'
  );
  historialLog?.push(entry);
  options?.onLog?.(entry);
  return entry;
}

// ============================================================================
// FASE E.4: SEEDS APLICABLES (DELTA UPDATES INCREMENTALES)
// ============================================================================

export type SeedErrorCode =
  | 'SignatureInvalid'
  | 'TargetMismatch'
  | 'BeforeRootMismatch'
  | 'ModuleNotFound'
  | 'ModuleHashMismatch'
  | 'PatchHashMismatch'
  | 'AfterRootMismatch'
  | 'Parse';

export class SeedError extends Error {
  public readonly code: SeedErrorCode;

  constructor(code: SeedErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = 'SeedError';
    this.code = code;
  }
}

export interface Koko {
  rima: Rima;
  indice: IndexBlock;
  modulos: ModuloItem[];
  historial: HistorialBlock;
  rootHash: string;
  originRoot?: string;
}

function cloneSeed(seed: Seed): Seed {
  return {
    ...(seed.id !== undefined ? { id: seed.id } : {}),
    target: seed.target,
    before_root: seed.before_root,
    after_root: seed.after_root,
    changes: seed.changes.map((c) => ({ ...c })),
    ...(seed.firma ? { firma: { ...seed.firma } } : {}),
    changelog: seed.changelog,
    ...(seed.resumen !== undefined ? { resumen: seed.resumen } : {}),
  };
}

function cloneRimaForKoko(rima: Rima): Rima {
  return {
    ...rima,
    statements: rima.statements.map((stmt) => {
      if (stmt.node.kind === 'Index') {
        return {
          ...stmt,
          node: {
            kind: 'Index',
            index: {
              modules: stmt.node.index.modules.map((m) => ({
                ...m,
                deps: [...m.deps],
                capacidades: [...m.capacidades],
                puede_llamar: [...m.puede_llamar],
                no_puede_llamar: [...m.no_puede_llamar],
              })),
            },
          },
        };
      }
      if (stmt.node.kind === 'Modulos') {
        return {
          ...stmt,
          node: {
            kind: 'Modulos',
            modulos: stmt.node.modulos.map((m) => ({
              ...m,
              capacidades: [...m.capacidades],
              puede_llamar: [...m.puede_llamar],
              no_puede_llamar: [...m.no_puede_llamar],
            })),
          },
        };
      }
      if (stmt.node.kind === 'Historial') {
        return {
          ...stmt,
          node: {
            kind: 'Historial',
            historial: {
              seeds: [...stmt.node.historial.seeds],
              ...(stmt.node.historial.seedEntries
                ? { seedEntries: stmt.node.historial.seedEntries.map(cloneSeed) }
                : {}),
            },
          },
        };
      }
      if (stmt.node.kind === 'Seed') {
        return {
          ...stmt,
          node: {
            kind: 'Seed',
            seed: cloneSeed(stmt.node.seed),
          },
        };
      }
      return stmt;
    }),
  };
}

export function createKokoFromSource(source: string): Koko {
  try {
    const rima = ParserV2.parse(source);
    return createKokoFromRima(rima);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new SeedError('Parse', msg);
  }
}

export function createKokoFromRima(rima: Rima): Koko {
  const cloned = cloneRimaForKoko(rima);
  const indice: IndexBlock = { modules: [] };
  const modulos: ModuloItem[] = [];
  const historial: HistorialBlock = { seeds: [], seedEntries: [] };

  for (const stmt of cloned.statements) {
    switch (stmt.node.kind) {
      case 'Index':
        indice.modules.push(
          ...stmt.node.index.modules.map((m) => ({
            ...m,
            deps: [...m.deps],
            capacidades: [...m.capacidades],
            puede_llamar: [...m.puede_llamar],
            no_puede_llamar: [...m.no_puede_llamar],
          }))
        );
        break;
      case 'Modulos':
        modulos.push(
          ...stmt.node.modulos.map((m) => ({
            ...m,
            capacidades: [...m.capacidades],
            puede_llamar: [...m.puede_llamar],
            no_puede_llamar: [...m.no_puede_llamar],
          }))
        );
        break;
      case 'Historial':
        historial.seeds.push(...stmt.node.historial.seeds);
        if (stmt.node.historial.seedEntries) {
          historial.seedEntries!.push(...stmt.node.historial.seedEntries.map(cloneSeed));
        }
        break;
      case 'Seed': {
        const s = cloneSeed(stmt.node.seed);
        if (s.id && s.id.length > 0) {
          historial.seeds.push(s.id);
        }
        historial.seedEntries!.push(s);
        break;
      }
      default:
        break;
    }
  }

  if (indice.modules.length === 0 && modulos.length > 0) {
    for (const m of modulos) {
      indice.modules.push({
        name: m.nombre,
        hash: m.hash ?? computeModuleHash(m.recurso),
        size_bytes: new TextEncoder().encode(m.recurso).length,
        deps: [],
        capacidades: [...m.capacidades],
        puede_llamar: [...m.puede_llamar],
        no_puede_llamar: [...m.no_puede_llamar],
      });
    }
  }

  const rootHash = computeIndiceRoot(indice);
  return {
    rima: cloned,
    indice,
    modulos,
    historial,
    rootHash,
  };
}

export function verifySeedSignature(seed: Seed, expectedPublicKey?: Uint8Array): boolean {
  const firma = seed.firma;
  if (!firma) {
    if (expectedPublicKey) {
      throw new SeedError('SignatureInvalid', 'falta bloque FIRMA en el seed');
    }
    return false;
  }

  if (firma.algoritmo.trim().toUpperCase() !== 'ML-DSA-44') {
    throw new SeedError('SignatureInvalid', `algoritmo no soportado: '${firma.algoritmo}'`);
  }

  const payload = canonicalSeedPayload(seed);
  const declaredHashRaw = firma.hash?.trim();
  if (!declaredHashRaw) {
    throw new SeedError('SignatureInvalid', 'falta campo Hash en firma del seed');
  }
  if (!declaredHashRaw.toLowerCase().startsWith('blake3:')) {
    throw new SeedError('SignatureInvalid', 'Hash de firma debe usar prefijo blake3:');
  }

  const declaredHex = declaredHashRaw.slice(7);
  if (!/^[0-9a-fA-F]{64}$/.test(declaredHex)) {
    throw new SeedError('SignatureInvalid', 'formato de hash BLAKE3 inválido');
  }

  const payloadBytes = new TextEncoder().encode(payload);
  const computedHex = Blake3.hex(payloadBytes);
  if (declaredHex.toLowerCase() !== computedHex.toLowerCase()) {
    throw new SeedError('SignatureInvalid', 'hash BLAKE3 del seed no coincide con el payload');
  }

  if (!firma.sello) {
    throw new SeedError('SignatureInvalid', 'falta campo Sello en firma del seed');
  }
  const sigBytes = decodeBase64(firma.sello);
  if (!sigBytes || sigBytes.length !== 2420) {
    throw new SeedError(
      'SignatureInvalid',
      'Sello Base64 malformado o longitud de firma ML-DSA-44 inválida'
    );
  }

  let pkBytes: Uint8Array;
  if (firma.publicKey) {
    const decodedPk = decodeBase64(firma.publicKey);
    if (!decodedPk || decodedPk.length !== 1312) {
      throw new SeedError(
        'SignatureInvalid',
        'PublicKey Base64 malformada o longitud ML-DSA-44 inválida'
      );
    }
    if (expectedPublicKey) {
      if (
        expectedPublicKey.length !== decodedPk.length ||
        !decodedPk.every((b, i) => b === expectedPublicKey[i])
      ) {
        throw new SeedError(
          'SignatureInvalid',
          'PublicKey embebida no coincide con la llave esperada'
        );
      }
    }
    pkBytes = decodedPk;
  } else if (expectedPublicKey) {
    if (expectedPublicKey.length !== 1312) {
      throw new SeedError('SignatureInvalid', 'longitud de llave pública esperada inválida');
    }
    pkBytes = expectedPublicKey;
  } else {
    throw new SeedError('SignatureInvalid', 'falta PublicKey para verificar el Sello del seed');
  }

  if (!MLDSA44Engine.verify(payloadBytes, sigBytes, pkBytes)) {
    throw new SeedError('SignatureInvalid', 'firma ML-DSA-44 inválida');
  }

  return true;
}

export function aplicarSeed(
  kokoActual: Koko,
  seed: Seed,
  expectedPublicKey?: Uint8Array
): Koko {
  // 1. Verificar firma del autor del seed (si está firmado o se exige PK)
  verifySeedSignature(seed, expectedPublicKey);

  // 2. Verificar target y before_root contra la raíz actual del .koko
  const actualRoot = computeIndiceRoot(kokoActual.indice);
  const actualRootNorm = normalizeBlake3Hash(actualRoot);

  if (seed.target.trim().length > 0) {
    const targetNorm = normalizeBlake3Hash(seed.target);
    const originMatches =
      kokoActual.originRoot !== undefined &&
      normalizeBlake3Hash(kokoActual.originRoot) === targetNorm;
    if (!originMatches && targetNorm !== actualRootNorm) {
      throw new SeedError(
        'TargetMismatch',
        `el seed apunta al target '${seed.target}', pero el .koko actual es '${kokoActual.originRoot ?? actualRoot}'`
      );
    }
  }

  const beforeNorm = normalizeBlake3Hash(seed.before_root);
  if (!beforeNorm || beforeNorm !== actualRootNorm) {
    throw new SeedError(
      'BeforeRootMismatch',
      `before_root esperado '${seed.before_root}', raíz actual '${actualRoot}'`
    );
  }

  // 3. Reemplazar cada módulo modificado y 4. Recalcular hash BLAKE3
  const newIndice: IndexBlock = {
    modules: kokoActual.indice.modules.map((m) => ({
      ...m,
      deps: [...m.deps],
      capacidades: [...m.capacidades],
      puede_llamar: [...m.puede_llamar],
      no_puede_llamar: [...m.no_puede_llamar],
    })),
  };
  const newModulos: ModuloItem[] = kokoActual.modulos.map((m) => ({
    ...m,
    capacidades: [...m.capacidades],
    puede_llamar: [...m.puede_llamar],
    no_puede_llamar: [...m.no_puede_llamar],
  }));

  const encoder = new TextEncoder();

  for (const change of seed.changes) {
    const modPos = newModulos.findIndex((m) => m.nombre === change.module);
    const idxPos = newIndice.modules.findIndex((e) => e.name === change.module);

    if (modPos === -1 && idxPos === -1) {
      throw new SeedError(
        'ModuleNotFound',
        `módulo '${change.module}' no existe en el .koko actual`
      );
    }

    const currentHash =
      idxPos !== -1
        ? newIndice.modules[idxPos].hash
        : newModulos[modPos].hash ?? computeModuleHash(newModulos[modPos].recurso);

    if (
      change.hash_old.trim().length > 0 &&
      normalizeBlake3Hash(change.hash_old) !== normalizeBlake3Hash(currentHash)
    ) {
      throw new SeedError(
        'ModuleHashMismatch',
        `módulo '${change.module}' tiene hash '${currentHash}' pero el seed esperaba '${change.hash_old}'`
      );
    }

    const newHash = computeModuleHash(change.patch);
    if (
      change.hash_new.trim().length > 0 &&
      normalizeBlake3Hash(change.hash_new) !== normalizeBlake3Hash(newHash)
    ) {
      throw new SeedError(
        'PatchHashMismatch',
        `patch para '${change.module}' produce hash '${newHash}' distinto de '${change.hash_new}'`
      );
    }

    if (modPos !== -1) {
      newModulos[modPos].recurso = change.patch;
      newModulos[modPos].hash = newHash;
    }
    if (idxPos !== -1) {
      newIndice.modules[idxPos].hash = newHash;
      newIndice.modules[idxPos].size_bytes = encoder.encode(change.patch).length;
    }
  }

  // 5. Recalcular el hash del INDICE completo
  const newRoot = computeIndiceRoot(newIndice);

  // 6. Verificar que el resultado tiene seed.after_root
  const afterNorm = normalizeBlake3Hash(seed.after_root);
  if (!afterNorm || afterNorm !== normalizeBlake3Hash(newRoot)) {
    throw new SeedError(
      'AfterRootMismatch',
      `after_root esperado '${seed.after_root}', resultado recalculado '${newRoot}'`
    );
  }

  // 7. Sincronizar AST Rima e HistorialBlock
  const newRima = cloneRimaForKoko(kokoActual.rima);
  let updatedIndiceStmt = false;
  for (const stmt of newRima.statements) {
    if (stmt.node.kind === 'Index' && !updatedIndiceStmt) {
      stmt.node.index = {
        modules: newIndice.modules.map((m) => ({
          ...m,
          deps: [...m.deps],
          capacidades: [...m.capacidades],
          puede_llamar: [...m.puede_llamar],
          no_puede_llamar: [...m.no_puede_llamar],
        })),
      };
      updatedIndiceStmt = true;
    } else if (stmt.node.kind === 'Modulos') {
      stmt.node.modulos = stmt.node.modulos.map((m) => {
        const updated = newModulos.find((nm) => nm.nombre === m.nombre);
        return updated
          ? {
              ...updated,
              capacidades: [...updated.capacidades],
              puede_llamar: [...updated.puede_llamar],
              no_puede_llamar: [...updated.no_puede_llamar],
            }
          : m;
      });
    }
  }

  const newSeeds = [...kokoActual.historial.seeds];
  const seedLabel = seed.id && seed.id.length > 0 ? seed.id : seed.after_root;
  if (seedLabel && !newSeeds.includes(seedLabel)) {
    newSeeds.push(seedLabel);
  }

  const newSeedEntries = [...(kokoActual.historial.seedEntries ?? [])];
  const alreadyRecorded = newSeedEntries.some(
    (existing) =>
      normalizeBlake3Hash(existing.before_root) === beforeNorm &&
      normalizeBlake3Hash(existing.after_root) === afterNorm
  );
  if (!alreadyRecorded) {
    newSeedEntries.push(cloneSeed(seed));
  }

  return {
    rima: newRima,
    indice: newIndice,
    modulos: newModulos,
    historial: {
      seeds: newSeeds,
      ...(newSeedEntries.length > 0 ? { seedEntries: newSeedEntries } : {}),
    },
    rootHash: newRoot,
    originRoot: kokoActual.originRoot ?? actualRoot,
  };
}

export interface CreateSeedOptions {
  id?: string;
  target?: string;
  changelog?: string;
  resumen?: string;
  privateKey?: MLDSAPrivateKey | Uint8Array;
  publicKey?: Uint8Array;
}

export function createSeed(
  baseKoko: Koko,
  changesInput: ReadonlyArray<{ module: string; patch: string }>,
  options?: CreateSeedOptions
): Seed {
  const beforeRoot = normalizeBlake3Prefixed(computeIndiceRoot(baseKoko.indice));
  const simulatedIndice: IndexBlock = {
    modules: baseKoko.indice.modules.map((m) => ({
      ...m,
      deps: [...m.deps],
      capacidades: [...m.capacidades],
      puede_llamar: [...m.puede_llamar],
      no_puede_llamar: [...m.no_puede_llamar],
    })),
  };

  const encoder = new TextEncoder();
  const changes: SeedChange[] = [];

  for (const input of changesInput) {
    const idxEntry = simulatedIndice.modules.find((m) => m.name === input.module);
    const modItem = baseKoko.modulos.find((m) => m.nombre === input.module);
    if (!idxEntry && !modItem) {
      throw new SeedError(
        'ModuleNotFound',
        `módulo '${input.module}' no existe en el .koko base`
      );
    }

    const oldHashRaw = idxEntry
      ? idxEntry.hash
      : modItem!.hash ?? computeModuleHash(modItem!.recurso);
    const hashOld = normalizeBlake3Prefixed(oldHashRaw);
    const hashNew = normalizeBlake3Prefixed(computeModuleHash(input.patch));

    if (idxEntry) {
      idxEntry.hash = hashNew;
      idxEntry.size_bytes = encoder.encode(input.patch).length;
    }

    changes.push({
      module: input.module,
      hash_old: hashOld,
      hash_new: hashNew,
      patch: input.patch,
    });
  }

  const afterRoot = normalizeBlake3Prefixed(computeIndiceRoot(simulatedIndice));
  const target = normalizeBlake3Prefixed(
    options?.target ?? baseKoko.originRoot ?? beforeRoot
  );

  const seed: Seed = {
    ...(options?.id ? { id: options.id } : {}),
    target,
    before_root: beforeRoot,
    after_root: afterRoot,
    changes,
    changelog: options?.changelog ?? 'delta update',
    ...(options?.resumen !== undefined ? { resumen: options.resumen } : {}),
  };

  if (options?.privateKey) {
    const payloadBytes = encoder.encode(canonicalSeedPayload(seed));
    const hash = `blake3:${Blake3.hex(payloadBytes)}`;
    const sig = MLDSA44Engine.sign(payloadBytes, options.privateKey);
    const pkBytes =
      options.publicKey ??
      (options.privateKey instanceof Uint8Array
        ? undefined
        : options.privateKey.publicKey.encoded);
    seed.firma = {
      algoritmo: 'ML-DSA-44',
      hash,
      sello: encodeBase64(sig.encoded),
      ...(pkBytes ? { publicKey: encodeBase64(pkBytes) } : {}),
    };
  }

  return seed;
}
