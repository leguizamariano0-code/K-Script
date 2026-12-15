import React, { useRef, useEffect, useState } from 'react';
import type { KokoUiSection } from '../../kscript/uiAst';

export interface AyniLienzoProps {
  section: KokoUiSection;
}

export const AyniLienzo: React.FC<AyniLienzoProps> = ({ section }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = '#af9aca';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, []);

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement>) => {
    setIsDrawing(true);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.beginPath();
    ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
    ctx.stroke();
  };

  const stopDrawing = () => {
    setIsDrawing(false);
  };

  return (
    <div
      data-testid="ayni-lienzo"
      className="flex flex-col rounded-[var(--radius)] bg-white/70 backdrop-blur-[var(--blur)] border border-[var(--primary)]/40 shadow-xl overflow-hidden text-[var(--text)] w-full font-['Nunito',sans-serif] p-4"
    >
      <div className="flex items-center justify-between mb-3 px-2">
        <span className="text-xs font-bold uppercase tracking-wider text-[var(--primary)]">
          Lienzo Puro • {section.name}
        </span>
        <button
          type="button"
          onClick={() => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            ctx.clearRect(0, 0, canvas.width, canvas.height);
          }}
          className="px-3 py-1 rounded-lg text-[11px] font-bold bg-[var(--primary)]/15 text-[var(--primary)] hover:bg-[var(--primary)]/25 transition-colors"
        >
          Limpiar Lienzo
        </button>
      </div>

      <div className="w-full h-80 rounded-2xl bg-white border border-[var(--primary)]/20 overflow-hidden shadow-inner cursor-crosshair">
        <canvas
          ref={canvasRef}
          width={800}
          height={400}
          onMouseDown={startDrawing}
          onMouseMove={draw}
          onMouseUp={stopDrawing}
          onMouseLeave={stopDrawing}
          className="w-full h-full object-contain"
        />
      </div>
    </div>
  );
};
