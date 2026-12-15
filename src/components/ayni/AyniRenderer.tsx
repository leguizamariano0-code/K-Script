import React from 'react';
import type { KokoUiSection, KokoUiTree } from '../../kscript/uiAst';
import type { State8D } from '../../lib/kokoV2Canonical';
import { AyniThemeProvider } from './AyniThemeProvider';
import { AyniWindRoseLayout } from './AyniWindRoseLayout';
import { AyniReproductor } from './AyniReproductor';
import { AyniGaleria } from './AyniGaleria';
import { AyniEditor } from './AyniEditor';
import { AyniChat } from './AyniChat';
import { AyniLienzo } from './AyniLienzo';

export interface AyniRendererProps {
  tree?: KokoUiTree | null;
  state8D?: State8D;
  className?: string;
}

export const AyniRenderer: React.FC<AyniRendererProps> = ({ tree, state8D, className = '' }) => {
  if (!tree || !tree.sections || tree.sections.length === 0) {
    return null;
  }

  const theme = tree.theme;

  const renderComponentForSection = (section: KokoUiSection) => {
    const comp = section.componente?.toLowerCase().trim();
    switch (comp) {
      case 'reproductor':
      case 'player':
        return <AyniReproductor section={section} />;
      case 'galeria':
      case 'gallery':
        return <AyniGaleria section={section} />;
      case 'editor':
        return <AyniEditor section={section} />;
      case 'chat':
        return <AyniChat section={section} />;
      case 'lienzo':
      case 'canvas':
        return <AyniLienzo section={section} />;
      default:
        if (section.windRose && section.windRose.declaredSlots.length > 0) {
          return <AyniWindRoseLayout layout={section.windRose} />;
        }
        return (
          <div className="p-4 text-xs font-mono text-[var(--text)]/70">
            Sección UI Ayni
          </div>
        );
    }
  };

  return (
    <AyniThemeProvider theme={theme} state8D={state8D} className={`my-4 ${className}`}>
      <div className="flex flex-col gap-6 p-4 md:p-6">
        <div className="flex items-center justify-between border-b border-[var(--primary)]/30 pb-3 px-2">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-[var(--accent)]" />
            <span className="text-xs font-extrabold uppercase tracking-widest text-[var(--text)]">
              Ayni Renderer · {theme?.essence ?? 'UI App'}
            </span>
          </div>
          <span className="text-[11px] font-mono text-[var(--text)]/70">
            {tree.sections.length} secciones activas
          </span>
        </div>

        <div className="flex flex-col gap-6">
          {tree.sections.map((section, idx) => (
            <div
              key={`${section.name}-${idx}`}
              className="flex flex-col rounded-2xl bg-white/50 backdrop-blur-md border border-[var(--primary)]/20 p-4 shadow-sm"
            >
              <div className="text-xs font-bold uppercase tracking-wider text-[var(--primary)] mb-3 px-2 flex items-center justify-between">
                <span>Ui: {section.name}</span>
                {section.componente && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[var(--accent)]/15 text-[var(--accent)]">
                    Componente: {section.componente}
                  </span>
                )}
              </div>

              {renderComponentForSection(section)}
            </div>
          ))}
        </div>
      </div>
    </AyniThemeProvider>
  );
};
