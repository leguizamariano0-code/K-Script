import React from 'react';
import { ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import type { KokoTheme } from '../../kscript/uiAst';

export interface AyniNavControlsProps {
  zoom: number;
  minZoom?: number;
  maxZoom?: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
  theme?: KokoTheme;
  accessibilityMode?: boolean;
}

export const AyniNavControls: React.FC<AyniNavControlsProps> = ({
  zoom,
  minZoom = 0.3,
  maxZoom = 5.0,
  onZoomIn,
  onZoomOut,
  onReset,
  theme,
  accessibilityMode = false,
}) => {
  const tokenText = theme?.tokens?.find(([k]) => k === 'text')?.[1];
  const textColor = accessibilityMode ? '#1D1D1B' : tokenText ?? '#1D1D1B';
  const borderColor = accessibilityMode ? '#1D1D1B' : theme?.primary ?? '#af9aca';

  return (
    <div
      data-testid="ayni-nav-controls"
      role="group"
      aria-label="Controles de zoom del árbol"
      style={{
        borderColor,
        color: textColor,
      }}
      className="absolute top-3 right-3 z-20 flex items-center gap-1 rounded-xl bg-white/90 backdrop-blur-md border px-1.5 py-1 shadow-sm"
    >
      <button
        type="button"
        data-testid="ayni-nav-zoom-out"
        aria-label="Alejar árbol"
        disabled={zoom <= minZoom + 1e-4}
        onClick={onZoomOut}
        className="p-1.5 rounded-lg hover:bg-[#af9aca]/20 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      >
        <ZoomOut className="w-3.5 h-3.5" strokeWidth={2.25} />
      </button>

      <span
        data-testid="ayni-nav-zoom-readout"
        className="px-1.5 text-[11px] font-mono font-bold min-w-[3.25rem] text-center tabular-nums"
      >
        {Math.round(zoom * 100)}%
      </span>

      <button
        type="button"
        data-testid="ayni-nav-zoom-in"
        aria-label="Acercar árbol"
        disabled={zoom >= maxZoom - 1e-4}
        onClick={onZoomIn}
        className="p-1.5 rounded-lg hover:bg-[#af9aca]/20 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      >
        <ZoomIn className="w-3.5 h-3.5" strokeWidth={2.25} />
      </button>

      <div className="w-px h-4 bg-[#af9aca]/40 mx-0.5" aria-hidden="true" />

      <button
        type="button"
        data-testid="ayni-nav-zoom-reset"
        aria-label="Restablecer zoom"
        onClick={onReset}
        className="p-1.5 rounded-lg hover:bg-[#af9aca]/20 transition-colors"
      >
        <RotateCcw className="w-3.5 h-3.5" strokeWidth={2.25} />
      </button>
    </div>
  );
};
