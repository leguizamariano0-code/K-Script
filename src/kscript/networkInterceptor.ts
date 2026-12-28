// Interceptor de Red Declarativo para FASE E.5 (Telemetría Declarativa K-Script).
// Intercepta las 6 APIs de red del runtime JS/Browser:
//   1. fetch
//   2. XMLHttpRequest
//   3. WebSocket
//   4. navigator.sendBeacon
//   5. WebTransport
//   6. EventSource
//
// Cada solicitud pasa por `authorizeNetworkRequest(...)` contra el bloque `TELEMETRIA:` activo
// (whitelist `(dato, destino, protocolo)`, `DATOS_PROHIBIDOS`, rangos numéricos y consentimiento).
// Si el .koko no declara `TELEMETRIA:` o la solicitud viola las reglas, se bloquea y registra
// en `historial_telemetria`.

import type { TelemetriaBlock, TelemetriaLogEntry } from './ast';
import {
  authorizeNetworkRequest,
  EvalError,
  type TelemetryEnforcementOptions,
} from './evaluatorV2';

export type NetworkApiKind =
  | 'fetch'
  | 'XMLHttpRequest'
  | 'WebSocket'
  | 'navigator.sendBeacon'
  | 'WebTransport'
  | 'EventSource';

export interface TelemetryGuardOptions {
  modulo?: string;
  telemetria?: TelemetriaBlock;
  historialLog?: TelemetriaLogEntry[];
  consentMap?: Readonly<Record<string, boolean>>;
  revokedAll?: boolean;
  /** Cuando true, no hace bypass ni siquiera a rutas estáticas del dev-server local. */
  strictAllRequests?: boolean;
  /** Permite pasar un objeto global aislado (útil en tests sin tocar window global). */
  targetGlobal?: Record<string, unknown>;
  /** Opcional: callbacks para actualizar estado dinámico sin reinstalar el interceptor. */
  getPolicy?: () => TelemetriaBlock | undefined;
  getConsentMap?: () => Readonly<Record<string, boolean>> | undefined;
  isRevokedAll?: () => boolean;
  onLog?: (entry: TelemetriaLogEntry) => void;
}

export interface TelemetryGuardController {
  readonly interceptedApis: NetworkApiKind[];
  restore: () => void;
}

export interface StudioTelemetrySessionSnapshot {
  rimaName: string;
  hasTelemetria: boolean;
  telemetria?: TelemetriaBlock;
  consentMap: Record<string, boolean>;
  revokedAll: boolean;
  logs: TelemetriaLogEntry[];
  lastUpdated: number;
}

const VALID_TELEMETRY_HEADER_KEYS = {
  dato: 'x-koko-dato',
  modulo: 'x-koko-module',
};

function isSameOriginViteInternalAsset(url: string): boolean {
  if (typeof window === 'undefined' || !window.location?.origin) return false;
  try {
    const parsed = new URL(url, window.location.origin);
    if (parsed.origin !== window.location.origin) return false;
    return (
      parsed.pathname.startsWith('/examples/') ||
      parsed.pathname.startsWith('/assets/') ||
      parsed.pathname.startsWith('/@vite/') ||
      parsed.pathname.startsWith('/@fs/') ||
      parsed.pathname.startsWith('/src/') ||
      parsed.pathname.startsWith('/node_modules/') ||
      parsed.pathname === '/manifest.webmanifest' ||
      parsed.pathname === '/sw.js'
    );
  } catch {
    return false;
  }
}

function readHeaderValue(headers: unknown, targetName: string): string | undefined {
  if (!headers) return undefined;
  const targetLower = targetName.toLowerCase();
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    return headers.get(targetLower) ?? undefined;
  }
  if (Array.isArray(headers)) {
    for (const pair of headers) {
      if (Array.isArray(pair) && String(pair[0]).toLowerCase() === targetLower) {
        return String(pair[1]);
      }
    }
    return undefined;
  }
  if (typeof headers === 'object') {
    for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
      if (k.toLowerCase() === targetLower && v !== undefined && v !== null) {
        return String(v);
      }
    }
  }
  return undefined;
}

export interface ExtractedPayloadInfo {
  dato?: string;
  datos: string[];
  valoresNumericos: Record<string, number>;
  moduloHint?: string;
}

