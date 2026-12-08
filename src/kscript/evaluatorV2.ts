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
  Manifiesto,
  ReferenciaBlock,
  ReferenciaResult,
  SnapshotBlock,
  WeightsBlock,
  Vector8,
  LayoutSection,
} from './ast';
import {
  decodeBase64,
  encodeBase64,
  matchesMagicBytes,
  parseResiduoData,
  sniff3dMime,
  sniffAudioMime,
  sniffImageMime,
  validateWeightsSum,
} from './ast';
import { KSCRIPT_VERBS } from './dictionary';
import { MLDSA44Engine, Blake3 } from '../koko/crypto';
import { ParserV2 } from './parserV2';
import { decompressBytesGzipSync, isGzipCodificacion } from '../lib/kokoCompression';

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

export interface EvaluateOptions {
  expectedPublicKey?: Uint8Array;
  references?: Record<string, string>;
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
  manifiesto?: Manifiesto;
  composicion: CapaItem[];
  modulos: ModuloItem[];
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
  hasResidue: boolean;
  residueTipo?: string;
  residueBytes?: Uint8Array;
  residueDecodeFailed: boolean;
  compressionStats?: CompressionStats;
  lastResult: Value;
  history: string[];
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
    manifiesto: undefined,
    composicion: [],
    modulos: [],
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
    hasResidue: false,
    residueTipo: undefined,
    residueBytes: undefined,
    residueDecodeFailed: false,
    compressionStats: undefined,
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
  manifiesto?: Manifiesto;
  composicion?: CapaItem[];
  capas?: CapaItem[];
  modulos?: ModuloItem[];
  referencia?: ReferenciaResult;
  referencias?: ReferenciaResult[];
  snapshotCount?: number;
  canRollback?: boolean;
  firma?: FirmaBlock;
  firmaVerificada?: boolean;
  residuo_renderizable?: string;
  residuo_audio?: string;
  residuo_3d?: string;
  compressionStats?: CompressionStats;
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

  public static evaluateToContext(
    rima: Rima,
    pkOrOptions?: Uint8Array | EvaluateOptions
  ): ExecutionContext {
    const expectedPublicKey =
      pkOrOptions instanceof Uint8Array ? pkOrOptions : pkOrOptions?.expectedPublicKey;
    const extraRefs =
      pkOrOptions && !(pkOrOptions instanceof Uint8Array) ? pkOrOptions.references : undefined;

    const ctx = createContext();
    if (extraRefs) {
      for (const [k, v] of Object.entries(extraRefs)) {
        ctx.referencesRegistry.set(k, v);
        const base = k.split(/[\\/]/).pop();
        if (base) {
          ctx.referencesRegistry.set(base, v);
        }
      }
    }

    // Fase 1: procesar statements declarativos y commands
    for (const stmt of rima.statements) {
      Evaluator.executeStatement(ctx, stmt);
    }

    // Fase 2: validar invariantes constitucionales, Manifiesto <-> Residuo y FIRMA post-cuántica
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

    return ctx;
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
      ...(ctx.manifiesto ? { manifiesto: ctx.manifiesto } : {}),
      ...(ctx.composicion.length > 0
        ? { composicion: ctx.composicion, capas: ctx.composicion }
        : {}),
      ...(ctx.modulos.length > 0 ? { modulos: ctx.modulos } : {}),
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
      ...(ctx.compressionStats ? { compressionStats: ctx.compressionStats } : {}),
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

      case 'Composicion':
        ctx.composicion.push(...node.capas);
        ctx.composicion.sort((a, b) => a.z - b.z);
        ctx.history.push(`composicion: ${ctx.composicion.length} capas`);
        return;

      case 'Modulos': {
        const initialized: ModuloItem[] = node.modulos.map((m) => ({
          ...m,
          activo: !m.lazy,
          estado: m.lazy ? 'dormido_lazy' : 'activo',
        }));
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
          }
        }

        const activeCodificacion = residueCodificacion ?? ctx.manifiesto?.codificacion;
        const useGzip = isGzipCodificacion(activeCodificacion);

        const META_KEYS = new Set([
          'tipo',
          'type',
          'mime',
          'mimetype',
          'formato',
          'codificacion',
          'codificación',
          'encoding',
          'descripcion',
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
                } else if (rd.mimeType.startsWith('audio/')) {
                  finalMime = rd.mimeType;
                } else {
                  const m = declaredMime.toLowerCase();
                  if (m === 'mp3') finalMime = 'audio/mp3';
                  else if (m === 'mpeg') finalMime = 'audio/mpeg';
                  else if (m === 'ogg') finalMime = 'audio/ogg';
                  else if (m === 'wav') finalMime = 'audio/wav';
                  else finalMime = sniffAudioMime(rd.bytes) ?? 'audio/wav';
                }
              } else if (rd.mimeType.startsWith('audio/')) {
                finalMime = rd.mimeType;
              } else {
                finalMime = sniffAudioMime(rd.bytes) ?? 'audio/wav';
              }
              ctx.residuoAudio = `data:${finalMime};base64,${rd.base64}`;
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
              ctx.residuo3d = `data:${finalMime};base64,${rd.base64}`;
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
              ctx.residuoRenderizable = `data:${finalMime};base64,${rd.base64}`;
              ctx.history.push(
                `residue decoded image: ${finalMime} (${rd.bytes.length} bytes)`
              );
            }
          }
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

export function rollback(ctx: ExecutionContext): boolean {
  return Evaluator.rollback(ctx);
}
