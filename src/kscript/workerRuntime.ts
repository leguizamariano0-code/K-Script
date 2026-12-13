// Runtime de Web Workers Reales para FASE E.3 (Aislamiento Físico de Módulos Sandbox[true]).
// - Sin SharedArrayBuffer: comunicación estricta vía postMessage con Transferable.
// - Cada Worker instancia su propia memoria WASM a partir del WebAssembly.Module compilado.
// - Soporta Web Workers nativos del navegador y worker_threads en Node.js (para test suites).

import type { ModuloItem, TelemetriaBlock, TelemetriaLogEntry, Vector8 } from './ast';

export type WorkerStatus = 'starting' | 'ready' | 'running' | 'failed' | 'terminated';

export interface WorkerInitialState {
  state?: Vector8;
  module?: ModuloItem;
  topologyEntries?: Array<[string, unknown]>;
  telemetria?: TelemetriaBlock;
}

export interface WorkerPartialEvaluation {
  moduleName: string;
  stateDelta?: Partial<Record<number, number>>;
  topologyEntries?: Array<[string, unknown]>;
  variables?: Array<[string, unknown]>;
  history: string[];
  telemetriaEvents?: TelemetriaLogEntry[];
  checksum?: number;
  iterations?: number;
  durationMs: number;
  wasmIsolated: boolean;
  wasmVersion?: string | null;
  transferResultBuffer?: ArrayBuffer;
}

export interface WorkerMessagePayload {
  type: 'EXEC_MODULE' | 'PING' | 'CUSTOM';
  requestId?: string;
  module?: ModuloItem;
  state?: Vector8;
  telemetria?: TelemetriaBlock;
  payloadBuffer?: ArrayBuffer;
  simulateCrash?: boolean;
  data?: unknown;
}

export interface WorkerMessageResponse {
  type: 'READY' | 'MODULE_RESULT' | 'PONG' | 'ERROR';
  requestId?: string;
  hasWasm?: boolean;
  wasmVersion?: string | null;
  partial?: WorkerPartialEvaluation;
  transferBuffer?: ArrayBuffer;
  error?: string;
}

export interface WorkerErrorReport {
  moduleId: string;
  message: string;
  isolated: true;
  timestamp: number;
}

export interface SpawnWorkerOptions {
  onError?: (report: WorkerErrorReport) => void;
}

export interface WorkerMetrics {
  moduleId: string;
  status: WorkerStatus;
  hasWasm: boolean;
  wasmVersion: string | null;
  isolatedHeap: true;
  usesSharedArrayBuffer: false;
  lastError?: string;
}

interface PendingRequest {
  resolve: (value: WorkerMessageResponse) => void;
  reject: (reason: Error) => void;
}

interface ManagedWorkerRecord {
  moduleId: string;
  runtime: 'browser' | 'node';
  status: WorkerStatus;
  hasWasm: boolean;
  wasmVersion: string | null;
  lastError?: string;
  blobUrl?: string;
  onError?: (report: WorkerErrorReport) => void;
  postRaw: (msg: unknown, transferList?: Transferable[]) => void;
  terminateRaw: () => Promise<void>;
  pending: Map<string, PendingRequest>;
  readyPromise: Promise<WorkerMessageResponse>;
}

export class IsolatedWorkerCrashError extends Error {
  public readonly moduleId: string;
  public readonly isolated = true;

  constructor(moduleId: string, message: string) {
    super(message);
    this.name = 'IsolatedWorkerCrashError';
    this.moduleId = moduleId;
  }
}

const activeWorkers = new Map<string, ManagedWorkerRecord>();
let requestCounter = 0;

