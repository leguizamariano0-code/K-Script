import React, { useState } from 'react';
import { Play, Pause, SkipForward, SkipBack, Volume2, Music, Disc, ListMusic, Radio, Heart } from 'lucide-react';
import type { KokoUiSection } from '../../kscript/uiAst';

import { useAyniAccessibleMode } from './AyniAccessibilityContext';

export interface AyniReproductorProps {
  section: KokoUiSection;
  descripcion?: string;
  accessibleMode?: boolean;
}

export const AyniReproductor: React.FC<AyniReproductorProps> = ({
  section,
  descripcion,
  accessibleMode,
}) => {
  const isAccessible = useAyniAccessibleMode(accessibleMode);
  const resolvedDescripcion = descripcion?.trim() || undefined;
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeTab, setActiveTab] = useState<'canciones' | 'albumes' | 'playlists' | 'generos'>('canciones');
  const [currentTime, setCurrentTime] = useState(42);
  const totalDuration = 215; // 3:35

  const formatTime = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
  };

  const tracks = [
    { id: 1, title: 'Frecuencia Amatista (528 Hz)', artist: 'Kori Biotic', duration: '3:35', album: 'Sinfonía Cuántica' },
    { id: 2, title: 'Pulso de Silicio y Humus', artist: 'Mariano Leguiza', duration: '4:12', album: 'Sinfonía Cuántica' },
    { id: 3, title: 'Resonancia Cósmica', artist: 'Ayni Collective', duration: '2:58', album: 'Evolución' },
    { id: 4, title: 'Oasis de Sombra y Luz', artist: 'Kori AI', duration: '5:01', album: 'Evolución' },
  ];

  return (
    <div
      data-testid="ayni-reproductor"
      role="region"
      aria-label={resolvedDescripcion}
      className="flex flex-col gap-1.5 w-full"
    >
    <div
      className={`flex flex-col md:flex-row rounded-[var(--radius)] backdrop-blur-[var(--blur)] shadow-xl overflow-hidden text-[var(--text)] w-full font-['Nunito',sans-serif] ${
        isAccessible
          ? 'bg-white border-2 border-[#1D1D1B] contrast-125'
          : 'bg-white/70 border border-[var(--primary)]/40'
      }`}
    >
      {/* Sidebar de Navegación */}
      <div className="w-full md:w-56 bg-black/5 border-r border-[var(--primary)]/20 p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2 px-2 py-1 mb-2">
          <Disc className="w-5 h-5 text-[var(--accent)] animate-spin" style={{ animationDuration: isPlaying ? '6s' : '20s' }} />
          <span className="text-xs font-extrabold uppercase tracking-widest">Ayni Audio</span>
        </div>

        {(['canciones', 'albumes', 'playlists', 'generos'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all text-left ${
              activeTab === tab
                ? 'bg-[var(--primary)] text-white shadow-md'
                : 'hover:bg-white/60 text-[var(--text)]/80'
            }`}
          >
            {tab === 'canciones' && <Music className="w-4 h-4" />}
            {tab === 'albumes' && <Disc className="w-4 h-4" />}
            {tab === 'playlists' && <ListMusic className="w-4 h-4" />}
            {tab === 'generos' && <Radio className="w-4 h-4" />}
            <span className="capitalize">{tab}</span>
          </button>
        ))}
      </div>

      {/* Contenido Principal / Carátula y Reproductor */}
      <div className="flex-1 p-6 flex flex-col justify-between gap-6">
        <div className="flex flex-col md:flex-row items-center gap-6">
          {/* Carátula del Álbum */}
          <div className="w-36 h-36 md:w-44 md:h-44 rounded-2xl bg-gradient-to-br from-[var(--primary)] to-[var(--accent)] shadow-lg flex items-center justify-center text-white relative group overflow-hidden shrink-0">
            <Disc className="w-20 h-20 opacity-80" />
            <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
              <span className="text-[11px] font-bold uppercase tracking-wider text-white">Sinfonía 528Hz</span>
            </div>
          </div>

          <div className="flex flex-col gap-2 text-center md:text-left flex-1">
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-[var(--primary)]">
              Reproduciendo • {activeTab}
            </span>
            <h2 className="text-xl font-black text-[var(--text)]">Frecuencia Amatista (528 Hz)</h2>
            <p className="text-xs text-[var(--text)]/70 font-semibold">Kori Biotic • Álbum Sinfonía Cuántica</p>
            <div className="flex items-center justify-center md:justify-start gap-3 mt-2">
              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-[var(--primary)]/15 text-[var(--primary)]">
                Lossless 24-bit/96kHz
              </span>
              <Heart className="w-4 h-4 text-[var(--accent)] cursor-pointer hover:scale-110 transition-transform" />
            </div>
          </div>
        </div>

        {/* Controles de Reproducción y Progreso */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs font-mono font-bold text-[var(--text)]/70">
            <span>{formatTime(currentTime)}</span>
            <span>{formatTime(totalDuration)}</span>
          </div>
          <div
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const pos = (e.clientX - rect.left) / rect.width;
              setCurrentTime(Math.round(pos * totalDuration));
            }}
            className="w-full h-2 rounded-full bg-black/10 cursor-pointer overflow-hidden relative"
          >
            <div
              className="h-full bg-[var(--accent)] rounded-full transition-all"
              style={{ width: `${(currentTime / totalDuration) * 100}%` }}
            />
          </div>

          <div className="flex items-center justify-center gap-6 mt-2">
            <button
              type="button"
              className="p-2 rounded-xl hover:bg-black/10 text-[var(--text)] transition-colors"
              onClick={() => setCurrentTime(Math.max(0, currentTime - 10))}
            >
              <SkipBack className="w-5 h-5" />
            </button>
            <button
              type="button"
              data-testid="play-pause-button"
              onClick={() => setIsPlaying(!isPlaying)}
              style={{ backgroundColor: 'var(--primary)' }}
              className="w-12 h-12 rounded-full text-white flex items-center justify-center shadow-md hover:scale-105 transition-transform"
            >
              {isPlaying ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6 ml-0.5" />}
            </button>
            <button
              type="button"
              className="p-2 rounded-xl hover:bg-black/10 text-[var(--text)] transition-colors"
              onClick={() => setCurrentTime(Math.min(totalDuration, currentTime + 10))}
            >
              <SkipForward className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Lista de Canciones */}
        <div className="border-t border-[var(--primary)]/20 pt-4">
          <div className="text-xs font-bold uppercase tracking-wider mb-3 text-[var(--text)]/80">
            Cola de Reproducción
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {tracks.map((t, idx) => (
              <div
                key={t.id}
                className="px-3 py-2 rounded-xl bg-white/40 hover:bg-white/80 border border-[var(--primary)]/15 flex items-center justify-between text-xs cursor-pointer transition-colors"
              >
                <div className="flex items-center gap-2 truncate">
                  <span className="font-mono text-[var(--primary)] font-bold">{idx + 1}</span>
                  <span className="font-semibold truncate">{t.title}</span>
                </div>
                <span className="font-mono text-[var(--text)]/60 text-[11px]">{t.duration}</span>
              </div>
            ))}
          </div>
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