function extractFromObjectRecord(
  obj: Record<string, unknown>,
  datos: string[],
  valoresNumericos: Record<string, number>
): void {
  for (const [k, v] of Object.entries(obj)) {
    const cleanKey = k.trim();
    if (!cleanKey) continue;
    if (cleanKey === 'dato' && typeof v === 'string' && v.trim()) {
      datos.push(v.trim());
      continue;
    }
    if (cleanKey === 'modulo' || cleanKey === 'timestamp' || cleanKey === 'protocolo') {
      continue;
    }
    datos.push(cleanKey);
    if (typeof v === 'number' && Number.isFinite(v)) {
      valoresNumericos[cleanKey] = v;
    } else if (typeof v === 'string' && v.trim() !== '') {
      const asNum = Number(v.trim());
      if (Number.isFinite(asNum)) {
        valoresNumericos[cleanKey] = asNum;
      }
    }
  }
}

export function extractTelemetryPayloadInfo(
  url: string,
  body?: unknown,
  headers?: unknown
): ExtractedPayloadInfo {
  const datos: string[] = [];
  const valoresNumericos: Record<string, number> = {};
  let dato: string | undefined = readHeaderValue(headers, VALID_TELEMETRY_HEADER_KEYS.dato);
  const moduloHint = readHeaderValue(headers, VALID_TELEMETRY_HEADER_KEYS.modulo);

  try {
    const parsedUrl = new URL(url, 'https://koko.local');
    const queryDato = parsedUrl.searchParams.get('dato');
    if (queryDato && queryDato.trim()) {
      dato = dato ?? queryDato.trim();
      datos.push(queryDato.trim());
    }
    for (const [k, v] of parsedUrl.searchParams.entries()) {
      if (k === 'dato') continue;
      datos.push(k);
      const asNum = Number(v);
      if (v.trim() !== '' && Number.isFinite(asNum)) {
        valoresNumericos[k] = asNum;
      }
    }
  } catch {
    // URL relativa o custom scheme no parseable
  }

  let textBody: string | null = null;
  if (typeof body === 'string') {
    textBody = body;
  } else if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
    for (const [k, v] of body.entries()) {
      if (k === 'dato' && v.trim()) {
        dato = dato ?? v.trim();
        datos.push(v.trim());
      } else {
        datos.push(k);
        const asNum = Number(v);
        if (v.trim() !== '' && Number.isFinite(asNum)) {
          valoresNumericos[k] = asNum;
        }
      }
    }
  } else if (typeof FormData !== 'undefined' && body instanceof FormData) {
    body.forEach((val, key) => {
      if (key === 'dato' && typeof val === 'string' && val.trim()) {
        dato = dato ?? val.trim();
        datos.push(val.trim());
      } else {
        datos.push(key);
        if (typeof val === 'string' && val.trim() !== '') {
          const asNum = Number(val);
          if (Number.isFinite(asNum)) valoresNumericos[key] = asNum;
        }
      }
    });
  } else if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
    try {
      const view =
        body instanceof ArrayBuffer
          ? new Uint8Array(body)
          : new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
      textBody = new TextDecoder('utf-8', { fatal: false }).decode(view);
    } catch {
      textBody = null;
    }
  } else if (body && typeof body === 'object' && !Array.isArray(body)) {
    extractFromObjectRecord(body as Record<string, unknown>, datos, valoresNumericos);
  }

  if (textBody) {
    const trimmed = textBody.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          extractFromObjectRecord(parsed as Record<string, unknown>, datos, valoresNumericos);
        }
      } catch {
        // Texto no JSON: intentar key=value simple
      }
    } else if (trimmed.includes('=') && !trimmed.includes(' ')) {
      const params = new URLSearchParams(trimmed);
      for (const [k, v] of params.entries()) {
        datos.push(k);
        const asNum = Number(v);
        if (v.trim() !== '' && Number.isFinite(asNum)) {
          valoresNumericos[k] = asNum;
        }
      }
    }
  }

  const deduped = Array.from(new Set(datos.map((d) => d.trim()).filter(Boolean)));
  if (!dato && deduped.length > 0) {
    dato = deduped[0];
  }

  return {
    ...(dato ? { dato } : {}),
    datos: deduped,
    valoresNumericos,
    ...(moduloHint ? { moduloHint } : {}),
  };
}

function getProtocolForApi(api: NetworkApiKind, url: string): string {
  const lower = url.trim().toLowerCase();
  switch (api) {
    case 'WebSocket':
      return lower.startsWith('ws://') ? 'WS' : 'WSS';
    case 'WebTransport':
      return 'WEBTRANSPORT';
    case 'EventSource':
      return 'EVENTSOURCE';
    case 'navigator.sendBeacon':
      return lower.startsWith('http://') ? 'HTTP' : 'BEACON';
    case 'XMLHttpRequest':
      return lower.startsWith('http://') ? 'HTTP' : 'XHR';
    case 'fetch':
    default:
      return lower.startsWith('http://') ? 'HTTP' : 'HTTPS';
  }
}

