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

import type { NavNode } from './navAst';
import type { KokoUiSection } from './uiAst';
import { Blake3 } from '../koko/crypto';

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

export interface ResiduoData {
  mimeType: string;
  base64: string;
  bytes: Uint8Array;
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

const BASE64_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let i = 0; i < chars.length; i++) {
    table[chars.charCodeAt(i)] = i;
  }
  table['-'.charCodeAt(0)] = 62;
  table['_'.charCodeAt(0)] = 63;
  return table;
})();

export function decodeBase64(input: string): Uint8Array | null {
  const vals: number[] = [];
  let padCount = 0;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code === 32 || code === 10 || code === 13 || code === 9) continue;
    if (code === 61) {
      padCount++;
      continue;
    }
    if (padCount > 0 || code >= 128) return null;
    const v = BASE64_LOOKUP[code];
    if (v < 0) return null;
    vals.push(v);
  }
  if (vals.length % 4 === 1) return null;
  const out = new Uint8Array(Math.floor((vals.length * 3) / 4));
  let outPos = 0;
  let i = 0;
  while (i + 4 <= vals.length) {
    const n = (vals[i] << 18) | (vals[i + 1] << 12) | (vals[i + 2] << 6) | vals[i + 3];
    out[outPos++] = (n >> 16) & 0xff;
    out[outPos++] = (n >> 8) & 0xff;
    out[outPos++] = n & 0xff;
    i += 4;
  }
  const rem = vals.length - i;
  if (rem === 2) {
    const n = (vals[i] << 18) | (vals[i + 1] << 12);
    out[outPos++] = (n >> 16) & 0xff;
  } else if (rem === 3) {
    const n = (vals[i] << 18) | (vals[i + 1] << 12) | (vals[i + 2] << 6);
    out[outPos++] = (n >> 16) & 0xff;
    out[outPos++] = (n >> 8) & 0xff;
  }
  return out.subarray(0, outPos);
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function encodeBase64(input: Uint8Array): string {
  let out = '';
  let i = 0;
  while (i + 3 <= input.length) {
    const n = (input[i] << 16) | (input[i + 1] << 8) | input[i + 2];
    out +=
      BASE64_CHARS[(n >>> 18) & 0x3f] +
      BASE64_CHARS[(n >>> 12) & 0x3f] +
      BASE64_CHARS[(n >>> 6) & 0x3f] +
      BASE64_CHARS[n & 0x3f];
    i += 3;
  }
  const rem = input.length - i;
  if (rem === 1) {
    const n = input[i] << 16;
    out += BASE64_CHARS[(n >>> 18) & 0x3f] + BASE64_CHARS[(n >>> 12) & 0x3f] + '==';
  } else if (rem === 2) {
    const n = (input[i] << 16) | (input[i + 1] << 8);
    out +=
      BASE64_CHARS[(n >>> 18) & 0x3f] +
      BASE64_CHARS[(n >>> 12) & 0x3f] +
      BASE64_CHARS[(n >>> 6) & 0x3f] +
      '=';
  }
  return out;
}

/// Extrae el contenido canónico sin la línea/bloque `FIRMA:` para hash BLAKE3 y firma ML-DSA-44.
/// Garantiza paridad bit-a-bit con `korivm/src/kscript/ast.rs::strip_firma_from_koko_source`.
export function stripFirmaFromKokoSource(source: string): string {
  const normalized = source.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  const keptLines: string[] = [];
  let inDouble = false;
  let inSingle = false;

  for (const line of lines) {
    let isFirmaLine = false;
    if (!inDouble && !inSingle) {
      const trimmed = line.trimStart();
      if (trimmed.length >= 5 && trimmed.slice(0, 5).toUpperCase() === 'FIRMA') {
        const rest = trimmed.slice(5).trimStart();
        if (rest.startsWith(':')) {
          isFirmaLine = true;
        }
      }
    }

    let escaped = false;
    for (const ch of line) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && (inDouble || inSingle)) {
        escaped = true;
        continue;
      }
      if (ch === '"' && !inSingle) {
        inDouble = !inDouble;
      } else if (ch === "'" && !inDouble) {
        inSingle = !inSingle;
      }
    }

    if (!isFirmaLine) {
      keptLines.push(line);
    }
  }

  return keptLines.join('\n').trim();
}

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
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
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
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x00 &&
    bytes[1] === 0x00 &&
    bytes[2] === 0x00 &&
    bytes[3] === 0x1c &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70 &&
    bytes[8] === 0x61 &&
    bytes[9] === 0x76 &&
    bytes[10] === 0x69 &&
    bytes[11] === 0x66
  ) {
    return 'image/avif';
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'image/bmp';
  }
  const head = new TextDecoder().decode(bytes.subarray(0, 128)).trimStart();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) {
    return 'image/svg+xml';
  }
  return null;
}

