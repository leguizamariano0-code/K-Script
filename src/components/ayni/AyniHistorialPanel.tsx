import React from 'react';
import { History, GitCommitHorizontal, ShieldCheck } from 'lucide-react';
import type { HistorialBlock, Seed } from '../../kscript/ast';
import { useAyniAccessibleMode } from './AyniAccessibilityContext';

export interface AyniHistorialPanelProps {
  historial?: HistorialBlock | null;
  accessibleMode?: boolean;
  className?: string;
}

function truncateHash(hash: string): string {
  const clean = hash.trim();
  if (clean.length <= 24) return clean;
  return `${clean.slice(0, 18)}…${clean.slice(-8)}`;
}

function buildSeedAriaLabel(seed: Seed, index: number): string {
  const idLabel = seed.id ? `Seed ${seed.id}` : `Seed ${index + 1}`;
  if (seed.resumen && seed.resumen.trim().length > 0) {
    return `${idLabel}: ${seed.resumen.trim()}`;
  }
  if (seed.changelog && seed.changelog.trim().length > 0) {
    return `${idLabel}: ${seed.changelog.trim()}`;
  }
  return `${idLabel}, root ${seed.after_root}`;
}

export const AyniHistorialPanel: React.FC<AyniHistorialPanelProps> = ({
  historial,
  accessibleMode,
  className = '',
}) => {
  const isAccessible = useAyniAccessibleMode(accessibleMode);

  const seedEntries = historial?.seedEntries ?? [];
  const rawSeeds = historial?.seeds ?? [];

  if (seedEntries.length === 0 && rawSeeds.length === 0) {
    return null;
  }

  return (
    <section
      data-testid="ayni-historial-panel"
      role="region"
      aria-label="Historial de seeds"
      className={`rounded-2xl backdrop-blur-md p-4 shadow-sm font-['Nunito',sans-serif] transition-colors ${
        isAccessible
          ? 'bg-white border-2 border-[#1D1D1B] text-[#1D1D1B]'
          : 'bg-white/80 border border-[#af9aca]/40 text-[#1D1D1B]'
      } ${className}`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#af9aca]/25 pb-2.5 mb-3">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#af9aca]/20 text-[#af9aca] flex items-center justify-center shrink-0">
            <History className="w-4 h-4" strokeWidth={isAccessible ? 2.5 : 2} />
          </div>
          <h3 className="text-xs font-extrabold uppercase tracking-wider">
            Historial de Seeds
          </h3>
        </div>
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-bold font-mono ${
            isAccessible
              ? 'bg-[#1D1D1B] text-white'
              : 'bg-[#af9aca]/15 text-[#1D1D1B]'
          }`}
        >
          {seedEntries.length > 0 ? seedEntries.length : rawSeeds.length}
        </span>
      </div>

      {seedEntries.length > 0 ? (
        <ul className="flex flex-col gap-2.5">
          {seedEntries.map((seed, idx) => {
            const ariaLabel = buildSeedAriaLabel(seed, idx);
            const resumenText = seed.resumen?.trim();
            return (
              <li
                key={seed.id ?? `${seed.after_root}-${idx}`}
                data-testid="ayni-historial-seed-item"
                aria-label={ariaLabel}
                className={`rounded-xl p-3 flex flex-col gap-1.5 ${
                  isAccessible
                    ? 'bg-[#E3E0D2]/40 border border-[#1D1D1B]'
                    : 'bg-white/70 border border-[#af9aca]/25'
                }`}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <GitCommitHorizontal className="w-3.5 h-3.5 text-[#af9aca] shrink-0" />
                    <span className="text-xs font-bold truncate">
                      {seed.id ?? `Seed #${idx + 1}`}
                    </span>
                  </div>
                  {seed.firma && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-800 border border-emerald-500/30 shrink-0">
                      <ShieldCheck className="w-3 h-3" />
                      {seed.firma.algoritmo}
                    </span>
                  )}
                </div>

                <div
                  title={seed.after_root}
                  className={`font-mono text-[11px] break-all ${
                    isAccessible ? 'text-[#1D1D1B] font-bold' : 'text-[#1D1D1B]/75'
                  }`}
                >
                  {truncateHash(seed.after_root)}
                </div>

                {resumenText && (
                  <p
                    data-testid="seed-resumen"
                    className={`text-xs leading-snug ${
                      isAccessible
                        ? 'text-[#1D1D1B] font-semibold'
                        : 'text-[#1D1D1B]/85 font-medium'
                    }`}
                  >
                    {resumenText}
                  </p>
                )}

                {seed.changelog && (
                  <p
                    className={`text-[11px] leading-snug ${
                      isAccessible ? 'text-[#1D1D1B]/90' : 'text-[#1D1D1B]/60'
                    }`}
                  >
                    {seed.changelog}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <ul className="flex flex-col gap-2">
          {rawSeeds.map((hash, idx) => (
            <li
              key={`${hash}-${idx}`}
              data-testid="ayni-historial-seed-item"
              aria-label={`Seed ${idx + 1}, hash ${hash}`}
              className={`rounded-xl px-3 py-2 font-mono text-[11px] break-all ${
                isAccessible
                  ? 'bg-[#E3E0D2]/40 border border-[#1D1D1B] text-[#1D1D1B] font-bold'
                  : 'bg-white/70 border border-[#af9aca]/25 text-[#1D1D1B]/80'
              }`}
            >
              {truncateHash(hash)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