function overrideGlobalProperty(
  target: Record<string, unknown>,
  key: string,
  value: unknown,
  restorers: Array<() => void>
): boolean {
  const hadOwn = Object.prototype.hasOwnProperty.call(target, key);
  const descriptor = hadOwn ? Object.getOwnPropertyDescriptor(target, key) : undefined;
  const origValue = target[key];

  try {
    if (descriptor && descriptor.writable && !descriptor.get && !descriptor.set) {
      target[key] = value;
    } else if (!descriptor || descriptor.configurable) {
      Object.defineProperty(target, key, {
        value,
        configurable: true,
        writable: true,
        enumerable: descriptor?.enumerable ?? true,
      });
    } else {
      return false;
    }
  } catch {
    return false;
  }

  restorers.push(() => {
    try {
      if (hadOwn && descriptor) {
        if (descriptor.writable && !descriptor.get && !descriptor.set) {
          target[key] = origValue;
        } else if (descriptor.configurable) {
          Object.defineProperty(target, key, descriptor);
        }
      } else {
        delete target[key];
      }
    } catch {
      // Ignorar errores si el host impide restaurar la propiedad
    }
  });
  return true;
}

export function installTelemetryNetworkGuard(
  options: TelemetryGuardOptions
): TelemetryGuardController {
  const target = (options.targetGlobal ?? (globalThis as unknown as Record<string, unknown>));
  const interceptedApis: NetworkApiKind[] = [];
  const restorers: Array<() => void> = [];

  const enforce = (
    api: NetworkApiKind,
    url: string,
    body?: unknown,
    headers?: unknown
  ): TelemetriaLogEntry | null => {
    if (!options.strictAllRequests && isSameOriginViteInternalAsset(url)) {
      return null;
    }
    const activePolicy = options.getPolicy ? options.getPolicy() : options.telemetria;
    const activeConsent = options.getConsentMap ? options.getConsentMap() : options.consentMap;
    const revokedAll = options.isRevokedAll ? options.isRevokedAll() : Boolean(options.revokedAll);
    const info = extractTelemetryPayloadInfo(url, body, headers);
    const protocolo = getProtocolForApi(api, url);
    const enforcementOpts: TelemetryEnforcementOptions = {
      ...(activeConsent ? { consentMap: activeConsent } : {}),
      revokedAll,
      ...(options.onLog ? { onLog: options.onLog } : {}),
    };

    return authorizeNetworkRequest(
      activePolicy,
      {
        modulo: info.moduloHint ?? options.modulo ?? api,
        ...(info.dato ? { dato: info.dato } : {}),
        ...(info.datos.length > 0 ? { datos: info.datos } : {}),
        ...(Object.keys(info.valoresNumericos).length > 0
          ? { valoresNumericos: info.valoresNumericos }
          : {}),
        destino: url,
        protocolo,
      },
      options.historialLog,
      enforcementOpts
    );
  };

  // 1. Interceptar fetch
  if (typeof target.fetch === 'function') {
    const origFetch = target.fetch as typeof fetch;
    const guardedFetch: typeof fetch = async (input, init) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : (input as Request).url;
      const headers = init?.headers ?? (typeof input === 'object' && input && 'headers' in input ? (input as Request).headers : undefined);
      const body = init?.body;
      enforce('fetch', url, body, headers);
      return origFetch.call(target, input as RequestInfo, init);
    };
    if (overrideGlobalProperty(target, 'fetch', guardedFetch, restorers)) {
      interceptedApis.push('fetch');
    }
  }

  // 2. Interceptar XMLHttpRequest
  if (typeof target.XMLHttpRequest === 'function') {
    const OrigXHR = target.XMLHttpRequest as typeof XMLHttpRequest;
    const XHRMeta = new WeakMap<XMLHttpRequest, { url: string; headers: Record<string, string> }>();
    const origOpen = OrigXHR.prototype.open;
    const origSend = OrigXHR.prototype.send;
    const origSetHeader = OrigXHR.prototype.setRequestHeader;

    OrigXHR.prototype.open = function (
      this: XMLHttpRequest,
      method: string,
      url: string | URL,
      async?: boolean,
      username?: string | null,
      password?: string | null
    ): void {
      const urlStr = typeof url === 'string' ? url : url.toString();
      XHRMeta.set(this, { url: urlStr, headers: {} });
      enforce('XMLHttpRequest', urlStr);
      origOpen.call(this, method, url as string, async ?? true, username, password);
    };

    OrigXHR.prototype.setRequestHeader = function (
      this: XMLHttpRequest,
      name: string,
      value: string
    ): void {
      const meta = XHRMeta.get(this);
      if (meta) {
        meta.headers[name.toLowerCase()] = value;
      }
      origSetHeader.call(this, name, value);
    };

    OrigXHR.prototype.send = function (
      this: XMLHttpRequest,
      body?: Document | XMLHttpRequestBodyInit | null
    ): void {
      const meta = XHRMeta.get(this);
      if (meta) {
        enforce('XMLHttpRequest', meta.url, body, meta.headers);
      }
      origSend.call(this, body);
    };

    interceptedApis.push('XMLHttpRequest');
    restorers.push(() => {
      OrigXHR.prototype.open = origOpen;
      OrigXHR.prototype.send = origSend;
      OrigXHR.prototype.setRequestHeader = origSetHeader;
    });
  }

  // 3. Interceptar WebSocket
  if (typeof target.WebSocket === 'function') {
    const OrigWS = target.WebSocket as typeof WebSocket;
    class GuardedWebSocket extends OrigWS {
      private readonly _kokoUrl: string;

      constructor(url: string | URL, protocols?: string | string[]) {
        const urlStr = typeof url === 'string' ? url : url.toString();
        enforce('WebSocket', urlStr);
        super(url as string, protocols);
        this._kokoUrl = urlStr;
      }

      override send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
        enforce('WebSocket', this._kokoUrl, data);
        super.send(data);
      }
    }
    if (overrideGlobalProperty(target, 'WebSocket', GuardedWebSocket, restorers)) {
      interceptedApis.push('WebSocket');
    }
  }

  // 4. Interceptar navigator.sendBeacon
  const nav = target.navigator as Record<string, unknown> | undefined;
  if (nav && typeof nav.sendBeacon === 'function') {
    const origSendBeacon = nav.sendBeacon as (url: string | URL, data?: BodyInit | null) => boolean;
    const descriptor = Object.getOwnPropertyDescriptor(nav, 'sendBeacon');
    const guardedSendBeacon = (url: string | URL, data?: BodyInit | null): boolean => {
      const urlStr = typeof url === 'string' ? url : url.toString();
      enforce('navigator.sendBeacon', urlStr, data);
      return origSendBeacon.call(nav, url, data);
    };

    try {
      Object.defineProperty(nav, 'sendBeacon', {
        value: guardedSendBeacon,
        configurable: true,
        writable: true,
      });
      interceptedApis.push('navigator.sendBeacon');
      restorers.push(() => {
        if (descriptor) {
          Object.defineProperty(nav, 'sendBeacon', descriptor);
        } else {
          nav.sendBeacon = origSendBeacon;
        }
      });
    } catch {
      // Navigator read-only en ciertos entornos; no bloquear la carga de la app
    }
  }

  // 5. Interceptar WebTransport
  if (typeof target.WebTransport === 'function') {
    const OrigWT = target.WebTransport as new (
      url: string | URL,
      opts?: Record<string, unknown>
    ) => unknown;
    const GuardedWebTransport = function (
      this: unknown,
      url: string | URL,
      opts?: Record<string, unknown>
    ) {
      const urlStr = typeof url === 'string' ? url : url.toString();
      enforce('WebTransport', urlStr);
      return new OrigWT(url, opts);
    };
    GuardedWebTransport.prototype = OrigWT.prototype;
    if (overrideGlobalProperty(target, 'WebTransport', GuardedWebTransport, restorers)) {
      interceptedApis.push('WebTransport');
    }
  }

  // 6. Interceptar EventSource
  if (typeof target.EventSource === 'function') {
    const OrigES = target.EventSource as typeof EventSource;
    class GuardedEventSource extends OrigES {
      constructor(url: string | URL, eventSourceInitDict?: EventSourceInit) {
        const urlStr = typeof url === 'string' ? url : url.toString();
        enforce('EventSource', urlStr);
        super(url, eventSourceInitDict);
      }
    }
    if (overrideGlobalProperty(target, 'EventSource', GuardedEventSource, restorers)) {
      interceptedApis.push('EventSource');
    }
  }

  return {
    interceptedApis,
    restore: () => {
      for (const fn of [...restorers].reverse()) {
        try {
          fn();
        } catch {
          // Ignorar errores en cleanup
        }
      }
    },
  };
}