/// Detecta MIME type de audio a partir de magic bytes (RIFF/WAV, OggS/Opus, OggS, ID3/FFFB MP3, ADTS AAC).
export function sniffAudioMime(bytes: Uint8Array): string | null {
  const isWebp =
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50;
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    !isWebp
  ) {
    return 'audio/wav';
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x4f &&
    bytes[1] === 0x67 &&
    bytes[2] === 0x67 &&
    bytes[3] === 0x53 &&
    bytes[4] === 0x00 &&
    bytes[5] === 0x02
  ) {
    return 'audio/opus';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x4f &&
    bytes[1] === 0x67 &&
    bytes[2] === 0x67 &&
    bytes[3] === 0x53
  ) {
    return 'audio/ogg';
  }
  if (
    (bytes.length >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
    (bytes.length >= 2 &&
      bytes[0] === 0xff &&
      (bytes[1] === 0xfb || bytes[1] === 0xf3 || bytes[1] === 0xf2 || bytes[1] === 0xfa))
  ) {
    return 'audio/mpeg';
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] === 0xf1 || bytes[1] === 0xf9)) {
    return 'audio/aac';
  }
  return null;
}

/// Detecta MIME type de modelos 3D a partir de magic bytes (GLB "glTF", glTF JSON, Wavefront OBJ "v "/"f " o firma legacy "Obj\0").
export function sniff3dMime(bytes: Uint8Array): string | null {
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x67 &&
    bytes[1] === 0x6c &&
    bytes[2] === 0x54 &&
    bytes[3] === 0x46
  ) {
    return 'model/gltf-binary';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x4f &&
    bytes[1] === 0x62 &&
    bytes[2] === 0x6a &&
    bytes[3] === 0x00
  ) {
    return 'model/obj';
  }
  try {
    const sample = bytes.subarray(0, Math.min(bytes.length, 4096));
    const text = new TextDecoder('utf-8', { fatal: true }).decode(sample);
    const trimmed = text.trimStart();
    if (
      trimmed.startsWith('{') &&
      trimmed.includes('"asset"') &&
      (trimmed.includes('"scenes"') ||
        trimmed.includes('"nodes"') ||
        trimmed.includes('"meshes"') ||
        trimmed.includes('"buffers"'))
    ) {
      return 'model/gltf+json';
    }
    const lines = text.split(/\r?\n/);
    const hasObjGeo = lines.some((rawLine) => {
      const line = rawLine.trimStart();
      if (line.startsWith('v ')) {
        const rest = line.slice(2).trimStart();
        return /^[-+\d]/.test(rest);
      }
      if (line.startsWith('f ')) {
        const rest = line.slice(2).trimStart();
        return /^\d/.test(rest);
      }
      return false;
    });
    if (hasObjGeo) {
      return 'model/obj';
    }
  } catch {
    // No es UTF-8 válido
  }
  return null;
}

