// Módulo `ast`: Árbol de Sintaxis Abstracta de K-Script y `.koko` v2.0.
//
// Contrato formal entre el parser v2.0 y el evaluador v2.0 en TypeScript.
// Espejo fiel de `korivm/src/kscript/ast.rs`.
//
// Diseño:
// - Independiente de `dictionary.ts` (no lo importa).
// - Los `canonicalId` se rellenan en el parser usando `dictionary.ts`.
// - Soporta gramática K-Script v1.1 (commands, pipelines, layouts) y
//   `.koko` v2.0 (5 capas ontológicas: cabecera, topológicos, causal,
//   resonancia, residuo).
// - Cada nodo puede llevar `Span` para mensajes de error precisos.

export type Vector8 = [number, number, number, number, number, number, number, number];

/// Posición en el archivo fuente para mensajes de error.
export interface Span {
  line: number;
  col: number;
  offset: number;
  len: number;
}

export function createSpan(line: number, col: number, offset: number, len: number): Span {
  return { line, col, offset, len };
}

export function spanZero(): Span {
  return { line: 0, col: 0, offset: 0, len: 0 };
}

/// Nodo con su posición en fuente.
export interface Spanned<T> {
  node: T;
  span: Span;
}

export function spanned<T>(node: T, span: Span): Spanned<T> {
  return { node, span };
}

export function synthetic<T>(node: T): Spanned<T> {
  return { node, span: spanZero() };
}

// ============================================================================
// REFERENCIAS A VERBO Y SUJETO (resueltas contra el diccionario)
// ============================================================================

/// Referencia a un verbo del diccionario.
export interface VerbRef {
  rawName: string;
  canonicalId: number | null;
}

export function createVerbRef(rawName: string, canonicalId: number | null): VerbRef {
  return { rawName, canonicalId };
}

export function isVerbKnown(verb: VerbRef): boolean {
  return verb.canonicalId !== null;
}

/// Referencia a un sujeto del diccionario.
export interface SubjectRef {
  rawName: string;
  canonicalId: number | null;
}

export function createSubjectRef(rawName: string, canonicalId: number | null): SubjectRef {
  return { rawName, canonicalId };
}

export function isSubjectKnown(subject: SubjectRef): boolean {
  return subject.canonicalId !== null;
}

// ============================================================================
// VALORES Y PARÁMETROS
// ============================================================================

export type BinaryOperator = 'Add' | 'Subtract' | 'Concat';

/// Parámetro con nombre: `key: value`.
export interface NamedParam {
  key: string;
  value: Parametro;
}

/// Datos multimedia/binarios decodificados desde Capa 4 (`RESIDUO`).
export interface ResiduoData {
  mimeType: string;
  base64: string;
  bytes: Uint8Array;
}

/// Decodifica una cadena Base64 estándar o URL-safe (ignorando espacios/saltos de línea).
export function decodeBase64(input: string): Uint8Array {
  const vals: number[] = [];
  let padCount = 0;

  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code === 32 || code === 10 || code === 13 || code === 9) {
      continue;
    }
    if (code === 61) {
      padCount += 1;
      continue;
    }
    if (padCount > 0) {
      throw new Error("carácter Base64 después de padding '='");
    }

    let v: number;
    if (code >= 65 && code <= 90) {
      v = code - 65;
    } else if (code >= 97 && code <= 122) {
      v = code - 97 + 26;
    } else if (code >= 48 && code <= 57) {
      v = code - 48 + 52;
    } else if (code === 43 || code === 45) {
      v = 62;
    } else if (code === 47 || code === 95) {
      v = 63;
    } else {
      throw new Error(`carácter Base64 inválido: 0x${code.toString(16)}`);
    }
    vals.push(v);
  }

  if (vals.length % 4 === 1) {
    throw new Error('longitud Base64 inválida');
  }

  const out: number[] = [];
  let i = 0;
  while (i + 4 <= vals.length) {
    const n =
      (vals[i] << 18) | (vals[i + 1] << 12) | (vals[i + 2] << 6) | vals[i + 3];
    out.push((n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff);
    i += 4;
  }

  const rem = vals.length - i;
  if (rem === 2) {
    const n = (vals[i] << 18) | (vals[i + 1] << 12);
    out.push((n >> 16) & 0xff);
  } else if (rem === 3) {
    const n = (vals[i] << 18) | (vals[i + 1] << 12) | (vals[i + 2] << 6);
    out.push((n >> 16) & 0xff, (n >> 8) & 0xff);
  }

  return new Uint8Array(out);
}

/// Detecta MIME type de imagen a partir de magic bytes.
export function sniffImageMime(bytes: Uint8Array): string | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return 'image/gif';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'image/bmp';
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: false })
      .decode(bytes.subarray(0, Math.min(bytes.length, 512)))
      .trimStart();
    if (
      text.startsWith('<svg') ||
      (text.startsWith('<?xml') && text.includes('<svg'))
    ) {
      return 'image/svg+xml';
    }
  } catch {
    // ignorar si no es texto UTF-8 válido
  }
  return null;
}

