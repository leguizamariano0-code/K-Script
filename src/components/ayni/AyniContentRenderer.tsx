// Ayni Content Renderer (Fase C.a)
// Renderiza texto con guiones de aire e interpolación de spans.

import React from 'react';

export interface AyniContentRendererProps {
  content: string;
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
  content,
  className = '',
  style = {},
}) => {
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
