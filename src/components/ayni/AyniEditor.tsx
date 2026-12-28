import React, { useState } from 'react';
import { Layers, Sliders, Brush, Square, Circle, Eraser, Move, Sparkles } from 'lucide-react';
import type { KokoUiSection } from '../../kscript/uiAst';

import { useAyniAccessibleMode } from './AyniAccessibilityContext';

export interface AyniEditorProps {
  section: KokoUiSection;
  descripcion?: string;
  accessibleMode?: boolean;
}

export const AyniEditor: React.FC<AyniEditorProps> = ({
  section,
  descripcion,
  accessibleMode,
}) => {
  const isAccessible = useAyniAccessibleMode(accessibleMode);
  const resolvedDescripcion = descripcion?.trim() || undefined;
  const [activeTool, setActiveTool] = useState<'pincel' | 'mover' | 'borrador' | 'forma'>('pincel');
  const [layers, setLayers] = useState([
    { id: 1, name: 'Capa Humus Base', visible: true, opacity: 1.0 },
    { id: 2, name: 'Red Micelio 3D', visible: true, opacity: 0.85 },
    { id: 3, name: 'HUD Semántico', visible: true, opacity: 0.90 },
  ]);

  return (
    <div
      data-testid="ayni-editor"
      role="application"
      aria-label={resolvedDescripcion}
      className="flex flex-col gap-1.5 w-full"
    >
    <div
      className={`flex flex-col md:flex-row rounded-[var(--radius)] backdrop-blur-[var(--blur)] shadow-xl overflow-hidden text-[var(--text)] w-full font-['Nunito',sans-serif] min-h-[500px] ${
        isAccessible
          ? 'bg-white border-2 border-[#1D1D1B] contrast-125'
          : 'bg-white/70 border border-[var(--primary)]/40'
      }`}
    >
      {/* Panel de Herramientas Lateral (~hover:iluminar) */}
      <div className="w-full md:w-20 bg-black/5 border-r border-[var(--primary)]/20 p-3 flex md:flex-col items-center justify-between gap-3">
        <div className="flex md:flex-col items-center gap-2">
          <div className="w-10 h-10 rounded-xl bg-[var(--primary)] text-white flex items-center justify-center font-black mb-2 shadow-md">
            AE
          </div>
          {[
            { id: 'pincel', label: 'Pincel', icon: Brush },
            { id: 'mover', label: 'Mover', icon: Move },
            { id: 'forma', label: 'Forma', icon: Square },
            { id: 'borrador', label: 'Borrador', icon: Eraser },
          ].map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => setActiveTool(tool.id as any)}
                title={tool.label}
                className={`p-3 rounded-xl transition-all duration-200 hover:shadow-md hover:bg-white text-[var(--text)] ${
                  activeTool === tool.id
                    ? 'bg-[var(--primary)] text-white shadow-md'
                    : 'bg-white/40 border border-[var(--primary)]/15'
                }`}
              >
                <Icon className="w-5 h-5" />
              </button>
            );
          })}
        </div>
        <span className="text-[10px] font-mono font-bold text-[var(--primary)] rotate-0 md:-rotate-90">v3.0</span>
      </div>

      {/* Canvas Central */}
      <div className="flex-1 relative bg-gradient-to-br from-[#E3E0D2]/50 to-white/80 p-6 flex items-center justify-center overflow-hidden">
        <div className="absolute inset-4 rounded-2xl border-2 border-dashed border-[var(--primary)]/30 flex items-center justify-center bg-white/30 backdrop-blur-sm">
          <div className="text-center flex flex-col items-center gap-2">
            <Sparkles className="w-8 h-8 text-[var(--primary)] animate-pulse" />
            <span className="text-xs font-bold uppercase tracking-widest text-[var(--text)]/80">
              Canvas Activo • Herramienta: <span className="text-[var(--accent)] capitalize">{activeTool}</span>
            </span>
            <span className="text-[11px] font-mono text-[var(--text)]/60">
              Modo Neumorphic Glass • Arrastre para esculpir biomas
            </span>
          </div>
        </div>
      </div>

      {/* Panel de Capas Flotante (~flotante ~capa:10) */}
      <div className="w-full md:w-72 bg-white/80 backdrop-blur-md border-l border-[var(--primary)]/20 p-4 flex flex-col gap-4">
        <div className="flex items-center justify-between border-b border-[var(--primary)]/20 pb-2">
          <span className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-[var(--primary)]" />
            Panel de Capas (~capa:10)
          </span>
          <span className="text-[10px] font-mono bg-[var(--accent)]/15 text-[var(--accent)] px-2 py-0.5 rounded-full font-bold">
            Flotante
          </span>
        </div>

        <div className="flex flex-col gap-2.5">
          {layers.map((layer, idx) => (
            <div
              key={layer.id}
              className="px-3 py-2.5 rounded-xl bg-white/60 border border-[var(--primary)]/20 flex items-center justify-between text-xs shadow-sm"
            >
              <div className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={layer.visible}
                  onChange={() => {
                    const updated = [...layers];
                    updated[idx].visible = !updated[idx].visible;
                    setLayers(updated);
                  }}
                  className="rounded accent-[var(--primary)] cursor-pointer"
                />
                <span className={`font-semibold ${layer.visible ? 'text-[var(--text)]' : 'text-[var(--text)]/40 line-through'}`}>
                  {layer.name}
                </span>
              </div>
              <span className="font-mono text-[10px] text-[var(--primary)] font-bold">
                {Math.round(layer.opacity * 100)}%
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
      {isAccessible && resolvedDescripcion && (
        <p
          data-testid="ayni-component-descripcion"
          className="px-2 text-xs text-[#4A4A48] font-medium"
        >
          {resolvedDescripcion}
        </p>
      )}
    </div>
  );
};