/// Verifica que los primeros bytes (Magic Bytes) coincidan con el `Tipo` o `Formato` del Manifiesto.
/// Retorna `true` si coincide, `false` si hay mismatch, o `null` si el tipo no exige firma binaria.
export function matchesMagicBytes(tipo: string, bytes: Uint8Array): boolean | null {
  const t = tipo.trim().toLowerCase();
  const isAvif =
    bytes.length >= 12 &&
    bytes[0] === 0x00 &&
    bytes[1] === 0x00 &&
    bytes[2] === 0x00 &&
    bytes[3] === 0x1c &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70 &&
    bytes[8] === 0x61 &&
    bytes[9] === 0x76 &&
    bytes[10] === 0x69 &&
    bytes[11] === 0x66;
  const isWebp =
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50;
  if (t === 'avif' || t === 'image/avif') {
    return isAvif;
  }
  if (t === 'webp' || t === 'image/webp') {
    return isWebp;
  }
  if (t === 'opus' || t === 'audio/opus') {
    return (
      bytes.length >= 6 &&
      bytes[0] === 0x4f &&
      bytes[1] === 0x67 &&
      bytes[2] === 0x67 &&
      bytes[3] === 0x53 &&
      bytes[4] === 0x00 &&
      bytes[5] === 0x02
    );
  }
  if (t === 'aac' || t === 'audio/aac') {
    return bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] === 0xf1 || bytes[1] === 0xf9);
  }
  if (t === 'image' || t.startsWith('image/')) {
    const isPng =
      bytes.length >= 4 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47;
    const isJpg =
      bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isGif =
      bytes.length >= 6 &&
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38 &&
      (bytes[4] === 0x37 || bytes[4] === 0x39) &&
      bytes[5] === 0x61;
    const isBmp = bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d;
    return isPng || isJpg || isGif || isWebp || isAvif || isBmp;
  }
  if (t === 'audio' || t.startsWith('audio/')) {
    return sniffAudioMime(bytes) !== null;
  }
  if (t === '3d' || t.startsWith('model/')) {
    return sniff3dMime(bytes) !== null;
  }
  return null;
}

export function parseResiduoData(raw: string, hintMime?: string): ResiduoData | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let parsedMime: string | null = null;
  let rawB64 = trimmed;
  if (trimmed.startsWith('data:')) {
    const markerIdx = trimmed.indexOf(';base64,');
    if (markerIdx === -1) return null;
    parsedMime = trimmed.slice(5, markerIdx).trim();
    rawB64 = trimmed.slice(markerIdx + 8);
  }

  const cleanB64 = rawB64.replace(/\s+/g, '');
  if (!cleanB64) return null;

  const bytes = decodeBase64(cleanB64);
  if (!bytes || bytes.length === 0) return null;

  const sniffedImage = sniffImageMime(bytes);
  const sniffedAudio = sniffAudioMime(bytes);
  const sniffed3d = sniff3dMime(bytes);
  const resolvedMime =
    parsedMime && parsedMime.length > 0
      ? parsedMime
      : hintMime && hintMime.includes('/')
        ? hintMime
        : sniffedImage
          ? sniffedImage
          : sniffedAudio
            ? sniffedAudio
            : sniffed3d
              ? sniffed3d
              : hintMime?.toLowerCase() === 'audio'
                ? 'audio/wav'
                : hintMime?.toLowerCase() === '3d'
                  ? 'model/gltf-binary'
                  : hintMime?.toLowerCase() === 'image'
                    ? 'image/png'
                    : 'application/octet-stream';

  return {
    mimeType: resolvedMime,
    base64: cleanB64,
    bytes,
  };
}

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

/// Manifiesto semántico de identidad, accesibilidad y seguridad en Capa 0 (`MANIFIESTO`).
export interface Manifiesto {
  tipo?: string;
  descripcion?: string;
  icono?: string;
  formato?: string;
  codificacion?: string;
}

/// Presupuesto declarado de recursos en Capa 0 (`RECURSOS:`).
export interface RecursosBlock {
  memoriaMax?: string;
  gpuMax?: string;
  cpuMax?: string;
}

const MEMORY_SUFFIXES: ReadonlyArray<readonly [string, number]> = [
  ['TIB', 1024 ** 4],
  ['TB', 1024 ** 4],
  ['GIB', 1024 ** 3],
  ['GB', 1024 ** 3],
  ['MIB', 1024 ** 2],
  ['MB', 1024 ** 2],
  ['KIB', 1024],
  ['KB', 1024],
  ['B', 1],
];

/// Parsea un presupuesto de memoria (`B`, `KB`, `MB`, `GB`, `TB`) a bytes (base 1024).
export function parseMemoryBudgetBytes(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();
  for (const [suffix, mult] of MEMORY_SUFFIXES) {
    if (upper.endsWith(suffix)) {
      const numStr = upper.slice(0, upper.length - suffix.length).trim();
      if (!numStr || !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(numStr)) {
        return null;
      }
      const val = Number(numStr);
      if (!Number.isFinite(val) || val < 0) return null;
      return Math.round(val * mult);
    }
  }
  return null;
}

/// Parsea un límite porcentual de CPU (ej. `"50%"`) en el rango `[0, 100]`.
export function parseCpuPercent(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const numStr = trimmed.endsWith('%') ? trimmed.slice(0, -1).trim() : trimmed;
  if (!numStr || !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(numStr)) {
    return null;
  }
  const val = Number(numStr);
  if (!Number.isFinite(val) || val < 0 || val > 100) return null;
  return val;
}

