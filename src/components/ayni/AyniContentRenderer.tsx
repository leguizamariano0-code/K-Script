// Ayni Content Renderer (Fase C.a + v3.1 Accesibilidad)
// Renderiza texto con guiones de aire e interpolación de spans, o imágenes con caption accesible.

import React from 'react';
import { useAyniAccessibleMode } from './AyniAccessibilityContext';

export interface AyniContentRendererProps {
  content?: string;
  src?: string;
  alt?: string;
  caption?: string;
  accessibleMode?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export function parseAirSegments(text: string): { segments: string[]; airCounts: number[] } {
  const trimmed = text.trim();
  const rawParts = trimmed.split(/(-+)/);
  const segments: string[] = [];
  const airCounts: number[] = [];

  for (let i = 0; i < rawParts.length; i++) {
    const part = rawParts[i];
    if (!part) continue;
    if (/^-+$/.test(part)) {
      airCounts.push(part.length);
    } else {
      segments.push(part);
    }
  }

  return { segments, airCounts };
}

export const AyniContentRenderer: React.FC<AyniContentRendererProps> = ({
  content = '',
  src,
  alt,
  caption,
  accessibleMode,
  className = '',
  style = {},
}) => {
  const isAccessible = useAyniAccessibleMode(accessibleMode);

  if (src) {
    const resolvedCaption = caption?.trim() || undefined;
    const resolvedAlt = resolvedCaption ?? alt ?? '';
    return (
      <figure
        data-testid="ayni-content-renderer"
        tabIndex={resolvedCaption ? 0 : undefined}
        style={style}
        className={`group flex flex-col gap-1.5 font-['Nunito',sans-serif] rounded-2xl focus:outline-none ${
          isAccessible
            ? 'focus:ring-2 focus:ring-[#1D1D1B]'
            : 'focus:ring-2 focus:ring-[#af9aca]/60'
        } ${className}`}
      >
        <div
          className={`overflow-hidden rounded-xl ${
            isAccessible
              ? 'border-2 border-[#1D1D1B] bg-white'
              : 'border border-[#af9aca]/30 bg-black/5'
          }`}
        >
          <img
            src={src}
            alt={resolvedAlt}
            className="w-full h-auto max-h-64 object-contain block"
          />
        </div>
        {resolvedCaption && (
          <figcaption
            data-testid="ayni-image-caption"
            className={`px-2 py-1 text-xs rounded-lg transition-opacity duration-200 ${
              isAccessible
                ? 'opacity-100 text-[#1D1D1B] font-semibold bg-white border border-[#1D1D1B]/40'
                : 'opacity-0 group-hover:opacity-100 group-focus:opacity-100 group-focus-within:opacity-100 text-[#1D1D1B]/75 bg-white/75'
            }`}
          >
            {resolvedCaption}
          </figcaption>
        )}
      </figure>
    );
  }

  const { segments, airCounts } = parseAirSegments(content);

  return (
    <div
      data-testid="ayni-content-renderer"
      style={style}
      className={`flex flex-wrap items-center gap-2 font-['Nunito',sans-serif] ${className}`}
    >
      {segments.map((seg, idx) => {
        const air = airCounts[idx] ?? airCounts[idx - 1] ?? 2;
        const gapPx = Math.max(8, air * 6);
        return (
          <React.Fragment key={idx}>
            {seg && <span className="tracking-wide">{seg}</span>}
            {idx < segments.length - 1 && (
              <span
                aria-hidden="true"
                style={{ width: `${gapPx}px` }}
                className="inline-block shrink-0 h-px bg-[#af9aca]/40"
              />
            )}
          </React.Fragment>
        );
      })}
      {segments.length === 0 && content && (
        <span className="tracking-wide">{content}</span>
      )}
    </div>
  );
};