export async function withTelemetryNetworkGuard<T>(
  options: TelemetryGuardOptions,
  fn: () => Promise<T> | T
): Promise<T> {
  const controller = installTelemetryNetworkGuard({
    ...options,
    strictAllRequests: options.strictAllRequests ?? true,
  });
  try {
    return await fn();
  } finally {
    controller.restore();
  }
}

// ============================================================================
// SESIÓN EN VIVO DEL STUDIO (PANEL AYNI TRANSPARENCIA Y CONSENTIMIENTO)
// ============================================================================

type TelemetryListener = (snapshot: StudioTelemetrySessionSnapshot) => void;

const studioListeners = new Set<TelemetryListener>();
let studioGuardController: TelemetryGuardController | null = null;

let studioSession: StudioTelemetrySessionSnapshot = {
  rimaName: 'SinArchivo',
  hasTelemetria: false,
  telemetria: undefined,
  consentMap: {},
  revokedAll: false,
  logs: [],
  lastUpdated: Date.now(),
};

function notifyStudioTelemetryListeners(): void {
  const snapshot = getStudioTelemetrySnapshot();
  for (const listener of studioListeners) {
    listener(snapshot);
  }
}

export function getStudioTelemetrySnapshot(): StudioTelemetrySessionSnapshot {
  return {
    rimaName: studioSession.rimaName,
    hasTelemetria: studioSession.hasTelemetria,
    ...(studioSession.telemetria ? { telemetria: studioSession.telemetria } : {}),
    consentMap: { ...studioSession.consentMap },
    revokedAll: studioSession.revokedAll,
    logs: [...studioSession.logs],
    lastUpdated: studioSession.lastUpdated,
  };
}