/// Formatea un tamaño en bytes a etiqueta compacta (`"512KB"`, `"128MB"`, `"2GB"`).
export function formatBytesHuman(bytes: number): string {
  const TB = 1024 ** 4;
  const GB = 1024 ** 3;
  const MB = 1024 ** 2;
  const KB = 1024;
  if (!Number.isFinite(bytes) || bytes <= 0) return '0B';
  const units: ReadonlyArray<readonly [number, string]> = [
    [TB, 'TB'],
    [GB, 'GB'],
    [MB, 'MB'],
    [KB, 'KB'],
  ];
  for (const [unit, label] of units) {
    if (bytes >= unit) {
      if (bytes % unit === 0) {
        return `${bytes / unit}${label}`;
      }
      const formatted = (bytes / unit).toFixed(1).replace(/\.0$/, '');
      return `${formatted}${label}`;
    }
  }
  return `${Math.round(bytes)}B`;
}

/// Sello criptográfico post-cuántico en Capa 0 (`FIRMA`).
export interface FirmaBlock {
  algoritmo: string;
  hash?: string;
  sello?: string;
  publicKey?: string;
}

export interface CapaItem {
  nombre: string;
  z: number;
  modo: string;
  opacidad: number;
  recurso: string;
}

export interface ModuleEntry {
  name: string;
  hash: string;
  size_bytes: number;
  deps: string[];
  capacidades: string[];
  puede_llamar: string[];
  no_puede_llamar: string[];
  descripcion?: string;
}

export interface IndexBlock {
  modules: ModuleEntry[];
}

export interface SeedChange {
  module: string;
  hash_old: string;
  hash_new: string;
  patch: string;
}

export interface Seed {
  id?: string;
  target: string;
  before_root: string;
  after_root: string;
  changes: SeedChange[];
  firma?: FirmaBlock;
  changelog: string;
  /** Resumen semántico opcional (v3.1 AI-friendly metadata). Fuera del payload firmado `SEED_V1`. */
  resumen?: string;
}

export interface ResiduoItem {
  tipo?: string;
  mime?: string;
  dataUrl?: string;
  caption?: string;
}

export interface HistorialBlock {
  seeds: string[];
  seedEntries?: Seed[];
}

export interface ModuleCallExpr {
  module: string;
  action: string;
  requiredCapability?: string;
}

export interface TelemetriaDestino {
  url: string;
  protocolo: string;
  firma?: string;
}

export interface DatoPermitido {
  nombre: string;
  tipo: string;
  rango?: string;
}

export interface TelemetriaWhitelistEntry {
  dato: string;
  destino: string;
  protocolo: string;
}

export interface TelemetriaBlock {
  proposito: string;
  destinos: TelemetriaDestino[];
  datos_permitidos: DatoPermitido[];
  datos_prohibidos: string[];
  frecuencia: string;
  retencion: string;
  consentimiento: string;
  whitelist: TelemetriaWhitelistEntry[];
}

export interface TelemetriaLogEntry {
  id: string;
  timestamp: number;
  modulo: string;
  dato: string;
  destino: string;
  protocolo: string;
  permitido: boolean;
  motivo: string;
}

export function buildTelemetriaWhitelist(
  destinos: readonly TelemetriaDestino[],
  datosPermitidos: readonly DatoPermitido[],
  datosProhibidos: readonly string[]
): TelemetriaWhitelistEntry[] {
  const whitelist: TelemetriaWhitelistEntry[] = [];
  const prohibitedLower = new Set(datosProhibidos.map((p) => p.trim().toLowerCase()));
  for (const dato of datosPermitidos) {
    const datoName = dato.nombre.trim();
    if (!datoName || prohibitedLower.has(datoName.toLowerCase())) {
      continue;
    }
    for (const dest of destinos) {
      const url = dest.url.trim();
      if (!url) continue;
      whitelist.push({
        dato: datoName,
        destino: url,
        protocolo: dest.protocolo.trim(),
      });
    }
  }
  return whitelist;
}

export function computeModuleHash(recurso: string): string {
  const bytes = new TextEncoder().encode(recurso);
  return `blake3:${Blake3.hex(bytes)}`;
}

