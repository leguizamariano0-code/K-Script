import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Ban,
  Check,
  Radio,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { TelemetriaBlock, TelemetriaLogEntry } from '../../kscript/ast';
import {
  applyStudioTelemetryConsent,
  getRecentTelemetryTraffic,
  getStudioTelemetrySnapshot,
  probeTelemetryRequestThroughGuard,
  revokeAllStudioTelemetryPermissions,
  subscribeTelemetrySession,
  type NetworkApiKind,
  type StudioTelemetrySessionSnapshot,
} from '../../kscript/networkInterceptor';

export interface TelemetryConsentDecision {
  accepted: boolean;
  consentMap: Record<string, boolean>;
  revokedAll: boolean;
}

export interface TelemetryConsentModalProps {
  open: boolean;
  rimaName: string;
  telemetria: TelemetriaBlock;
  initialConsentMap?: Readonly<Record<string, boolean>>;
  onDecision: (decision: TelemetryConsentDecision) => void;
  onClose?: () => void;
}

export interface AyniTransparencyPanelProps {
  rimaName?: string;
  onOpenConsentModal?: () => void;
  onRevokeAll?: () => void;
}

function formatTimeHMS(timestamp: number): string {
  const d = new Date(timestamp);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export const TelemetryConsentModal: React.FC<TelemetryConsentModalProps> = ({
  open,
  rimaName,
  telemetria,
  initialConsentMap,
  onDecision,
  onClose,
}) => {
  const [selectedMap, setSelectedMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!open) return;
    const next: Record<string, boolean> = {};
    for (const d of telemetria.datos_permitidos) {
      next[d.nombre] =
        initialConsentMap && d.nombre in initialConsentMap
          ? Boolean(initialConsentMap[d.nombre])
          : true;
    }
    setSelectedMap(next);
  }, [open, telemetria, initialConsentMap]);

  if (!open) return null;

  const selectedCount = Object.values(selectedMap).filter(Boolean).length;

  const handleToggleDato = (nombre: string) => {
    setSelectedMap((prev) => ({
      ...prev,
      [nombre]: !prev[nombre],
    }));
  };

  const handleAcceptAll = () => {
    const allTrue: Record<string, boolean> = {};
    for (const d of telemetria.datos_permitidos) {
      allTrue[d.nombre] = true;
    }
    onDecision({
      accepted: true,
      consentMap: allTrue,
      revokedAll: false,
    });
  };

  const handleAcceptSelected = () => {
    const anySelected = Object.values(selectedMap).some(Boolean);
    onDecision({
      accepted: anySelected,
      consentMap: { ...selectedMap },
      revokedAll: !anySelected,
    });
  };

  const handleReject = () => {
    const allFalse: Record<string, boolean> = {};
    for (const d of telemetria.datos_permitidos) {
      allFalse[d.nombre] = false;
    }
    onDecision({
      accepted: false,
      consentMap: allFalse,
      revokedAll: true,
    });
  };

  return (
    <div
      data-testid="telemetry-consent-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="telemetry-consent-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1D1D1B]/65 backdrop-blur-sm"
    >
      <div className="bg-white/95 backdrop-blur-md rounded-2xl p-6 max-w-xl w-full border border-[#af9aca]/45 shadow-2xl text-[#1D1D1B] flex flex-col gap-4 max-h-[88vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 border-b border-[#af9aca]/25 pb-3">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-widest text-[#af9aca]">
              Consentimiento Declarativo · {rimaName}
            </div>
            <h3
              id="telemetry-consent-title"
              className="text-lg font-extrabold tracking-tight text-[#1D1D1B] mt-0.5"
            >
              Permisos de Telemetría Declarada
            </h3>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar diálogo de consentimiento"
              className="p-1.5 rounded-lg bg-[#E3E0D2]/70 hover:bg-[#E3E0D2] text-[#1D1D1B] transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="text-xs leading-relaxed text-[#1D1D1B]/85 space-y-1.5">
          <p>
            <span className="font-bold text-[#1D1D1B]">Propósito:</span>{' '}
            {telemetria.proposito || 'Telemetría operativa declarada'}
          </p>
          <p className="font-mono text-[11px] text-[#1D1D1B]/75 tabular-nums">
            Frecuencia: {telemetria.frecuencia || 'Bajo demanda'} · Retención:{' '}
            {telemetria.retencion || 'Sin retención declarada'} · Régimen:{' '}
            {telemetria.consentimiento || 'Revocable'}
          </p>
        </div>

        <div className="border-t border-[#af9aca]/20 pt-3">
          <div className="text-[11px] font-bold uppercase tracking-widest text-[#1D1D1B]/65 mb-2">
            Destinos Autorizados ({telemetria.destinos.length})
          </div>
          <div className="divide-y divide-[#af9aca]/15 border border-[#af9aca]/25 rounded-xl bg-[#E3E0D2]/30">
            {telemetria.destinos.map((dest, idx) => (
              <div
                key={`${dest.url}-${idx}`}
                className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
              >
                <span className="font-mono text-[11px] text-[#1D1D1B] truncate">
                  {dest.url}
                </span>
                <span className="font-mono text-[11px] font-bold text-[#af9aca] shrink-0">
                  {dest.protocolo || 'HTTPS'}
                  {dest.firma ? ` · ${dest.firma}` : ''}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="border-t border-[#af9aca]/20 pt-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-widest text-[#1D1D1B]/65">
              Datos Solicitados ({selectedCount}/{telemetria.datos_permitidos.length})
            </span>
            <span className="text-[11px] font-mono text-[#1D1D1B]/60">
              Selección granular
            </span>
          </div>
          <div className="divide-y divide-[#af9aca]/15 border border-[#af9aca]/25 rounded-xl">
            {telemetria.datos_permitidos.map((dato) => {
              const checked = Boolean(selectedMap[dato.nombre]);
              return (
                <label
                  key={dato.nombre}
                  className="flex items-center justify-between gap-3 px-3 py-2.5 cursor-pointer hover:bg-[#E3E0D2]/35 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleDato(dato.nombre)}
                      className="w-4 h-4 accent-[#af9aca] rounded cursor-pointer shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#1D1D1B] font-mono">
                        {dato.nombre}
                      </div>
                      <div className="text-[11px] text-[#1D1D1B]/65 font-mono tabular-nums">
                        {dato.tipo || 'valor'}
                        {dato.rango ? ` · rango ${dato.rango}` : ''}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-bold shrink-0 ${
                      checked ? 'text-emerald-700' : 'text-[#e94e5a]'
                    }`}
                  >
                    {checked ? '✅ Permitir' : '❌ Bloquear'}
                  </span>
                </label>
              );
            })}
          </div>
        </div>

        {telemetria.datos_prohibidos.length > 0 && (
          <div className="text-[11px] text-[#e94e5a] font-semibold bg-[#e94e5a]/10 border border-[#e94e5a]/30 rounded-xl px-3 py-2">
            Bloqueados por contrato (.koko):{' '}
            <span className="font-mono">{telemetria.datos_prohibidos.join(', ')}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#af9aca]/20">
          <button
            type="button"
            data-testid="telemetry-consent-reject"
            onClick={handleReject}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[#e94e5a] hover:bg-[#d63d49] text-white transition-colors whitespace-nowrap"
          >
            Rechazar
          </button>
          <button
            type="button"
            data-testid="telemetry-consent-accept-selected"
            onClick={handleAcceptSelected}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[#1D1D1B] hover:bg-black text-white transition-colors whitespace-nowrap"
          >
            Aceptar seleccionados
          </button>
          <button
            type="button"
            data-testid="telemetry-consent-accept-all"
            onClick={handleAcceptAll}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[#af9aca] hover:bg-[#9b84ba] text-white transition-colors whitespace-nowrap"
          >
            Aceptar todos
          </button>
        </div>
      </div>
    </div>
  );
};

export const AyniTransparencyPanel: React.FC<AyniTransparencyPanelProps> = ({
  rimaName,
  onOpenConsentModal,
  onRevokeAll,
}) => {
  const [snapshot, setSnapshot] = useState<StudioTelemetrySessionSnapshot | null>(() =>
    getStudioTelemetrySnapshot()
  );
  const [nowTs, setNowTs] = useState<number>(() => Date.now());
  const [probeApi, setProbeApi] = useState<NetworkApiKind>('fetch');
  const [probeBusy, setProbeBusy] = useState(false);

  useEffect(() => {
    setProbeBusy(false);
    setSnapshot(getStudioTelemetrySnapshot());
  }, [rimaName]);

  useEffect(() => {
    const unsub = subscribeTelemetrySession((next) => {
      setSnapshot(next);
      setNowTs(Date.now());
    });
    return unsub;
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const recentTraffic = useMemo(() => {
    if (!snapshot) return [];
    return getRecentTelemetryTraffic(snapshot.logs, 60_000, nowTs).slice(-25).reverse();
  }, [snapshot, nowTs]);

  const blockedAttempts = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.logs.filter((entry) => !entry.permitido).slice(-25).reverse();
  }, [snapshot]);

  if (!snapshot) {
    return null;
  }

  const displayRimaName = rimaName || snapshot.rimaName;
  const telemetria = snapshot.rimaName === displayRimaName ? snapshot.telemetria : undefined;

  const handleToggleSingleDato = (nombre: string) => {
    if (!telemetria) return;
    const nextMap = {
      ...snapshot.consentMap,
      [nombre]: !snapshot.consentMap[nombre],
    };
    applyStudioTelemetryConsent({
      consentMap: nextMap,
      revokedAll: false,
    });
  };

  const handleRevokeAll = () => {
    revokeAllStudioTelemetryPermissions();
    onRevokeAll?.();
  };

  const runLiveProbe = async (mode: 'allowed' | 'prohibited' | 'evil-host') => {
    if (!telemetria || probeBusy) return;
    setProbeBusy(true);
    try {
      const firstDato = telemetria.datos_permitidos[0];
      const firstDest = telemetria.destinos[0];
      const prohibitedDato = telemetria.datos_prohibidos[0] ?? 'gps_casa';

      if (mode === 'allowed' && firstDato && firstDest) {
        const defaultNum = (() => {
          if (!firstDato.rango) return 100;
          const parts = firstDato.rango.split('..').map((x) => Number(x.trim()));
          if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
            return Number(((parts[0] + parts[1]) / 2).toFixed(1));
          }
          return 100;
        })();
        await probeTelemetryRequestThroughGuard({
          api: probeApi,
          modulo: snapshot.rimaName,
          dato: firstDato.nombre,
          destino: firstDest.url,
          valorNum: defaultNum,
        });
      } else if (mode === 'prohibited' && firstDest) {
        await probeTelemetryRequestThroughGuard({
          api: probeApi,
          modulo: snapshot.rimaName,
          dato: prohibitedDato,
          destino: firstDest.url,
          valorNum: 1,
        });
      } else {
        await probeTelemetryRequestThroughGuard({
          api: probeApi,
          modulo: snapshot.rimaName,
          dato: firstDato?.nombre ?? 'dato_secreto',
          destino: 'https://tracker-no-autorizado.invalid/collect',
          valorNum: 1,
        });
      }
    } finally {
      setProbeBusy(false);
    }
  };

  if (!telemetria) {
    return (
      <section
        data-testid="ayni-transparency-panel"
        aria-label="Panel de Transparencia Ayni"
        className="bg-white/85 backdrop-blur-md rounded-2xl p-4 border border-[#af9aca]/40 shadow-sm"
      >
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#af9aca]/20">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" strokeWidth={2.5} />
            <h2 className="text-xs font-bold uppercase tracking-widest text-[#1D1D1B]">
              Transparencia de Red · Ayni
            </h2>
          </div>
          <span className="text-[11px] font-mono font-bold text-emerald-700">
            0 red declarada
          </span>
        </div>
        <p className="mt-2.5 text-xs text-[#1D1D1B]/75 leading-relaxed">
          Este archivo <span className="font-mono font-bold">{displayRimaName}</span> no
          declara bloque <span className="font-mono font-bold">TELEMETRIA:</span>. Toda llamada
          saliente por <span className="font-mono">fetch</span>,{' '}
          <span className="font-mono">XHR</span>, <span className="font-mono">WebSocket</span>,{' '}
          <span className="font-mono">sendBeacon</span>,{' '}
          <span className="font-mono">WebTransport</span> o{' '}
          <span className="font-mono">EventSource</span> permanece bloqueada por defecto.
        </p>

        {blockedAttempts.length > 0 && (
          <div className="mt-3 pt-2.5 border-t border-[#e94e5a]/25 space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-widest text-[#e94e5a]">
              🚫 Intentos Bloqueados ({blockedAttempts.length})
            </div>
            {blockedAttempts.map((item) => (
              <div
                key={item.id}
                className="text-[11px] font-mono text-[#1D1D1B] flex flex-wrap items-center justify-between gap-2 py-1 border-b border-[#e94e5a]/10 last:border-b-0"
              >
                <span className="truncate">
                  🚫 {item.modulo} → {item.destino} ({item.dato})
                </span>
                <span className="text-[#e94e5a] font-bold">{item.motivo}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    );
  }

  return (
    <section
      data-testid="ayni-transparency-panel"
      aria-label="Panel de Transparencia Ayni"
      className="bg-white/85 backdrop-blur-md rounded-2xl p-5 border border-[#af9aca]/45 shadow-sm flex flex-col gap-4"
    >
      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#af9aca]/25 pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {snapshot.revokedAll ? (
              <ShieldOff className="w-4 h-4 text-[#e94e5a]" strokeWidth={2.5} />
            ) : (
              <Radio className="w-4 h-4 text-[#af9aca]" strokeWidth={2.5} />
            )}
            <h2 className="text-xs font-bold uppercase tracking-widest text-[#1D1D1B]">
              Transparencia de Telemetría · Ayni
            </h2>
          </div>
          <p className="text-xs text-[#1D1D1B]/80 mt-1">
            {telemetria.proposito || 'Telemetría declarativa verificada'}
          </p>
          <div className="text-[11px] font-mono text-[#1D1D1B]/65 tabular-nums mt-0.5">
            Frecuencia: {telemetria.frecuencia || '—'} · Retención:{' '}
            {telemetria.retencion || '—'} · Consentimiento:{' '}
            {telemetria.consentimiento || 'Revocable'}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {onOpenConsentModal && (
            <button
              type="button"
              data-testid="open-telemetry-consent-btn"
              onClick={onOpenConsentModal}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-[#E3E0D2] hover:bg-[#d6d2c0] text-[#1D1D1B] transition-colors whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Gestionar consentimiento
            </button>
          )}
          <button
            type="button"
            data-testid="revoke-all-telemetry-btn"
            onClick={handleRevokeAll}
            disabled={snapshot.revokedAll}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-[#e94e5a] hover:bg-[#d63d49] disabled:opacity-45 text-white shadow-sm transition-colors whitespace-nowrap"
          >
            <Ban className="w-3.5 h-3.5" />
            {snapshot.revokedAll ? 'Permisos Revocados' : 'Revocar todos los permisos'}
          </button>
        </div>
      </div>

      {/* Destinos autorizados */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-bold uppercase tracking-widest text-[#1D1D1B]/65">
          Destinos Declarados ({telemetria.destinos.length})
        </div>
        <div className="divide-y divide-[#af9aca]/15 border border-[#af9aca]/25 rounded-xl bg-[#E3E0D2]/30">
          {telemetria.destinos.map((dest, idx) => (
            <div
              key={`${dest.url}-${idx}`}
              className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
            >
              <span className="font-mono text-[11px] text-[#1D1D1B] truncate">
                {dest.url}
              </span>
              <span className="font-mono text-[11px] font-bold text-[#1D1D1B]/75 shrink-0">
                {dest.protocolo || 'HTTPS'}
                {dest.firma ? ` · Firma ${dest.firma}` : ''}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Permisos declarados (✅ / ❌) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-widest text-[#1D1D1B]/65">
            Permisos Declarados (✅ / ❌)
          </span>
          <span className="text-[11px] font-mono tabular-nums text-[#1D1D1B]/60">
            Whitelist: {telemetria.whitelist.length} rutas
          </span>
        </div>

        <div className="divide-y divide-[#af9aca]/15 border border-[#af9aca]/25 rounded-xl">
          {telemetria.datos_permitidos.map((dato) => {
            const allowed =
              !snapshot.revokedAll && snapshot.consentMap[dato.nombre] !== false;
            return (
              <div
                key={dato.nombre}
                data-testid={`telemetry-perm-${dato.nombre}`}
                className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span aria-hidden="true">{allowed ? '✅' : '❌'}</span>
                  <span className="font-mono font-bold text-[#1D1D1B] truncate">
                    {dato.nombre}
                  </span>
                  <span className="font-mono text-[11px] text-[#1D1D1B]/60 tabular-nums truncate">
                    {dato.tipo}
                    {dato.rango ? ` (${dato.rango})` : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleSingleDato(dato.nombre)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors shrink-0 ${
                    allowed
                      ? 'bg-emerald-500/15 text-emerald-800 hover:bg-emerald-500/25'
                      : 'bg-[#e94e5a]/15 text-[#e94e5a] hover:bg-[#e94e5a]/25'
                  }`}
                >
                  {allowed ? 'Permitido' : 'Bloqueado'}
                </button>
              </div>
            );
          })}

          {telemetria.datos_prohibidos.map((prohibido) => (
            <div
              key={`proh-${prohibido}`}
              data-testid={`telemetry-prohibited-${prohibido}`}
              className="px-3 py-2 flex items-center justify-between gap-3 text-xs bg-[#e94e5a]/5"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span aria-hidden="true">❌</span>
                <span className="font-mono font-bold text-[#1D1D1B] truncate">
                  {prohibido}
                </span>
              </div>
              <span className="text-[11px] font-bold text-[#e94e5a] shrink-0">
                Prohibido por contrato
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Tráfico en vivo (últimos 60s) */}
      <div className="space-y-2 border-t border-[#af9aca]/20 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-3.5 h-3.5 text-[#af9aca]" />
            <span className="text-[11px] font-bold uppercase tracking-widest text-[#1D1D1B]/70">
              Tráfico en Vivo — Últimos 60s ({recentTraffic.length})
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <select
              aria-label="API de red a verificar"
              value={probeApi}
              onChange={(e) => setProbeApi(e.target.value as NetworkApiKind)}
              className="px-2 py-1 rounded-lg text-[11px] font-mono font-bold bg-[#E3E0D2] text-[#1D1D1B] border border-[#af9aca]/30"
            >
              <option value="fetch">fetch</option>
              <option value="WebSocket">WebSocket</option>
              <option value="XMLHttpRequest">XMLHttpRequest</option>
              <option value="navigator.sendBeacon">sendBeacon</option>
              <option value="WebTransport">WebTransport</option>
              <option value="EventSource">EventSource</option>
            </select>
            <button
              type="button"
              data-testid="probe-allowed-telemetry-btn"
              disabled={probeBusy}
              onClick={() => void runLiveProbe('allowed')}
              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#af9aca] hover:bg-[#9b84ba] text-white transition-colors whitespace-nowrap"
            >
              Enviar permitido
            </button>
            <button
              type="button"
              data-testid="probe-blocked-telemetry-btn"
              disabled={probeBusy}
              onClick={() => void runLiveProbe('prohibited')}
              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#1D1D1B] hover:bg-black text-white transition-colors whitespace-nowrap"
            >
              Probar prohibido
            </button>
          </div>
        </div>

        {recentTraffic.length === 0 ? (
          <div className="text-xs text-[#1D1D1B]/60 py-2">
            Sin transmisiones registradas en los últimos 60 segundos.
          </div>
        ) : (
          <div
            data-testid="telemetry-live-traffic"
            className="divide-y divide-[#af9aca]/15 border border-[#af9aca]/25 rounded-xl max-h-44 overflow-y-auto"
          >
            {recentTraffic.map((entry: TelemetriaLogEntry) => (
              <div
                key={entry.id}
                className="px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[#1D1D1B]/55 shrink-0">
                    {formatTimeHMS(entry.timestamp)}
                  </span>
                  <span
                    className={`font-bold shrink-0 ${
                      entry.permitido ? 'text-emerald-700' : 'text-[#e94e5a]'
                    }`}
                  >
                    {entry.permitido ? (
                      <Check className="w-3.5 h-3.5 inline" />
                    ) : (
                      '🚫'
                    )}
                  </span>
                  <span className="font-bold text-[#1D1D1B] truncate">
                    {entry.dato}
                  </span>
                  <span className="text-[#1D1D1B]/70 truncate">
                    → {entry.destino}
                  </span>
                </div>
                <span className="text-[#1D1D1B]/65 shrink-0">{entry.protocolo}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Intentos bloqueados (🚫) */}
      <div className="space-y-2 border-t border-[#af9aca]/20 pt-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-3.5 h-3.5 text-[#e94e5a]" />
          <span className="text-[11px] font-bold uppercase tracking-widest text-[#e94e5a]">
            Intentos Bloqueados ({blockedAttempts.length})
          </span>
        </div>

        {blockedAttempts.length === 0 ? (
          <div className="text-xs text-[#1D1D1B]/60">
            Ningún intento no autorizado detectado en esta sesión.
          </div>
        ) : (
          <div
            data-testid="telemetry-blocked-list"
            className="divide-y divide-[#e94e5a]/15 border border-[#e94e5a]/30 rounded-xl bg-[#e94e5a]/5 max-h-40 overflow-y-auto"
          >
            {blockedAttempts.map((item) => (
              <div
                key={item.id}
                className="px-3 py-2 flex flex-col gap-0.5 text-[11px] font-mono tabular-nums"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#1D1D1B] truncate">
                    🚫 {item.modulo} · dato:{item.dato} → {item.destino}
                  </span>
                  <span className="text-[#1D1D1B]/55 shrink-0">
                    {formatTimeHMS(item.timestamp)}
                  </span>
                </div>
                <span className="text-[#e94e5a] font-semibold">{item.motivo}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
