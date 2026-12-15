import React from 'react';
import type { KokoTheme } from '../../kscript/uiAst';
import type { State8D } from '../../lib/kokoV2Canonical';
import { useAyniSinesthesia } from './useAyniSinesthesia';

export interface AyniThemeProviderProps {
  theme?: KokoTheme;
  state8D?: State8D;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

export const AyniThemeProvider: React.FC<AyniThemeProviderProps> = ({
  theme,
  state8D,
  className = '',
  style = {},
  children,
}) => {
  const sinesthesia = useAyniSinesthesia(state8D);

  const getToken = (key: string, fallback: string): string => {
    if (!theme?.tokens) return fallback;
    const found = theme.tokens.find(([k]) => k === key);
    return found ? found[1] : fallback;
  };

  const baseRadius = Number(getToken('radius', '16'));
  const finalRadius = Math.round(baseRadius * sinesthesia.radiusMultiplier);

  const cssVars: React.CSSProperties = {
    '--bg': theme?.background ?? '#E3E0D2',
    '--primary': theme?.primary ?? '#af9aca',
    '--accent': theme?.accent ?? '#e94e5a',
    '--text': getToken('text', '#1D1D1B'),
    '--radius': `${finalRadius}px`,
    '--blur': `${getToken('blur', '12')}px`,
    '--font': getToken('typography', 'Nunito'),
    backgroundColor: 'var(--bg)',
    color: 'var(--text)',
    fontFamily: 'var(--font), sans-serif',
    borderRadius: 'var(--radius)',
    ...sinesthesia.cssStyle,
    ...style,
  } as React.CSSProperties;

  return (
    <div
      data-testid="ayni-theme-provider"
      style={cssVars}
      className={`relative w-full overflow-hidden transition-all shadow-md border border-[var(--primary)]/30 backdrop-blur-[var(--blur)] ${className}`}
    >
      {sinesthesia.glitchOpacity > 0.01 && (
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none z-30 mix-blend-overlay bg-[#e94e5a]/10 backdrop-blur-[1px]"
          style={{ opacity: sinesthesia.glitchOpacity }}
        />
      )}
      {children}
    </div>
  );
};
