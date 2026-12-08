import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Cpu,
  Image as ImageIcon,
  Lock,
  Music,
  Play,
  Power,
  ShieldCheck,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import type { ModuloItem } from '../kscript/ast';
import type { State8D } from '../lib/kokoV2Canonical';
import Koko3DViewport from './Koko3DViewport';

export interface KokoModuleContainerProps {
  modulos: ModuloItem[];
  moduleActiveMap: Record<number, boolean>;
  onActivateModule: (index: number) => void;
  isolatedModuleIndex: number | null;
  onExitIsolation: () => void;
  state8D: State8D;
  autoRotate3D: boolean;
  reset3dSignal: number;
  closestSolfeggio: string;
  onModelInfo?: (info: { format: string; meshCount: number; vertices: number }) => void;
  onLoadError?: (message: string | null) => void;
}

function buildSandboxHudSrcDoc(moduloNombre: string): string {
  const safeName = moduloNombre
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Nunito', ui-sans-serif, system-ui, sans-serif; }
  html, body { width: 100%; height: 100%; background: transparent; color: #ffffff; overflow: hidden; }
  .hud { width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: space-between; padding: 14px; pointer-events: none; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .badge { pointer-events: auto; display: inline-flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 10px; background: rgba(29,29,27,0.84); border: 1px solid rgba(175,154,202,0.45); font-size: 11px; font-weight: 700; }
  .dot { width: 7px; height: 7px; border-radius: 999px; background: #10b981; }
  .btn { pointer-events: auto; cursor: pointer; background: rgba(175,154,202,0.22); color: #fff; border: 1px solid rgba(175,154,202,0.55); border-radius: 8px; padding: 4px 9px; font-size: 10px; font-weight: 700; }
  .btn:hover { background: rgba(175,154,202,0.4); }
  .bottom { display: flex; align-items: center; justify-content: space-between; padding: 8px 12px; border-radius: 12px; background: rgba(29,29,27,0.86); border: 1px solid rgba(255,255,255,0.16); font-size: 11px; font-family: ui-monospace, monospace; }
</style>
</head>
<body>
  <div class="hud">
    <div class="row">
      <div class="badge">
        <span class="dot"></span>
        <span>SANDBOX: ${safeName}</span>
      </div>
      <button class="btn" id="pingBtn" type="button">Ping Sandbox (0)</button>
    </div>
    <div class="bottom">
      <span id="vec">C:0.48 • T:0.22 • S:0.50 • η:0.95</span>
      <span id="originState" style="color:#af9aca;">Origen Opaco Aislado</span>
    </div>
  </div>
  <script>
    var pings = 0;
    document.getElementById('pingBtn').addEventListener('click', function () {
      pings++;
      this.textContent = 'Ping Sandbox (' + pings + ')';
    });
    window.addEventListener('message', function (ev) {
      if (!ev.data || ev.data.type !== 'KOKO_8D_STATE') return;
      var s = ev.data.state8D;
      if (!s) return;
      document.getElementById('vec').textContent =
        'C:' + Number(s.conceptual).toFixed(2) +
        ' • T:' + Number(s.temporal).toFixed(2) +
        ' • S:' + Number(s.espacial).toFixed(2) +
        ' • η:' + Number(s.etica).toFixed(3);
    });
  </script>
</body>
</html>`;
}

interface SandboxedAppFrameProps {
  modulo: ModuloItem;
  state8D: State8D;
}

function SandboxedAppFrame({ modulo, state8D }: SandboxedAppFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const srcDoc = useMemo(() => buildSandboxHudSrcDoc(modulo.nombre), [modulo.nombre]);

  useEffect(() => {
    const win = iframeRef.current?.contentWindow;
    if (win) {
      win.postMessage({ type: 'KOKO_8D_STATE', state8D }, '*');
    }
  }, [state8D]);

  return (
    <iframe
      ref={iframeRef}
      title={`Sandbox-${modulo.nombre}`}
      data-testid={`sandbox-iframe-${modulo.nombre}`}
      sandbox="allow-scripts"
      srcDoc={srcDoc}
      onLoad={() => {
        iframeRef.current?.contentWindow?.postMessage(
          { type: 'KOKO_8D_STATE', state8D },
          '*'
        );
      }}
      className="w-full h-full border-0 bg-transparent pointer-events-auto"
    />
  );
}

interface LazyScrollTriggerProps {
  index: number;
  modulo: ModuloItem;
  scrollRootRef: React.RefObject<HTMLDivElement | null>;
  onActivate: (index: number) => void;
}

function LazyScrollSentinel({
  index,
  modulo,
  scrollRootRef,
  onActivate,
}: LazyScrollTriggerProps) {
  const slotRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = slotRef.current;
    const root = scrollRootRef.current;
    if (!el || !root || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            onActivate(index);
            observer.disconnect();
          }
        }
      },
      { root, threshold: 0.6 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [index, scrollRootRef, onActivate]);

  return (
    <div
      ref={slotRef}
      data-testid={`lazy-sentinel-${index}`}
      className="bg-black/45 border border-dashed border-[#af9aca]/45 rounded-xl p-3 flex items-center justify-between gap-3"
    >
      <div className="min-w-0">
        <div className="text-xs font-bold text-white truncate">{modulo.nombre}</div>
        <div className="text-[10px] font-mono text-white/65">
          Tipo: {modulo.tipo} • Z:{modulo.z} • Lazy en espera (scroll aquí o clic para inicializar)
        </div>
      </div>
      <button
        type="button"
        data-testid={`wake-lazy-module-${index}`}
        onClick={() => onActivate(index)}
        className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-[#af9aca] hover:bg-[#9d86bb] text-white shrink-0 flex items-center gap-1 transition-all"
      >
        <Power className="w-3 h-3" />
        Activar
      </button>
    </div>
  );
}

export default function KokoModuleContainer({
  modulos,
  moduleActiveMap,
  onActivateModule,
  isolatedModuleIndex,
  onExitIsolation,
  state8D,
  autoRotate3D,
  reset3dSignal,
  closestSolfeggio,
  onModelInfo,
  onLoadError,
}: KokoModuleContainerProps) {
  const [lazyScrollMode, setLazyScrollMode] = useState(false);
  const scrollRootRef = useRef<HTMLDivElement | null>(null);

  const visibleEntries = useMemo(() => {
    const mapped = modulos.map((mod, idx) => ({ mod, idx }));
    if (isolatedModuleIndex !== null && modulos[isolatedModuleIndex]) {
      return [mapped[isolatedModuleIndex]];
    }
    return mapped;
  }, [modulos, isolatedModuleIndex]);

  const dormantModules = useMemo(
    () =>
      visibleEntries.filter(({ mod, idx }) => {
        const isActive =
          isolatedModuleIndex === idx
            ? true
            : moduleActiveMap[idx] ?? !mod.lazy;
        return !isActive;
      }),
    [visibleEntries, moduleActiveMap, isolatedModuleIndex]
  );

  return (
    <div
      data-testid="koko-module-container"
      className="relative w-full h-full overflow-hidden bg-[#1D1D1B] flex flex-col justify-between"
    >
      {/* Active Module Layers */}
      <div className="relative flex-1 w-full h-full overflow-hidden">
        {visibleEntries.map(({ mod, idx }) => {
          const isActive =
            isolatedModuleIndex === idx
              ? true
              : moduleActiveMap[idx] ?? !mod.lazy;

          if (!isActive) {
            return null;
          }

          const tipo = mod.tipo.toLowerCase();
          const blendMode = (mod.modo?.toLowerCase() || 'normal') as React.CSSProperties['mixBlendMode'];
          const layerStyle: React.CSSProperties = {
            position: 'absolute',
            inset: 0,
            zIndex: 10 + mod.z,
            mixBlendMode: blendMode === 'normal' ? 'normal' : blendMode,
          };

          if (tipo === '3d') {
            return (
              <div
                key={`${mod.nombre}-${idx}`}
                style={layerStyle}
                data-testid={`active-module-${idx}`}
                className="w-full h-full pointer-events-auto"
              >
                <Koko3DViewport
                  residuo3dUrl={mod.recurso}
                  state8D={state8D}
                  autoRotate={autoRotate3D}
                  resetSignal={reset3dSignal}
                  onModelInfo={onModelInfo}
                  onLoadError={onLoadError}
                  transparentBackground={true}
                />
              </div>
            );
          }

          if (tipo === 'image') {
            return (
              <div
                key={`${mod.nombre}-${idx}`}
                style={layerStyle}
                data-testid={`active-module-${idx}`}
                className="w-full h-full pointer-events-none flex items-center justify-center"
              >
                {mod.recurso ? (
                  <img
                    src={mod.recurso}
                    alt={mod.nombre}
                    className="w-full h-full object-cover opacity-85"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-white/60">
                    <ImageIcon className="w-8 h-8 text-[#af9aca]" />
                    <span className="text-xs font-bold">{mod.nombre}</span>
                  </div>
                )}
              </div>
            );
          }

          if (tipo === 'audio') {
            return (
              <div
                key={`${mod.nombre}-${idx}`}
                style={layerStyle}
                data-testid={`active-module-${idx}`}
                className="w-full h-full flex items-center justify-center p-6 pointer-events-none"
              >
                <div className="pointer-events-auto bg-[#1D1D1B]/90 border border-[#af9aca]/45 rounded-2xl p-4 text-white max-w-sm w-full shadow-lg">
                  <div className="flex items-center gap-2 text-xs font-bold mb-2">
                    <Music className="w-4 h-4 text-[#af9aca]" />
                    <span>{mod.nombre}</span>
                    {mod.sandbox && (
                      <span className="ml-auto px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px]">
                        Sandbox
                      </span>
                    )}
                  </div>
                  {mod.recurso.startsWith('data:audio/') ? (
                    <audio controls src={mod.recurso} className="w-full h-8" />
                  ) : (
                    <div className="text-[11px] font-mono text-white/70 truncate">
                      Recurso audio: {mod.recurso || 'sintetizador'}
                    </div>
                  )}
                </div>
              </div>
            );
          }

          // tipo === 'app' (or UI HUD)
          return (
            <div
              key={`${mod.nombre}-${idx}`}
              style={layerStyle}
              data-testid={`active-module-${idx}`}
              className="w-full h-full pointer-events-none"
            >
              {mod.sandbox ? (
                <SandboxedAppFrame modulo={mod} state8D={state8D} />
              ) : (
                <div className="w-full h-full p-4 flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <div className="px-3 py-1.5 rounded-xl bg-[#1D1D1B]/85 border border-[#af9aca]/40 text-white text-xs font-bold flex items-center gap-2">
                      <Sparkles className="w-3.5 h-3.5 text-[#af9aca]" />
                      <span>{mod.nombre} (Host UI)</span>
                    </div>
                    <div className="px-3 py-1.5 rounded-xl bg-[#1D1D1B]/85 border border-white/15 text-white text-xs font-mono">
                      {closestSolfeggio}
                    </div>
                  </div>
                  <div className="px-3 py-1.5 rounded-xl bg-[#1D1D1B]/85 border border-white/15 text-white/85 text-[11px] font-mono">
                    η={state8D.etica.toFixed(3)} • C={state8D.conceptual.toFixed(2)} • ω=
                    {state8D.resonancia.toFixed(3)}
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {/* Isolation Mode Top Banner */}
        {isolatedModuleIndex !== null && modulos[isolatedModuleIndex] && (
          <div
            data-testid="isolation-mode-banner"
            className="absolute top-14 left-4 right-4 z-40 bg-[#1D1D1B]/95 border border-amber-400/50 text-white rounded-xl px-3.5 py-2 flex items-center justify-between gap-3 shadow-lg"
          >
            <div className="flex items-center gap-2 text-xs font-bold min-w-0">
              <Terminal className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="truncate">
                Modo Desarrollador Aislado: {modulos[isolatedModuleIndex].nombre}
              </span>
            </div>
            <button
              type="button"
              data-testid="exit-isolation-button"
              onClick={onExitIsolation}
              className="px-2.5 py-1 rounded-lg bg-amber-400 text-[#1D1D1B] hover:bg-amber-300 text-[11px] font-bold shrink-0 flex items-center gap-1 transition-all"
            >
              <X className="w-3 h-3" />
              Vista Completa
            </button>
          </div>
        )}

        {/* Dormant Lazy Modules Overlay Dock (zero GPU/CPU allocated until activated) */}
        {dormantModules.length > 0 && isolatedModuleIndex === null && (
          <div
            data-testid="lazy-dock-overlay"
            className="absolute inset-x-4 bottom-16 z-30 flex flex-col items-center gap-2 pointer-events-none"
          >
            <div className="pointer-events-auto bg-[#1D1D1B]/92 border border-[#af9aca]/45 rounded-2xl p-3 text-white max-w-md w-full shadow-2xl space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#af9aca]">
                  <Cpu className="w-3.5 h-3.5" />
                  <span>{dormantModules.length} Módulo(s) Lazy en Reposo</span>
                </div>
                <button
                  type="button"
                  onClick={() => setLazyScrollMode((v) => !v)}
                  className="text-[10px] font-bold px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-white transition-all"
                >
                  {lazyScrollMode ? 'Ocultar Scroll Observer' : 'Scroll Observer'}
                </button>
              </div>

              {lazyScrollMode ? (
                <div
                  ref={scrollRootRef}
                  data-testid="lazy-scroll-viewport"
                  className="max-h-24 overflow-y-auto space-y-6 pr-1 border-t border-white/10 pt-2"
                >
                  <div className="text-[10px] text-white/60 text-center py-2">
                    ↓ Desplaza hacia abajo para activar por IntersectionObserver ↓
                  </div>
                  {dormantModules.map(({ mod, idx }) => (
                    <LazyScrollSentinel
                      key={idx}
                      index={idx}
                      modulo={mod}
                      scrollRootRef={scrollRootRef}
                      onActivate={onActivateModule}
                    />
                  ))}
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {dormantModules.map(({ mod, idx }) => (
                    <button
                      key={idx}
                      type="button"
                      data-testid={`wake-lazy-module-${idx}`}
                      onClick={() => onActivateModule(idx)}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-[#af9aca] text-white text-[11px] font-bold border border-white/15 transition-all"
                    >
                      {mod.tipo.toLowerCase() === '3d' ? (
                        <Box className="w-3 h-3 text-amber-300" />
                      ) : mod.tipo.toLowerCase() === 'image' ? (
                        <ImageIcon className="w-3 h-3 text-[#af9aca]" />
                      ) : (
                        <Play className="w-3 h-3 text-emerald-300" />
                      )}
                      <span>Despertar {mod.nombre}</span>
                      {mod.sandbox && <Lock className="w-2.5 h-2.5 text-emerald-300" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Subtle Bottom Status Strip when no dormant dock covers it */}
      <div className="relative z-30 bg-[#1D1D1B]/95 border-t border-white/10 px-4 py-1.5 flex items-center justify-between text-[10px] font-mono text-white/70">
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="w-3 h-3 text-emerald-400" />
          Sandbox Aislado • Z-Stack Ordenado
        </span>
        <span>
          Activos: {visibleEntries.filter(({ mod, idx }) => (isolatedModuleIndex === idx ? true : moduleActiveMap[idx] ?? !mod.lazy)).length}/
          {visibleEntries.length}
        </span>
      </div>
    </div>
  );
}
