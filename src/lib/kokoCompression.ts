import { gzip, ungzip } from 'pako';
import { encodeBase64 } from '../kscript/ast';

export type GzipEngine = 'CompressionStream' | 'DecompressionStream' | 'pako';

export interface CompressionSummary {
  originalBytes: number;
  compressedBytes: number;
  usedGzip: boolean;
  codificacion: 'gzip+base64' | 'base64';
  ratioPct: number;
  engine: GzipEngine;
  label: string;
}

export function isGzipMagicBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

export function isGzipCodificacion(codificacion?: string | null): boolean {
  if (!codificacion) return false;
  const c = codificacion.trim().toLowerCase();
  return c === 'gzip' || c === 'gzip+base64' || c === 'gzip-base64';
}

export function compressBytesGzipSync(bytes: Uint8Array): Uint8Array {
  return gzip(bytes);
}

export function decompressBytesGzipSync(bytes: Uint8Array): Uint8Array {
  return ungzip(bytes);
}

async function readStreamToUint8Array(
  stream: ReadableStream<Uint8Array>
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalLength = 0;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value && value.length > 0) {
      chunks.push(value);
      totalLength += value.length;
    }
  }

  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export async function compressBytesGzipAsync(
  bytes: Uint8Array
): Promise<{ compressed: Uint8Array; engine: GzipEngine }> {
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('gzip');
      const writer = cs.writable.getWriter();
      const writePromise = writer.write(new Uint8Array(bytes)).then(() => writer.close());
      const readPromise = readStreamToUint8Array(cs.readable);
      const [, compressed] = await Promise.all([writePromise, readPromise]);
      return { compressed, engine: 'CompressionStream' };
    } catch {
      // Fallback a pako si CompressionStream('gzip') no está soportado en el runtime actual
    }
  }
  return { compressed: compressBytesGzipSync(bytes), engine: 'pako' };
}

export async function decompressBytesGzipAsync(
  bytes: Uint8Array
): Promise<{ decompressed: Uint8Array; engine: GzipEngine }> {
  if (typeof DecompressionStream !== 'undefined') {
    try {
      const ds = new DecompressionStream('gzip');
      const writer = ds.writable.getWriter();
      const writePromise = writer.write(new Uint8Array(bytes)).then(() => writer.close());
      const readPromise = readStreamToUint8Array(ds.readable);
      const [, decompressed] = await Promise.all([writePromise, readPromise]);
      return { decompressed, engine: 'DecompressionStream' };
    } catch {
      // Fallback a pako si DecompressionStream('gzip') falla o no está disponible
    }
  }
  return { decompressed: decompressBytesGzipSync(bytes), engine: 'pako' };
}

export function formatBytesHuman(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function prepareCompressedMediaPayload(
  rawBytes: Uint8Array,
  rawDataUrl: string,
  label: string,
  mode: 'auto' | 'force' | 'off' = 'auto'
): Promise<{
  payloadDataUrl: string;
  summary: CompressionSummary;
}> {
  if (mode === 'off') {
    return {
      payloadDataUrl: rawDataUrl,
      summary: {
        originalBytes: rawBytes.length,
        compressedBytes: rawBytes.length,
        usedGzip: false,
        codificacion: 'base64',
        ratioPct: 0,
        engine: 'pako',
        label,
      },
    };
  }

  const { compressed, engine } = await compressBytesGzipAsync(rawBytes);
  const shouldUseGzip =
    mode === 'force' || compressed.length < rawBytes.length;

  if (!shouldUseGzip) {
    return {
      payloadDataUrl: rawDataUrl,
      summary: {
        originalBytes: rawBytes.length,
        compressedBytes: rawBytes.length,
        usedGzip: false,
        codificacion: 'base64',
        ratioPct: 0,
        engine,
        label,
      },
    };
  }

  const gzipBase64 = encodeBase64(compressed);
  const ratioPct =
    rawBytes.length > 0
      ? Number((((rawBytes.length - compressed.length) / rawBytes.length) * 100).toFixed(1))
      : 0;

  return {
    payloadDataUrl: `data:application/gzip;base64,${gzipBase64}`,
    summary: {
      originalBytes: rawBytes.length,
      compressedBytes: compressed.length,
      usedGzip: true,
      codificacion: 'gzip+base64',
      ratioPct,
      engine,
      label,
    },
  };
}