export function normalizeBlake3Hash(raw: string): string {
  const lower = raw.trim().toLowerCase();
  return lower.startsWith('blake3:') ? lower.slice(7) : lower;
}

export function normalizeBlake3Prefixed(raw: string): string {
  const hex = normalizeBlake3Hash(raw);
  return hex.length === 0 ? '' : `blake3:${hex}`;
}

export function computeIndiceRoot(indice: IndexBlock): string {
  const entries = [...indice.modules].sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0
  );
  const canonical = entries
    .map(
      (entry) =>
        `${entry.name}=${normalizeBlake3Hash(entry.hash)}|deps:[${entry.deps.join(',')}]`
    )
    .join('\n');
  const bytes = new TextEncoder().encode(canonical);
  return `blake3:${Blake3.hex(bytes)}`;
}

// Nota v3.1: `resumen` queda fuera de `SEED_V1` para preservar firmas ML-DSA-44 existentes.
export function canonicalSeedPayload(seed: Seed): string {
  const lines: string[] = [
    'SEED_V1',
    `id:${seed.id ?? ''}`,
    `target:${normalizeBlake3Prefixed(seed.target)}`,
    `before_root:${normalizeBlake3Prefixed(seed.before_root)}`,
    `after_root:${normalizeBlake3Prefixed(seed.after_root)}`,
    `changelog:${seed.changelog}`,
    `changes:${seed.changes.length}`,
  ];
  for (const c of seed.changes) {
    lines.push(
      `change:${c.module}|${normalizeBlake3Prefixed(c.hash_old)}|${normalizeBlake3Prefixed(c.hash_new)}|${c.patch}`
    );
  }
  return lines.join('\n');
}

export interface ModuloItem {
  nombre: string;
  tipo: string;
  lazy: boolean;
  sandbox: boolean;
  z: number;
  recurso: string;
  modo?: string;
  activo?: boolean;
  estado?: 'activo' | 'dormido_lazy' | 'failed';
  error?: string;
  executionTarget?: 'main' | 'worker';
  workerId?: string;
  durationMs?: number;
  hash?: string;
  capacidades: string[];
  puede_llamar: string[];
  no_puede_llamar: string[];
  restringido: boolean;
  descripcion?: string;
}

/// Item topológico de la Capa 1: `Nombre[Hello World]`
export interface TopologyItem {
  key: string;
  value: Parametro;
}

/// Bloque de referencia a un Design System maestro en Capa 1 (`REFERENCIA:`).
export interface ReferenciaBlock {
  archivo: string;
  importar: string[];
  snapshot?: string;
}

/// Resultado de aplicación de una referencia de Design System.
export interface ReferenciaResult {
  archivo: string;
  importar: string[];
  importedKeys: string[];
}

/// Bloque de snapshot explícito de estado 8D y TOPOLOGICOS (`SNAPSHOT:`).
export interface SnapshotBlock {
  label?: string;
  state?: Vector8;
  topology?: TopologyItem[];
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
  | { kind: 'Firma'; firma: FirmaBlock }
  | { kind: 'Manifiesto'; manifiesto: Manifiesto }
  | { kind: 'Index'; index: IndexBlock }
  | { kind: 'Historial'; historial: HistorialBlock }
  | { kind: 'Seed'; seed: Seed }
  | { kind: 'Telemetria'; telemetria: TelemetriaBlock }
  | { kind: 'Recursos'; recursos: RecursosBlock }
  | { kind: 'Composicion'; capas: CapaItem[] }
  | { kind: 'Modulos'; modulos: ModuloItem[] }
  | { kind: 'ModuleCall'; call: ModuleCallExpr }
  | { kind: 'Invariant'; invariant: InvariantExpr }
  | { kind: 'Frequencies'; frequencies: number[] }

  // ---- Koko v2.0 — Capa 1 ----
  | { kind: 'Topology'; items: TopologyItem[] }
  | { kind: 'Referencia'; referencia: ReferenciaBlock }
  | { kind: 'Snapshot'; snapshot: SnapshotBlock }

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
  | { kind: 'Weights'; weights: WeightsBlock }

  // ---- Koko v2.0 — UI / K-CSS (Fase A) ----
  | { kind: 'UiSection'; section: KokoUiSection }

  // ---- Koko v3.2 — Navegación Fractal (Fase 3.2.a) ----
  | { kind: 'Nodo'; node: NavNode };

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
  signedPayload?: string;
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