function nextRequestId(prefix: string): string {
  requestCounter += 1;
  return `${prefix}_${Date.now()}_${requestCounter}`;
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function isSharedArrayBufferValue(val: unknown): boolean {
  return typeof SharedArrayBuffer !== 'undefined' && val instanceof SharedArrayBuffer;
}

function collectTransferables(
  message: unknown,
  explicit?: Transferable[]
): Transferable[] {
  const seen = new Set<Transferable>(explicit ?? []);

  const visit = (val: unknown, depth: number): void => {
    if (!val || typeof val !== 'object' || depth > 4) return;
    if (isSharedArrayBufferValue(val)) {
      throw new Error(
        'Aislamiento E.3: SharedArrayBuffer no está permitido; usa postMessage con Transferable.'
      );
    }
    if (val instanceof ArrayBuffer) {
      seen.add(val);
      return;
    }
    if (ArrayBuffer.isView(val)) {
      if (isSharedArrayBufferValue(val.buffer)) {
        throw new Error(
          'Aislamiento E.3: SharedArrayBuffer no está permitido; usa postMessage con Transferable.'
        );
      }
      if (val.buffer instanceof ArrayBuffer) {
        seen.add(val.buffer);
      }
      return;
    }
    if (typeof MessagePort !== 'undefined' && val instanceof MessagePort) {
      seen.add(val);
      return;
    }
    if (Array.isArray(val)) {
      for (const item of val) visit(item, depth + 1);
      return;
    }
    if (val instanceof WebAssembly.Module) {
      return;
    }
    for (const entry of Object.values(val as Record<string, unknown>)) {
      visit(entry, depth + 1);
    }
  };

  visit(message, 0);
  return Array.from(seen);
}

/**
 * Ejecuta trabajo CPU-bound determinístico (`heavy:<N>ms` o `heavy:<N>`) en el hilo actual.
 * Usado tanto en el hilo principal (`Sandbox[false]`) como dentro de cada Worker (`Sandbox[true]`).
 */
export function runHeavyCpuWorkload(spec: string): {
  durationMs: number;
  checksum: number;
  iterations: number;
} {
  const start = nowMs();
  const msMatch = spec.match(/heavy\s*:\s*(\d+)\s*ms/i);
  const iterMatch = spec.match(/(?:heavy|compute)\s*:\s*(\d+)/i);
  const targetMs = msMatch ? Math.min(2000, Math.max(1, Number(msMatch[1]))) : 0;
  const targetIterations = !msMatch && iterMatch ? Math.min(5_000_000, Number(iterMatch[1])) : 0;

  let acc = 0.123456789;
  let iterations = 0;

  if (targetMs > 0) {
    while (nowMs() - start < targetMs) {
      for (let i = 0; i < 4000; i++) {
        acc = (acc * 1.000001 + Math.sin(iterations + i) * 0.0001) % 1000;
      }
      iterations += 4000;
    }
  } else if (targetIterations > 0) {
    for (let i = 0; i < targetIterations; i++) {
      acc = (acc * 1.000001 + Math.sin(i) * 0.0001) % 1000;
    }
    iterations = targetIterations;
  }

  const durationMs = Number((nowMs() - start).toFixed(3));
  return { durationMs, checksum: Number(acc.toFixed(6)), iterations };
}

function buildWorkerScriptSource(mode: 'browser' | 'node'): string {
  const header =
    mode === 'node'
      ? `const { parentPort } = require('node:worker_threads');\n` +
        `const postReply = (msg, transfer) => parentPort.postMessage(msg, transfer);\n` +
        `const registerHandler = (fn) => parentPort.on('message', fn);\n`
      : `const postReply = (msg, transfer) => self.postMessage(msg, transfer);\n` +
        `const registerHandler = (fn) => { self.onmessage = (ev) => fn(ev.data); };\n`;

  return `${header}
let wasm = null;
let wasmIsolated = false;
let wasmVersionStr = null;
let workerState = [0, 0, 0, 0, 0.85, 0, 0.5, 0];
let workerTelemetriaPolicy = null;
const workerTelemetriaLog = [];

function normalizeUrlBaseWorker(raw) {
  return String(raw || '').trim().replace(/\\/+$/, '').split(/[?#]/)[0].toLowerCase();
}

function destinationMatchesWorker(declaredUrl, requestedUrl) {
  const dec = normalizeUrlBaseWorker(declaredUrl);
  const req = normalizeUrlBaseWorker(requestedUrl);
  if (!dec || !req) return false;
  if (dec === '*' || dec === req) return true;
  return req.startsWith(dec + '/');
}

function authorizeWorkerNetwork(modulo, dato, destino, protocolo) {
  const mod = modulo || 'worker';
  const d = String(dato || '').trim();
  const dest = String(destino || '').trim();
  const proto = String(protocolo || 'HTTPS').trim();
  const makeEntry = (permitido, motivo) => ({
    id: 'wtel_' + Date.now() + '_' + (workerTelemetriaLog.length + 1),
    timestamp: Date.now(),
    modulo: mod,
    dato: d || '*',
    destino: dest,
    protocolo: proto,
    permitido,
    motivo,
  });

  if (!workerTelemetriaPolicy) {
    const motivo = "el archivo .koko no declara bloque TELEMETRIA para '" + (dest || d || 'red') + "'";
    workerTelemetriaLog.push(makeEntry(false, motivo));
    throw new Error('TelemetryRequired: ' + motivo);
  }
  const prohibidos = workerTelemetriaPolicy.datos_prohibidos || [];
  if (d && prohibidos.some((p) => String(p).trim().toLowerCase() === d.toLowerCase())) {
    const motivo = 'Dato prohibido explícitamente en DATOS_PROHIBIDOS';
    workerTelemetriaLog.push(makeEntry(false, motivo));
    throw new Error('TelemetryViolation: ' + motivo);
  }
  const whitelist = workerTelemetriaPolicy.whitelist || [];
  const matching = whitelist.filter((w) => destinationMatchesWorker(w.destino, dest));
  if (matching.length === 0) {
    const motivo = 'Destino no autorizado en TELEMETRIA.DESTINOS';
    workerTelemetriaLog.push(makeEntry(false, motivo));
    throw new Error('TelemetryViolation: ' + motivo);
  }
  if (d && !matching.some((w) => String(w.dato).trim().toLowerCase() === d.toLowerCase())) {
    const motivo = 'Dato no autorizado en TELEMETRIA.DATOS_PERMITIDOS';
    workerTelemetriaLog.push(makeEntry(false, motivo));
    throw new Error('TelemetryViolation: ' + motivo);
  }
  const entry = makeEntry(true, 'Whitelist TELEMETRIA verificada en Worker');
  workerTelemetriaLog.push(entry);
  return entry;
}

(function installWorkerNetworkGuard() {
  if (typeof globalThis.fetch === 'function') {
    const OrigFetch = globalThis.fetch;
    globalThis.fetch = async function (input, init) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      let dato = '';
      if (init && typeof init.body === 'string') {
        try {
          const parsed = JSON.parse(init.body);
          const keys = Object.keys(parsed || {});
          if (keys.length > 0) dato = keys[0];
        } catch {}
      }
      authorizeWorkerNetwork('worker', dato, url, 'HTTPS');
      return OrigFetch.call(globalThis, input, init);
    };
  }
  if (typeof globalThis.XMLHttpRequest === 'function') {
    const OrigXHR = globalThis.XMLHttpRequest;
    const xhrUrls = new WeakMap();
    const origOpen = OrigXHR.prototype.open;
    const origSend = OrigXHR.prototype.send;
    OrigXHR.prototype.open = function (method, url, ...rest) {
      const urlStr = String(url || '');
      xhrUrls.set(this, urlStr);
      authorizeWorkerNetwork('worker', '', urlStr, 'XHR');
      return origOpen.call(this, method, url, ...rest);
    };
    OrigXHR.prototype.send = function (body) {
      const urlStr = xhrUrls.get(this) || '';
      let dato = '';
      if (typeof body === 'string') {
        try {
          const parsed = JSON.parse(body);
          const keys = Object.keys(parsed || {});
          if (keys.length > 0) dato = keys[0];
        } catch {}
      }
      if (urlStr) {
        authorizeWorkerNetwork('worker', dato, urlStr, 'XHR');
      }
      return origSend.call(this, body);
    };
  }
  if (typeof globalThis.WebSocket === 'function') {
    const OrigWS = globalThis.WebSocket;
    globalThis.WebSocket = class extends OrigWS {
      constructor(url, protocols) {
        const urlStr = String(url || '');
        authorizeWorkerNetwork('worker', '', urlStr, urlStr.toLowerCase().startsWith('ws://') ? 'WS' : 'WSS');
        super(url, protocols);
        this._kokoUrl = urlStr;
      }
      send(data) {
        let dato = '';
        if (typeof data === 'string') {
          try {
            const parsed = JSON.parse(data);
            const keys = Object.keys(parsed || {});
            if (keys.length > 0) dato = keys[0];
          } catch {}
        }
        authorizeWorkerNetwork('worker', dato, this._kokoUrl || '', 'WSS');
        return super.send(data);
      }
    };
  }
  for (const name of ['WebTransport', 'EventSource']) {
    if (typeof globalThis[name] === 'function') {
      const Orig = globalThis[name];
      globalThis[name] = class extends Orig {
        constructor(url, ...rest) {
          authorizeWorkerNetwork('worker', '', String(url), name.toUpperCase());
          super(url, ...rest);
        }
      };
    }
  }
  if (typeof globalThis.navigator === 'object' && globalThis.navigator && typeof globalThis.navigator.sendBeacon === 'function') {
    const origBeacon = globalThis.navigator.sendBeacon.bind(globalThis.navigator);
    try {
      Object.defineProperty(globalThis.navigator, 'sendBeacon', {
        configurable: true,
        writable: true,
        value: (url, data) => {
          authorizeWorkerNetwork('worker', '', String(url), 'BEACON');
          return origBeacon(url, data);
        },
      });
    } catch {}
  }
})();

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { ignoreBOM: true });

function readWasmString(ptr, len) {
  const view = new Uint8Array(wasm.memory.buffer, ptr >>> 0, len >>> 0);
  return textDecoder.decode(view);
}

function callKorivmVersion() {
  if (!wasm || typeof wasm.korivm_version !== 'function') return null;
  const ret = wasm.korivm_version();
  try {
    return readWasmString(ret[0], ret[1]);
  } finally {
    if (typeof wasm.__wbindgen_free === 'function') {
      wasm.__wbindgen_free(ret[0], ret[1], 1);
    }
  }
}

function callEvalKokoWasm(source) {
  if (!wasm || typeof wasm.eval_koko !== 'function' || typeof wasm.__wbindgen_malloc !== 'function') {
    return null;
  }
  const encoded = textEncoder.encode(source);
  const ptr = wasm.__wbindgen_malloc(encoded.length, 1) >>> 0;
  new Uint8Array(wasm.memory.buffer).subarray(ptr, ptr + encoded.length).set(encoded);
  const ret = wasm.eval_koko(ptr, encoded.length);
  try {
    return readWasmString(ret[0], ret[1]);
  } finally {
    if (typeof wasm.__wbindgen_free === 'function') {
      wasm.__wbindgen_free(ret[0], ret[1], 1);
    }
  }
}

function runHeavyWorkload(spec) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const nowFn = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const msMatch = spec.match(/heavy\\s*:\\s*(\\d+)\\s*ms/i);
  const iterMatch = spec.match(/(?:heavy|compute)\\s*:\\s*(\\d+)/i);
  const targetMs = msMatch ? Math.min(2000, Math.max(1, Number(msMatch[1]))) : 0;
  const targetIters = !msMatch && iterMatch ? Math.min(5000000, Number(iterMatch[1])) : 0;

  let acc = 0.123456789;
  let iterations = 0;

  if (targetMs > 0) {
    while (nowFn() - t0 < targetMs) {
      for (let i = 0; i < 4000; i++) {
        acc = (acc * 1.000001 + Math.sin(iterations + i) * 0.0001) % 1000;
      }
      iterations += 4000;
    }
  } else if (targetIters > 0) {
    for (let i = 0; i < targetIters; i++) {
      acc = (acc * 1.000001 + Math.sin(i) * 0.0001) % 1000;
    }
    iterations = targetIters;
  }

  return {
    durationMs: Number((nowFn() - t0).toFixed(3)),
    checksum: Number(acc.toFixed(6)),
    iterations,
  };
}

registerHandler((msg) => {
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'INIT') {
    (async () => {
      try {
        if (Array.isArray(msg.initialState?.state) && msg.initialState.state.length === 8) {
          workerState = msg.initialState.state.slice();
        }
        if (msg.initialState && msg.initialState.telemetria) {
          workerTelemetriaPolicy = msg.initialState.telemetria;
        }
        if (msg.wasmModule && typeof WebAssembly !== 'undefined') {
          const imports = {
            './korivm_bg.js': {
              __wbindgen_init_externref_table: function () {
                const table = wasm && wasm.__wbindgen_externrefs;
                if (table) {
                  table.set(0, undefined);
                  table.set(1024, undefined);
                  table.set(1025, null);
                  table.set(1026, true);
                  table.set(1027, false);
                }
              },
            },
          };
          const instance = await WebAssembly.instantiate(msg.wasmModule, imports);
          wasm = instance.exports;
          if (typeof wasm.__wbindgen_start === 'function') {
            wasm.__wbindgen_start();
          }
          wasmIsolated = true;
          wasmVersionStr = callKorivmVersion();
        }
        postReply({
          type: 'READY',
          requestId: msg.requestId,
          hasWasm: wasmIsolated,
          wasmVersion: wasmVersionStr,
        });
      } catch (err) {
        postReply({
          type: 'ERROR',
          requestId: msg.requestId,
          error: err && err.message ? err.message : String(err),
        });
      }
    })();
    return;
  }

  if (msg.type === 'PING') {
    if (msg.simulateCrash) {
      throw new Error('Simulated worker crash during PING');
    }
    if (msg.payloadBuffer instanceof ArrayBuffer) {
      const view = new Uint8Array(msg.payloadBuffer);
      const copy = new Uint8Array(view.length);
      copy.set(view);
      postReply(
        { type: 'PONG', requestId: msg.requestId, transferBuffer: copy.buffer },
        [copy.buffer]
      );
    } else {
      postReply({ type: 'PONG', requestId: msg.requestId });
    }
    return;
  }

  if (msg.type === 'EXEC_MODULE') {
    const mod = msg.module || { nombre: 'WorkerModulo', tipo: 'app', recurso: '' };
    if (msg.telemetria) {
      workerTelemetriaPolicy = msg.telemetria;
    }
    const startLogIdx = workerTelemetriaLog.length;
    const recurso = String(mod.recurso || '');

    // Simulación explícita de crash real del Worker (excepción no capturada -> worker.onerror)
    const crashMatch = recurso.match(/(?:worker:)?crash(?::(.+))?/i);
    if (msg.simulateCrash || crashMatch) {
      const reason = crashMatch && crashMatch[1]
        ? crashMatch[1].trim()
        : 'Crash simulado en módulo Sandbox ' + mod.nombre;
      throw new Error(reason);
    }

    const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const nowFn = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    let checksum = 0;
    let iterations = 0;
    const history = [];

    const netProbeMatch = recurso.match(/^(?:net|telemetry)\s*:\s*(?:([a-zA-Z0-9_.-]+)@)?(https?:\\/\\/\\S+|wss?:\\/\\/\\S+)/i);
    if (netProbeMatch) {
      const probeDato = netProbeMatch[1] || '';
      const probeUrl = netProbeMatch[2];
      const probeProto = probeUrl.toLowerCase().startsWith('ws') ? 'WSS' : 'HTTPS';
      authorizeWorkerNetwork(mod.nombre, probeDato, probeUrl, probeProto);
      history.push('worker[' + mod.nombre + ']: telemetría autorizada -> ' + probeUrl);
    } else if (/heavy\\s*:|compute\\s*:/i.test(recurso)) {
      const work = runHeavyWorkload(recurso);
      checksum = work.checksum;
      iterations = work.iterations;
      history.push(
        'worker[' + mod.nombre + ']: heavy work completado (' + work.iterations + ' iters, ' + work.durationMs + 'ms)'
      );
    } else if (/^koko:/i.test(recurso) && wasmIsolated) {
      const snippet = recurso.slice(5);
      const rawJson = callEvalKokoWasm(snippet);
      history.push('worker[' + mod.nombre + ']: eval_koko WASM aislado ejecutado');
      if (rawJson) {
        try {
          const parsed = JSON.parse(rawJson);
          if (!parsed.ok) {
            throw new Error(parsed.error || 'Error WASM en módulo');
          }
        } catch (e) {
          if (e instanceof Error) throw e;
        }
      }
    } else {
      history.push('worker[' + mod.nombre + ']: módulo sandbox aislado ejecutado');
    }

    if (msg.payloadBuffer instanceof ArrayBuffer) {
      const bytes = new Uint8Array(msg.payloadBuffer);
      for (let i = 0; i < bytes.length; i++) {
        checksum = (checksum + bytes[i]) % 1000000;
      }
    }

    const durationMs = Number(Math.max(0.01, nowFn() - tStart).toFixed(3));
    const resultVec = new Float64Array([checksum, durationMs, iterations]);
    const outBuffer = resultVec.buffer;
    const emittedTelemetry = workerTelemetriaLog.slice(startLogIdx);

    postReply(
      {
        type: 'MODULE_RESULT',
        requestId: msg.requestId,
        partial: {
          moduleName: mod.nombre,
          topologyEntries: [
            ['worker_' + mod.nombre + '_status', 'completed'],
            ['worker_' + mod.nombre + '_duration_ms', durationMs],
          ],
          variables: [
            ['module_' + mod.nombre + '_checksum', checksum],
          ],
          history,
          telemetriaEvents: emittedTelemetry,
          checksum,
          iterations,
          durationMs,
          wasmIsolated,
          wasmVersion: wasmVersionStr,
          transferResultBuffer: outBuffer,
        },
        transferBuffer: outBuffer,
      },
      [outBuffer]
    );
  }
});
`;
}

export async function compileWasmModule(bytes: BufferSource): Promise<WebAssembly.Module> {
  return WebAssembly.compile(bytes);
}

function handleIsolatedWorkerError(record: ManagedWorkerRecord, message: string): void {
  if (record.status === 'terminated') return;
  record.status = 'failed';
  record.lastError = message;

  const crashError = new IsolatedWorkerCrashError(record.moduleId, message);
  const pendingEntries = Array.from(record.pending.entries());
  record.pending.clear();
  for (const [, pending] of pendingEntries) {
    pending.reject(crashError);
  }

  record.onError?.({
    moduleId: record.moduleId,
    message,
    isolated: true,
    timestamp: Date.now(),
  });
}

function resolveIncomingMessage(record: ManagedWorkerRecord, msg: WorkerMessageResponse): void {
  if (!msg || typeof msg !== 'object') return;
  const reqId = msg.requestId;
  if (!reqId) return;
  const pending = record.pending.get(reqId);
  if (!pending) return;
  record.pending.delete(reqId);

  if (msg.type === 'ERROR') {
    const errMsg = msg.error || 'Error interno en Worker';
    record.status = 'failed';
    record.lastError = errMsg;
    pending.reject(new IsolatedWorkerCrashError(record.moduleId, errMsg));
    return;
  }

  pending.resolve(msg);
}

/**
 * Crea un Worker aislado para el módulo `moduleId`, le transfiere el `WebAssembly.Module`
 * compilado (compartible sin SharedArrayBuffer) y espera la inicialización.
 */
export async function spawnModuleWorker(
  moduleId: string,
  wasmModule?: WebAssembly.Module | null,
  initialState?: WorkerInitialState | Vector8,
  options?: SpawnWorkerOptions
): Promise<WorkerMetrics> {
  if (activeWorkers.has(moduleId)) {
    await killWorker(moduleId);
  }

  const normalizedInitial: WorkerInitialState = Array.isArray(initialState)
    ? { state: [...initialState] as Vector8 }
    : (initialState ?? {});

  const initRequestId = nextRequestId('init');

  if (typeof globalThis.Worker === 'function') {
    const source = buildWorkerScriptSource('browser');
    const blob = new Blob([source], { type: 'application/javascript' });
    const blobUrl = URL.createObjectURL(blob);
    const worker = new globalThis.Worker(blobUrl, { type: 'module', name: moduleId });

    let record!: ManagedWorkerRecord;
    const readyPromise = new Promise<WorkerMessageResponse>((resolve, reject) => {
      record = {
        moduleId,
        runtime: 'browser',
        status: 'starting',
        hasWasm: false,
        wasmVersion: null,
        blobUrl,
        onError: options?.onError,
        postRaw: (msg, transferList) => {
          worker.postMessage(msg, transferList ?? []);
        },
        terminateRaw: async () => {
          worker.terminate();
          URL.revokeObjectURL(blobUrl);
        },
        pending: new Map([[initRequestId, { resolve, reject }]]),
        readyPromise: Promise.resolve({ type: 'READY' }),
      };
    });
    record.readyPromise = readyPromise;
    activeWorkers.set(moduleId, record);

    worker.onmessage = (ev: MessageEvent<WorkerMessageResponse>) => {
      resolveIncomingMessage(record, ev.data);
    };
    worker.onerror = (ev: ErrorEvent) => {
      ev.preventDefault?.();
      const message =
        ev.message || (ev.error instanceof Error ? ev.error.message : 'Worker crashed');
      handleIsolatedWorkerError(record, message);
    };

    const initMsg = {
      type: 'INIT',
      requestId: initRequestId,
      wasmModule: wasmModule ?? null,
      initialState: normalizedInitial,
    };
    const transferables = collectTransferables(initMsg);
    record.postRaw(initMsg, transferables);

    const ready = await readyPromise;
    record.status = 'ready';
    record.hasWasm = Boolean(ready.hasWasm);
    record.wasmVersion = ready.wasmVersion ?? null;
    return getWorkerMetrics(moduleId)!;
  }

  // Entorno Node.js / tsx: usar worker_threads reales con memoria V8 separada
  const nodeWorkerSpecifier = ['node', 'worker_threads'].join(':');
  const workerThreadsMod = (await import(
    /* @vite-ignore */ nodeWorkerSpecifier
  )) as {
    Worker: new (
      filename: string,
      options?: { eval?: boolean }
    ) => {
      postMessage(value: unknown, transferList?: ReadonlyArray<ArrayBuffer>): void;
      terminate(): Promise<number>;
      on(event: 'message', listener: (data: WorkerMessageResponse) => void): void;
      on(event: 'error', listener: (err: Error) => void): void;
      on(event: 'exit', listener: (code: number) => void): void;
    };
  };
  const NodeWorker = workerThreadsMod.Worker;
  const source = buildWorkerScriptSource('node');
  const worker = new NodeWorker(source, { eval: true });

  let record!: ManagedWorkerRecord;
  const readyPromise = new Promise<WorkerMessageResponse>((resolve, reject) => {
    record = {
      moduleId,
      runtime: 'node',
      status: 'starting',
      hasWasm: false,
      wasmVersion: null,
      onError: options?.onError,
      postRaw: (msg, transferList) => {
        worker.postMessage(msg, transferList as ArrayBuffer[] | undefined);
      },
      terminateRaw: async () => {
        await worker.terminate();
      },
      pending: new Map([[initRequestId, { resolve, reject }]]),
      readyPromise: Promise.resolve({ type: 'READY' }),
    };
  });
  record.readyPromise = readyPromise;
  activeWorkers.set(moduleId, record);

  worker.on('message', (data: WorkerMessageResponse) => {
    resolveIncomingMessage(record, data);
  });
  worker.on('error', (err: Error) => {
    handleIsolatedWorkerError(record, err?.message || String(err));
  });
  worker.on('exit', (code: number) => {
    if (code !== 0 && record.status !== 'terminated' && record.status !== 'failed') {
      handleIsolatedWorkerError(record, `Worker exited unexpectedly with code ${code}`);
    }
  });

  const initMsg = {
    type: 'INIT',
    requestId: initRequestId,
    wasmModule: wasmModule ?? null,
    initialState: normalizedInitial,
  };
  const transferables = collectTransferables(initMsg);
  record.postRaw(initMsg, transferables);

  const ready = await readyPromise;
  record.status = 'ready';
  record.hasWasm = Boolean(ready.hasWasm);
  record.wasmVersion = ready.wasmVersion ?? null;
  return getWorkerMetrics(moduleId)!;
}

/**
 * Envía un mensaje a un Worker activo mediante `postMessage` con `Transferable`
 * (sin SharedArrayBuffer). Detecta automáticamente ArrayBuffers transferibles.
 */
export async function sendToWorker(
  moduleId: string,
  message: WorkerMessagePayload,
  explicitTransferables?: Transferable[]
): Promise<WorkerMessageResponse> {
  const record = activeWorkers.get(moduleId);
  if (!record) {
    throw new IsolatedWorkerCrashError(moduleId, `Worker '${moduleId}' no está activo`);
  }
  if (record.status === 'failed' || record.status === 'terminated') {
    throw new IsolatedWorkerCrashError(
      moduleId,
      record.lastError ?? `Worker '${moduleId}' ya terminó (${record.status})`
    );
  }

  await record.readyPromise;

  const requestId = message.requestId ?? nextRequestId('req');
  const envelope: WorkerMessagePayload = { ...message, requestId };
  const transferables = collectTransferables(envelope, explicitTransferables);

  return new Promise<WorkerMessageResponse>((resolve, reject) => {
    record.status = 'running';
    record.pending.set(requestId, {
      resolve: (res) => {
        if (record.status === 'running') {
          record.status = 'ready';
        }
        resolve(res);
      },
      reject,
    });
    try {
      record.postRaw(envelope, transferables);
    } catch (err) {
      record.pending.delete(requestId);
      const errMsg = err instanceof Error ? err.message : String(err);
      handleIsolatedWorkerError(record, errMsg);
    }
  });
}

/**
 * Termina y libera el Worker asociado a `moduleId`.
 */
export async function killWorker(moduleId: string): Promise<boolean> {
  const record = activeWorkers.get(moduleId);
  if (!record) return false;
  activeWorkers.delete(moduleId);
  record.status = 'terminated';

  const termErr = new IsolatedWorkerCrashError(
    moduleId,
    `Worker '${moduleId}' terminado explícitamente`
  );
  for (const [, pending] of record.pending) {
    pending.reject(termErr);
  }
  record.pending.clear();

  try {
    await record.terminateRaw();
  } catch {
    // Ignorar errores al cerrar Worker ya caído
  }
  return true;
}

export async function killAllWorkers(): Promise<void> {
  const ids = Array.from(activeWorkers.keys());
  await Promise.all(ids.map((id) => killWorker(id)));
}

export function getWorkerMetrics(moduleId: string): WorkerMetrics | undefined {
  const record = activeWorkers.get(moduleId);
  if (!record) return undefined;
  return {
    moduleId: record.moduleId,
    status: record.status,
    hasWasm: record.hasWasm,
    wasmVersion: record.wasmVersion,
    isolatedHeap: true,
    usesSharedArrayBuffer: false,
    ...(record.lastError !== undefined ? { lastError: record.lastError } : {}),
  };
}

export function getActiveWorkerIds(): string[] {
  return Array.from(activeWorkers.keys());
}