export function subscribeTelemetrySession(listener: TelemetryListener): () => void {
  studioListeners.add(listener);
  listener(getStudioTelemetrySnapshot());
  return () => {
    studioListeners.delete(listener);
  };
}

export function recordStudioTelemetryEntry(entry: TelemetriaLogEntry): void {
  const nextLogs = [...studioSession.logs, entry];
  if (nextLogs.length > 500) {
    nextLogs.splice(0, nextLogs.length - 500);
  }
  studioSession = {
    ...studioSession,
    logs: nextLogs,
    lastUpdated: Date.now(),
  };
  notifyStudioTelemetryListeners();
}

export function activateStudioTelemetrySession(params: {
  rimaName: string;
  telemetria?: TelemetriaBlock;
  initialLogs?: TelemetriaLogEntry[];
  consentMap?: Record<string, boolean>;
  revokedAll?: boolean;
  installGlobalGuard?: boolean;
}): StudioTelemetrySessionSnapshot {
  const consentMap: Record<string, boolean> = {};
  if (params.telemetria) {
    for (const d of params.telemetria.datos_permitidos) {
      consentMap[d.nombre] =
        params.consentMap && d.nombre in params.consentMap
          ? Boolean(params.consentMap[d.nombre])
          : true;
    }
  }

  studioSession = {
    rimaName: params.rimaName,
    hasTelemetria: Boolean(params.telemetria),
    ...(params.telemetria ? { telemetria: params.telemetria } : {}),
    consentMap,
    revokedAll: Boolean(params.revokedAll),
    logs: [...(params.initialLogs ?? [])],
    lastUpdated: Date.now(),
  };

  if (params.installGlobalGuard !== false && typeof window !== 'undefined') {
    if (!studioGuardController) {
      studioGuardController = installTelemetryNetworkGuard({
        modulo: params.rimaName,
        strictAllRequests: false,
        getPolicy: () => studioSession.telemetria,
        getConsentMap: () => studioSession.consentMap,
        isRevokedAll: () => studioSession.revokedAll,
        onLog: (entry) => {
          recordStudioTelemetryEntry(entry);
        },
      });
    }
  }

  notifyStudioTelemetryListeners();
  return getStudioTelemetrySnapshot();
}

export function applyStudioTelemetryConsent(params: {
  consentMap: Record<string, boolean>;
  revokedAll?: boolean;
}): void {
  studioSession = {
    ...studioSession,
    consentMap: { ...params.consentMap },
    revokedAll: Boolean(params.revokedAll),
    lastUpdated: Date.now(),
  };
  notifyStudioTelemetryListeners();
}