/// Intenta interpretar un string o Data URL (`data:<mime>;base64,...`) como `ResiduoData`.
export function parseResiduoData(
  raw: string,
  hintMime?: string
): ResiduoData | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let parsedMime: string | undefined;
  let rawB64: string;

  if (trimmed.startsWith('data:')) {
    const rest = trimmed.slice(5);
    const markerIdx = rest.indexOf(';base64,');
    if (markerIdx === -1) return null;
    parsedMime = rest.slice(0, markerIdx).trim();
    rawB64 = rest.slice(markerIdx + 8);
  } else {
    rawB64 = trimmed;
  }

  const cleanB64 = rawB64.replace(/[\s]+/g, '');
  if (!cleanB64) return null;

  let bytes: Uint8Array;
  try {
    bytes = decodeBase64(cleanB64);
  } catch {
    return null;
  }
  if (bytes.length === 0) return null;

  let resolvedMime: string;
  if (parsedMime && parsedMime.length > 0) {
    resolvedMime = parsedMime;
  } else if (
    hintMime &&
    hintMime.length > 0 &&
    hintMime.toLowerCase() !== 'image'
  ) {
    resolvedMime = hintMime;
  } else {
    const sniffed = sniffImageMime(bytes);
    if (sniffed) {
      resolvedMime = sniffed;
    } else if (hintMime && hintMime.toLowerCase() === 'image') {
      resolvedMime = 'image/png';
    } else {
      resolvedMime = 'application/octet-stream';
    }
  }

  return {
    mimeType: resolvedMime,
    base64: cleanB64,
    bytes,
  };
}

/// Un valor literal o calculado dentro de un parámetro.
export type Parametro =
  | { kind: 'Number'; value: number }
  | { kind: 'Integer'; value: number }
  | { kind: 'String'; value: string }
  | { kind: 'Identifier'; value: string }
  | { kind: 'Hertz'; value: number }
  | { kind: 'Reference'; value: string }
  | { kind: 'Array'; value: Parametro[] }
  | { kind: 'KeyValue'; value: NamedParam }
  | { kind: 'BinaryOp'; op: BinaryOperator; left: Parametro; right: Parametro }
  | { kind: 'ResiduoData'; value: ResiduoData };


// ============================================================================
// MODIFICADORES
// ============================================================================

/// Modificador que se aplica a un comando.
export type Modificador =
  | { kind: 'Pulse' }
  | { kind: 'Tooltip'; value: string }
  | { kind: 'Hover'; value: string }
  | { kind: 'Air'; value: number }
  | { kind: 'Curve'; value: string }
  | { kind: 'Esence'; value: string }
  | { kind: 'Custom'; key: string; value?: string };

// ============================================================================
// TIEMPO Y CONDICIÓN (@time, ?condition)
// ============================================================================

/// Calificador temporal.
export type Tiempo =
  | { kind: 'Now' }
  | { kind: 'Delayed'; seconds: number }
  | { kind: 'Scheduled'; when: string }
  | { kind: 'Custom'; value: string };

/// Condición de ejecución.
export type Condicion =
  | { kind: 'BatteryLow' }
  | { kind: 'SensorAbove'; sensor: string; threshold: number }
  | { kind: 'Custom'; value: string };

// ============================================================================
// COMANDOS Y LAYOUTS
// ============================================================================

/// Comando básico: `Verbo: Sujeto[params] modifiers @time ?cond`
export interface Command {
  verb: VerbRef;
  subject: SubjectRef;
  params: Parametro[];
  modifiers: Modificador[];
  time?: Tiempo;
  condition?: Condicion;
}

/// Celda dentro de un layout.
export interface LayoutCell {
  content: Statement;
  weight?: number;
}

/// Tipo de layout.
export type LayoutExpr =
  | { kind: 'Vertical'; cells: LayoutCell[] }
  | { kind: 'Horizontal'; cells: LayoutCell[] }
  | { kind: 'WithColumns'; n: number; cells: LayoutCell[] };

/// Sección dentro de un mapa de layout (`🗺️[...]`).
export interface LayoutSection {
  name: string;
  children: LayoutSection[];
  isLeaf: boolean;
}

/// Mapa de layout completo (`🗺️[Header / Body / Footer]`).
export interface LayoutMap {
  sections: LayoutSection[];
}

// ============================================================================
// KOKO v2.0 — CAPAS ONTOLÓGICAS
// ============================================================================

/// Operador relacional en invariantes.
export type RelationalOp = 'Gte' | 'Lte' | 'Gt' | 'Lt' | 'Eq' | 'Neq';

export function formatRelationalOp(op: RelationalOp): string {
  switch (op) {
    case 'Gte':
      return '>=';
    case 'Lte':
      return '<=';
    case 'Gt':
      return '>';
    case 'Lt':
      return '<';
    case 'Eq':
      return '==';
    case 'Neq':
      return '!=';
  }
}

/// Invariante constitucional: `INVARIANT: Etica >= 0.85`
export interface InvariantExpr {
  subject: string;
  op: RelationalOp;
  value: number;
}

