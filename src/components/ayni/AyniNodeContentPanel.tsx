import React from 'react';
import { X, FileText, Image as ImageIcon, Music, Box, Cpu, ExternalLink } from 'lucide-react';
import type { NavNode } from '../../kscript/navAst';
import type { KokoTheme } from '../../kscript/uiAst';
import { AyniContentRenderer } from './AyniContentRenderer';

export interface AyniNodeContentPanelProps {
  node: NavNode | null;
  theme?: KokoTheme;
  residuoUrl?: string | null;
  residuoKind?: 'image' | 'audio' | '3d' | null;
  residuoCaption?: string | null;
  accessibilityMode?: boolean;
  onClose?: () => void;
  onViewResiduoOnCanvas?: () => void;
  onActivateModulo?: (moduleId: string) => void;
}

export interface ResolvedNodeResiduo {
  url: string;
  kind: 'image' | 'audio' | '3d';
  caption?: string;
}

export function resolveResiduoForNavNode(
  node: NavNode,
  available: {
    image?: string | null;
    audio?: string | null;
    model3d?: string | null;
    caption?: string | null;
  }
): ResolvedNodeResiduo | null {
  if (node.contenido?.kind !== 'Residuo') return null;
  const idLower = node.contenido.id.toLowerCase();
  if (/(3d|glb|gltf|obj|modelo)/.test(idLower) && available.model3d) {
    return { url: available.model3d, kind: '3d', caption: available.caption ?? node.descripcion };
  }
  if (/(audio|wav|ogg|mp3|opus|aac|sonido)/.test(idLower) && available.audio) {
    return { url: available.audio, kind: 'audio', caption: available.caption ?? node.descripcion };
  }
  if (/(img|imagen|image|mapa|png|webp|avif|jpg|jpeg|foto)/.test(idLower) && available.image) {
    return { url: available.image, kind: 'image', caption: available.caption ?? node.descripcion };
  }
  if (available.model3d) {
    return { url: available.model3d, kind: '3d', caption: available.caption ?? node.descripcion };
  }
  if (available.audio) {
    return { url: available.audio, kind: 'audio', caption: available.caption ?? node.descripcion };
  }
  if (available.image) {
    return { url: available.image, kind: 'image', caption: available.caption ?? node.descripcion };
  }
  return null;
}

function formatNodeTitle(id: string): string {
  return id.replace(/_/g, ' ').trim();
}

export const AyniNodeContentPanel: React.FC<AyniNodeContentPanelProps> = ({
  node,
  theme,
  residuoUrl,
  residuoKind,
  residuoCaption,
  accessibilityMode = false,
  onClose,
  onViewResiduoOnCanvas,
  onActivateModulo,
}) => {
  if (!node) return null;

  const accent = theme?.accent ?? '#e94e5a';
  const primary = theme?.primary ?? '#af9aca';
  const contenido = node.contenido;

  return (
    <section
      data-testid="ayni-node-content-panel"
      role="region"
      aria-label={`Contenido del nodo ${node.id}`}
      style={{ borderColor: accessibilityMode ? '#1D1D1B' : accent }}
      className="bg-white/90 backdrop-blur-md rounded-2xl p-4 border-2 shadow-sm flex flex-col gap-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            style={{ backgroundColor: `${primary}33` }}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-lg shrink-0"
            aria-hidden="true"
          >
            {node.icono?.trim() || '◉'}
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-[#1D1D1B] truncate">
              {formatNodeTitle(node.id)}
            </h3>
            <p className="text-[10px] font-mono text-[#1D1D1B]/60 truncate">
              {node.id}
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            data-testid="ayni-node-content-close"
            aria-label="Cerrar panel de nodo"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#1D1D1B]/10 text-[#1D1D1B]/70 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {node.descripcion && (
        <p
          data-testid="node-content-descripcion"
          className={`text-xs leading-relaxed ${
            accessibilityMode ? 'text-[#000000] font-semibold' : 'text-[#1D1D1B]/80'
          }`}
        >
          {node.descripcion}
        </p>
      )}

      {contenido?.kind === 'Texto' && (
        <div
          data-testid="node-content-texto"
          className="rounded-xl bg-[#E3E0D2]/50 border border-[#af9aca]/30 p-3 space-y-1.5"
        >
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#1D1D1B]/70">
            <FileText className="w-3.5 h-3.5" />
            Texto
          </div>
          <p className="text-xs leading-relaxed text-[#1D1D1B] whitespace-pre-wrap">
            {contenido.value}
          </p>
        </div>
      )}

      {contenido?.kind === 'Residuo' && (
        <div
          data-testid="node-content-residuo"
          className="rounded-xl bg-[#E3E0D2]/50 border border-[#af9aca]/30 p-3 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#1D1D1B]/70">
              {residuoKind === 'audio' ? (
                <Music className="w-3.5 h-3.5" />
              ) : residuoKind === '3d' ? (
                <Box className="w-3.5 h-3.5" />
              ) : (
                <ImageIcon className="w-3.5 h-3.5" />
              )}
              Residuo: {contenido.id}
            </div>
            {onViewResiduoOnCanvas && residuoUrl && (
              <button
                type="button"
                data-testid="node-content-view-residuo"
                onClick={onViewResiduoOnCanvas}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-[#1D1D1B] text-white hover:bg-black transition-colors"
              >
                <ExternalLink className="w-3 h-3" />
                Ver en canvas
              </button>
            )}
          </div>

          {residuoUrl && residuoKind === 'image' && (
            <AyniContentRenderer
              src={residuoUrl}
              caption={residuoCaption ?? node.descripcion ?? contenido.id}
              accessibleMode={accessibilityMode}
            />
          )}

          {residuoUrl && residuoKind === 'audio' && (
            <audio controls src={residuoUrl} className="w-full h-9" />
          )}

          {residuoUrl && residuoKind === '3d' && (
            <div className="text-xs font-semibold text-[#1D1D1B]/80">
              Modelo 3D listo para visualizar en el canvas central.
            </div>
          )}

          {!residuoUrl && (
            <div className="text-xs text-[#1D1D1B]/60">
              Referencia de residuo declarada: <span className="font-mono font-bold">{contenido.id}</span>
            </div>
          )}
        </div>
      )}

      {contenido?.kind === 'Modulo' && (
        <div
          data-testid="node-content-modulo"
          className="rounded-xl bg-[#E3E0D2]/50 border border-[#af9aca]/30 p-3 flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Cpu className="w-4 h-4 text-[#e94e5a] shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-widest text-[#1D1D1B]/65">
                Módulo vinculado
              </div>
              <div className="text-xs font-mono font-bold text-[#1D1D1B] truncate">
                {contenido.id}
              </div>
            </div>
          </div>
          {onActivateModulo && (
            <button
              type="button"
              data-testid="node-content-activate-modulo"
              onClick={() => onActivateModulo(contenido.id)}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#af9aca] text-[#1D1D1B] hover:bg-[#a18bc0] transition-colors shrink-0"
            >
              Activar
            </button>
          )}
        </div>
      )}

      {(!contenido || contenido.kind === 'Vacio') && (
        <div className="text-xs italic text-[#1D1D1B]/55">
          Sin contenido asociado.
        </div>
      )}
    </section>
  );
};