export function revokeAllStudioTelemetryPermissions(): void {
  const nextConsent: Record<string, boolean> = {};
  for (const key of Object.keys(studioSession.consentMap)) {
    nextConsent[key] = false;
  }
  studioSession = {
    ...studioSession,
    consentMap: nextConsent,
    revokedAll: true,
    lastUpdated: Date.now(),
  };
  notifyStudioTelemetryListeners();
}

export function deactivateStudioTelemetryGuard(): void {
  if (studioGuardController) {
    studioGuardController.restore();
    studioGuardController = null;
  }
}

export function getRecentTelemetryTraffic(
  logs: readonly TelemetriaLogEntry[],
  windowMs = 60_000,
  now = Date.now()
): TelemetriaLogEntry[] {
  return logs.filter((entry) => now - entry.timestamp <= windowMs);
}

/**
 * Ejecuta una transmisión real a través de las APIs de red interceptadas del runtime
 * (sin hacer peticiones reales a dominios externos ficticios: valida el interceptor real
 * contra las APIs envueltas y captura el resultado permitido o bloqueado).
 */
export async function probeTelemetryRequestThroughGuard(params: {
  api: NetworkApiKind;
  modulo: string;
  dato: string;
  destino: string;
  valorNum?: number;
}): Promise<{ allowed: boolean; entry?: TelemetriaLogEntry; error?: string }> {
  let capturedEntry: TelemetriaLogEntry | undefined;
  const localLogs: TelemetriaLogEntry[] = [];
  const payloadObj: Record<string, unknown> = {
    [params.dato]: params.valorNum !== undefined ? params.valorNum : 1,
  };
  const bodyJson = JSON.stringify(payloadObj);

  const mockGlobals: Record<string, unknown> = {
    fetch: async () => new Response('{"ok":true}', { status: 200 }),
    WebSocket: class MockWS {
      send(): void {}
      close(): void {}
    },
    XMLHttpRequest: class MockXHR {
      open(): void {}
      setRequestHeader(): void {}
      send(): void {}
    },
    EventSource: class MockES {
      close(): void {}
    },
    WebTransport: class MockWT {
      close(): void {}
    },
    navigator: {
      sendBeacon: () => true,
    },
  };

  const controller = installTelemetryNetworkGuard({
    modulo: params.modulo,
    telemetria: studioSession.telemetria,
    consentMap: studioSession.consentMap,
    revokedAll: studioSession.revokedAll,
    historialLog: localLogs,
    strictAllRequests: true,
    targetGlobal: mockGlobals,
    onLog: (entry) => {
      capturedEntry = entry;
      recordStudioTelemetryEntry(entry);
    },
  });

  try {
    if (params.api === 'fetch') {
      const f = mockGlobals.fetch as typeof fetch;
      await f(params.destino, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Koko-Module': params.modulo,
          'X-Koko-Dato': params.dato,
        },
        body: bodyJson,
      });
    } else if (params.api === 'WebSocket') {
      const WS = mockGlobals.WebSocket as typeof WebSocket;
      const ws = new WS(params.destino);
      ws.send(bodyJson);
    } else if (params.api === 'XMLHttpRequest') {
      const XHR = mockGlobals.XMLHttpRequest as typeof XMLHttpRequest;
      const xhr = new XHR();
      xhr.open('POST', params.destino);
      xhr.setRequestHeader('X-Koko-Module', params.modulo);
      xhr.setRequestHeader('X-Koko-Dato', params.dato);
      xhr.send(bodyJson);
    } else if (params.api === 'navigator.sendBeacon') {
      const nav = mockGlobals.navigator as Navigator;
      nav.sendBeacon(params.destino, bodyJson);
    } else if (params.api === 'WebTransport') {
      const WT = mockGlobals.WebTransport as new (u: string) => unknown;
      new WT(params.destino);
    } else if (params.api === 'EventSource') {
      const ES = mockGlobals.EventSource as typeof EventSource;
      new ES(`${params.destino}${params.destino.includes('?') ? '&' : '?'}dato=${encodeURIComponent(params.dato)}`);
    }

    return {
      allowed: true,
      ...(capturedEntry ? { entry: capturedEntry } : {}),
    };
  } catch (err) {
    const msg =
      err instanceof EvalError || err instanceof Error ? err.message : String(err);
    return {
      allowed: false,
      ...(capturedEntry ? { entry: capturedEntry } : {}),
      error: msg,
    };
  } finally {
    controller.restore();
  }
}