/// Item topológico de la Capa 1: `Nombre[Hello World]`
export interface TopologyItem {
  key: string;
  value: Parametro;
}

/// Nodo del grafo causal (Capa 2).
export interface CausalNode {
  id: string;
  dependsOn: string[];
  operator?: string;
  params: NamedParam[];
}

/// Punto de trayectoria emocional (Capa 3): `t0.5[vec8]`
export interface TrajectoryPoint {
  t: number;
  vector: Vector8;
}

/// Entrada armónica (Capa 3): `528[Reparacion]`
export interface HarmonicEntry {
  freqHz: number;
  label: string;
}

/// Bloque de pesos de reconstrucción.
export interface WeightsBlock {
  topologicos: number;
  causales: number;
  resonancia: number;
  interferencia: number;
}

/// Valida que los 4 pesos sumen ~1.0 (± 1e-6).
export function validateWeightsSum(
  weights: WeightsBlock
): { ok: true } | { ok: false; error: string } {
  const sum =
    weights.topologicos +
    weights.causales +
    weights.resonancia +
    weights.interferencia;
  if (Math.abs(sum - 1.0) > 1e-6) {
    return {
      ok: false,
      error: `PESOS_RECONSTRUCCION deben sumar 1.0 (suma actual: ${sum.toFixed(6)})`,
    };
  }
  return { ok: true };
}

// ============================================================================
// STATEMENT (nodo unificado del AST)
// ============================================================================

/// Un statement de K-Script o de `.koko` v2.0.
export type StatementKind =
  // ---- K-Script v1.1 ----
  | { kind: 'Command'; command: Command }
  | { kind: 'Pipeline'; statements: Statement[] }
  | { kind: 'Layout'; layout: LayoutExpr }
  | { kind: 'LayoutMap'; map: LayoutMap }
  | { kind: 'Comment'; text: string }

  // ---- Koko v2.0 — Capa 0 ----
  | { kind: 'HeaderField'; key: string; value: Parametro }
  | { kind: 'Invariant'; invariant: InvariantExpr }
  | { kind: 'Frequencies'; frequencies: number[] }

  // ---- Koko v2.0 — Capa 1 ----
  | { kind: 'Topology'; items: TopologyItem[] }

  // ---- Koko v2.0 — Capa 2 ----
  | { kind: 'CausalNode'; node: CausalNode }
  | { kind: 'CausalOrder'; order: string[] }

  // ---- Koko v2.0 — Capa 3 ----
  | { kind: 'Resonance'; vector: Vector8 }
  | { kind: 'Trajectory'; points: TrajectoryPoint[] }
  | { kind: 'Harmonics'; entries: HarmonicEntry[] }

  // ---- Koko v2.0 — Capa 4 ----
  | { kind: 'Residue'; params: NamedParam[] }

  // ---- Koko v2.0 — Pesos ----
  | { kind: 'Weights'; weights: WeightsBlock };

/// Un statement con su span.
export type Statement = Spanned<StatementKind>;

// ============================================================================
// RIMA — RAÍZ DEL AST
// ============================================================================

/// Versión del archivo fuente.
export type FileVersion = 'KScriptV11' | 'KokoV20' | 'Mixed' | 'Unknown';

/// Archivo `.koko` o script K-Script completo.
export interface Rima {
  name: string;
  statements: Statement[];
  version: FileVersion;
}

/// Estadísticas de un archivo.
export interface RimaStats {
  knownVerbs: number;
  unknownVerbs: string[];
  unknownSubjects: string[];
}

export function createRima(name: string, version: FileVersion = 'Unknown'): Rima {
  return {
    name,
    statements: [],
    version,
  };
}

function collectCommandsIn(stmt: Statement, acc: Command[]): void {
  const node = stmt.node;
  switch (node.kind) {
    case 'Command':
      acc.push(node.command);
      break;
    case 'Pipeline':
      for (const inner of node.statements) {
        collectCommandsIn(inner, acc);
      }
      break;
    case 'Layout':
      for (const cell of node.layout.cells) {
        collectCommandsIn(cell.content, acc);
      }
      break;
    default:
      break;
  }
}

/// Devuelve todos los commands del archivo (incluyendo nested en pipelines y layouts).
export function iterCommands(rima: Rima): Command[] {
  const commands: Command[] = [];
  for (const stmt of rima.statements) {
    collectCommandsIn(stmt, commands);
  }
  return commands;
}

/// Cuenta cuántos verbos conocidos y desconocidos hay en una Rima.
export function rimaStats(rima: Rima): RimaStats {
  const stats: RimaStats = {
    knownVerbs: 0,
    unknownVerbs: [],
    unknownSubjects: [],
  };

  for (const cmd of iterCommands(rima)) {
    if (isVerbKnown(cmd.verb)) {
      stats.knownVerbs += 1;
    } else {
      stats.unknownVerbs.push(cmd.verb.rawName);
    }
    if (!isSubjectKnown(cmd.subject)) {
      stats.unknownSubjects.push(cmd.subject.rawName);
    }
  }

  return stats;
}
