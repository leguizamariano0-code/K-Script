import React from 'react';
import type { KokoTheme } from '../../kscript/uiAst';

export interface AyniNavTooltipProps {
  text: string | null;
  nodeId?: string | null;
  position?: { x: number; y: number } | null;
  theme?: KokoTheme;
  accessibilityMode?: boolean;
}

function getColors(theme?: KokoTheme) {
  const tokenText = theme?.tokens?.find(([k]) => k === 'text')?.[1];
  return {
    bg: theme?.background ?? '#E3E0D2',
    primary: theme?.primary ?? '#af9aca',
    accent: theme?.accent ?? '#e94e5a',
    text: tokenText ?? '#1D1D1B',
  };
}

export const AyniNavTooltip: React.FC<AyniNavTooltipProps> = ({
  text,
  nodeId,
  position,
  theme,
  accessibilityMode = false,
}) => {
  if (!text) return null;

  const colors = getColors(theme);

  if (accessibilityMode) {
    return (
      <div
        data-testid="ayni-nav-tooltip-accessible"
        role="status"
        aria-live="polite"
        style={{
          backgroundColor: '#FFFFFF',
          color: '#1D1D1B',
          borderColor: colors.accent,
        }}
        className="w-full px-4 py-2.5 text-xs font-semibold border-t-2 flex items-center gap-2 shrink-0"
      >
        {nodeId && (
          <span
            style={{ backgroundColor: colors.primary, color: '#1D1D1B' }}
            className="px-2 py-0.5 rounded-md font-mono text-[10px] font-bold shrink-0"
          >
            {nodeId}
          </span>
        )}
        <span className="leading-snug">{text}</span>
      </div>
    );
  }

  const left = (position?.x ?? 0) + 20;
  const top = (position?.y ?? 0) + 20;

  return (
    <div
      data-testid="ayni-nav-tooltip"
      role="tooltip"
      style={{
        left,
        top,
        backgroundColor: colors.bg,
        color: colors.text,
        borderColor: colors.primary,
      }}
      className="pointer-events-none absolute z-30 max-w-xs rounded-xl px-3 py-2 text-xs font-semibold border shadow-lg backdrop-blur-md"
    >
      {nodeId && (
        <div className="text-[10px] font-mono font-bold uppercase tracking-wider opacity-75 mb-0.5">
          {nodeId}
        </div>
      )}
      <div className="leading-snug">{text}</div>
    </div>
  );
};
