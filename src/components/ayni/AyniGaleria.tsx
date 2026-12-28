import React, { useState } from 'react';
import { Image as ImageIcon, X, ZoomIn, Sparkles } from 'lucide-react';
import type { KokoUiSection } from '../../kscript/uiAst';

import { useAyniAccessibleMode } from './AyniAccessibilityContext';

export interface AyniGaleriaProps {
  section: KokoUiSection;
  descripcion?: string;
  accessibleMode?: boolean;
}

export const AyniGaleria: React.FC<AyniGaleriaProps> = ({
  section,
  descripcion,
  accessibleMode,
}) => {
  const isAccessible = useAyniAccessibleMode(accessibleMode);
  const resolvedDescripcion = descripcion?.trim() || undefined;
  const [selectedImage, setSelectedImage] = useState<string | null>(null);

  const images = [
    { id: 1, title: 'Biotopía Cósmica', url: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=800&auto=format&fit=crop&q=80', desc: 'Paisaje bioluminiscente con circuitos de humus.' },
    { id: 2, title: 'Red Neural Silvestre', url: 'https://images.unsplash.com/photo-1634017839464-5c339ebe3cb4?w=800&auto=format&fit=crop&q=80', desc: 'Simbiosis entre micelio y fibra óptica cuántica.' },
    { id: 3, title: 'Cristal Amatista', url: 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=800&auto=format&fit=crop&q=80', desc: 'Geometría sagrada y resonancia armónica.' },
    { id: 4, title: 'Agua Pura de Manantial', url: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=800&auto=format&fit=crop&q=80', desc: 'Ecosistema de impacto cero y soberanía hídrica.' },
    { id: 5, title: 'Arquitectura Biónica', url: 'https://images.unsplash.com/photo-1518770660439-4636190af475?w=800&auto=format&fit=crop&q=80', desc: 'Estructuras vivas autorreparables.' },
    { id: 6, title: 'Pulso Galáctico', url: 'https://images.unsplash.com/photo-1506703719100-a0f3a48c0f86?w=800&auto=format&fit=crop&q=80', desc: 'Cartografía estelar y frecuencias solfeggio.' },
  ];

  return (
    <div
      data-testid="ayni-galeria"
      role="region"
      aria-label={resolvedDescripcion}
      className="flex flex-col gap-1.5 w-full"
    >
    <div
      className={`flex flex-col rounded-[var(--radius)] backdrop-blur-[var(--blur)] shadow-xl p-6 text-[var(--text)] w-full font-['Nunito',sans-serif] ${
        isAccessible
          ? 'bg-white border-2 border-[#1D1D1B] contrast-125'
          : 'bg-white/70 border border-[var(--primary)]/40'
      }`}
    >
      <div className="flex items-center justify-between border-b border-[var(--primary)]/20 pb-4 mb-6">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[var(--primary)]/20 flex items-center justify-center">
            <ImageIcon className="w-4 h-4 text-[var(--primary)]" />
          </div>
          <div>
            <h2 className="text-base font-extrabold tracking-tight">Galería Semántica Ayni</h2>
            <p className="text-xs text-[var(--text)]/70">Archivo visual de expediciones y biomas</p>
          </div>
        </div>
        <span className="px-3 py-1 rounded-full text-xs font-bold bg-[var(--primary)]/15 text-[var(--primary)]">
          {images.length} Registros
        </span>
      </div>

      {/* Grid de Imágenes */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
        {images.map((img) => (
          <div
            key={img.id}
            onClick={() => setSelectedImage(img.url)}
            className="group relative rounded-2xl overflow-hidden aspect-video bg-black/10 border border-[var(--primary)]/30 shadow-sm cursor-pointer transition-transform hover:scale-[1.02]"
          >
            <img
              src={img.url}
              alt={img.title}
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-end p-4 text-white">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold tracking-wide">{img.title}</span>
                <ZoomIn className="w-4 h-4 text-[var(--accent)]" />
              </div>
              <p className="text-[11px] text-white/80 line-clamp-1">{img.desc}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Lightbox Modal */}
      {selectedImage && (
        <div
          onClick={() => setSelectedImage(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div className="relative max-w-4xl max-h-[90vh] overflow-hidden rounded-3xl shadow-2xl border border-white/20">
            <button
              type="button"
              onClick={() => setSelectedImage(null)}
              className="absolute top-4 right-4 z-10 p-2 rounded-full bg-black/60 text-white hover:bg-black/90 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
            <img src={selectedImage} alt="Vista Ampliada" className="max-w-full max-h-[85vh] object-contain" />
          </div>
        </div>
      )}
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
