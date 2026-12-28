import React, { useEffect, useState } from 'react';
import { Pencil, Save, X } from 'lucide-react';
import type { KokoNavTree, NavContent, NavNode } from '../../kscript/navAst';
import type { KokoTheme } from '../../kscript/uiAst';

export interface NavNodeEditorDraft {
  icono: string;
  descripcion: string;
  x: string;
  y: string;
  zoom: string;
  contentKind: 'None' | NavContent['kind'];
  contentValue: string;
}

export interface AyniNodeEditorProps {
  node: NavNode | null;
  theme?: KokoTheme;
  accessibilityMode?: boolean;
  onSave: (updatedNode: NavNode) => void;
  onCancel: () => void;
}

export function canEditNavNode(node: NavNode | null | undefined): boolean {
  return Boolean(node && node.editable === true);
}

export function createDraftFromNavNode(node: NavNode): NavNodeEditorDraft {
  const contentKind: NavNodeEditorDraft['contentKind'] = node.contenido
    ? node.contenido.kind
    : 'None';
  const contentValue =
    node.contenido?.kind === 'Texto'
      ? node.contenido.value
      : node.contenido?.kind === 'Residuo' || node.contenido?.kind === 'Modulo'
        ? node.contenido.id
        : '';

  return {
    icono: node.icono ?? '',
    descripcion: node.descripcion ?? '',
    x: String(node.posicion.x),
    y: String(node.posicion.y),
    zoom: String(node.posicion.zoom),
    contentKind,
    contentValue,
  };
}

export function buildEditedNavNode(original: NavNode, draft: NavNodeEditorDraft): NavNode {
  const parsedX = Number(draft.x);
  const parsedY = Number(draft.y);
  const parsedZoom = Number(draft.zoom);

  let contenido: NavContent | undefined;
  switch (draft.contentKind) {
    case 'Texto':
      contenido = { kind: 'Texto', value: draft.contentValue };
      break;
    case 'Residuo':
      contenido = { kind: 'Residuo', id: draft.contentValue.trim() };
      break;
    case 'Modulo':
      contenido = { kind: 'Modulo', id: draft.contentValue.trim() };
      break;
    case 'Vacio':
      contenido = { kind: 'Vacio' };
      break;
    default:
      contenido = undefined;
  }

  return {
    ...original,
    posicion: {
      x: Number.isFinite(parsedX) ? parsedX : original.posicion.x,
      y: Number.isFinite(parsedY) ? parsedY : original.posicion.y,
      zoom: Number.isFinite(parsedZoom) ? parsedZoom : original.posicion.zoom,
    },
    ...(draft.icono.trim() ? { icono: draft.icono } : { icono: undefined }),
    ...(draft.descripcion.trim() ? { descripcion: draft.descripcion } : { descripcion: undefined }),
    ...(contenido ? { contenido } : { contenido: undefined }),
    hijos: [...original.hijos],
  };
}

export function updateNavNodeInTree(tree: KokoNavTree, updatedNode: NavNode): KokoNavTree {
  return {
    ...tree,
    nodes: tree.nodes.map((n) => (n.id === updatedNode.id ? updatedNode : n)),
  };
}

export const AyniNodeEditor: React.FC<AyniNodeEditorProps> = ({
  node,
  theme,
  accessibilityMode = false,
  onSave,
  onCancel,
}) => {
  const [draft, setDraft] = useState<NavNodeEditorDraft | null>(() =>
    node ? createDraftFromNavNode(node) : null
  );

  useEffect(() => {
    setDraft(node ? createDraftFromNavNode(node) : null);
  }, [node]);

  if (!node || !node.editable || !draft) {
    return null;
  }

  const accent = theme?.accent ?? '#e94e5a';
  const primary = theme?.primary ?? '#af9aca';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(buildEditedNavNode(node, draft));
  };

  return (
    <div
      data-testid="ayni-node-editor"
      role="dialog"
      aria-modal="false"
      aria-label={`Editar nodo ${node.id}`}
      style={{ borderColor: accessibilityMode ? '#1D1D1B' : accent }}
      className="bg-white/95 backdrop-blur-md rounded-2xl p-4 border-2 shadow-lg flex flex-col gap-3"
    >
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#af9aca]/25">
        <div className="flex items-center gap-2 min-w-0">
          <span
            style={{ backgroundColor: `${primary}33` }}
            className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
          >
            <Pencil className="w-4 h-4 text-[#1D1D1B]" strokeWidth={2.25} />
          </span>
          <div className="min-w-0">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#1D1D1B]">
              Editar nodo
            </h3>
            <p className="text-[11px] font-mono text-[#1D1D1B]/65 truncate">{node.id}</p>
          </div>
        </div>
        <button
          type="button"
          data-testid="ayni-node-editor-cancel-top"
          aria-label="Cerrar editor de nodo"
          onClick={onCancel}
          className="p-1.5 rounded-lg hover:bg-[#1D1D1B]/10 text-[#1D1D1B]/70 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-[11px] font-bold uppercase tracking-wider text-[#1D1D1B]/80">
          Icono
          <input
            type="text"
            data-testid="ayni-node-editor-icono"
            value={draft.icono}
            onChange={(e) => setDraft({ ...draft, icono: e.target.value })}
            placeholder="🏛️ o ruta de ícono"
            className="rounded-xl border border-[#af9aca]/50 bg-[#E3E0D2]/30 px-3 py-1.5 text-sm font-medium text-[#1D1D1B] normal-case tracking-normal focus:outline-none focus:ring-2 focus:ring-[#af9aca]"
          />
        </label>

        <label className="flex flex-col gap-1 text-[11px] font-bold uppercase tracking-wider text-[#1D1D1B]/80">
          Descripción
          <textarea
            data-testid="ayni-node-editor-descripcion"
            rows={2}
            value={draft.descripcion}
            onChange={(e) => setDraft({ ...draft, descripcion: e.target.value })}
            placeholder="Descripción accesible del nodo"
            className="rounded-xl border border-[#af9aca]/50 bg-[#E3E0D2]/30 px-3 py-1.5 text-xs font-medium text-[#1D1D1B] normal-case tracking-normal resize-y focus:outline-none focus:ring-2 focus:ring-[#af9aca]"
          />
        </label>

        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#1D1D1B]/80">
            Posición
          </span>
          <div className="grid grid-cols-3 gap-2">
            <label className="flex flex-col gap-0.5 text-[10px] font-mono text-[#1D1D1B]/70">
              X
              <input
                type="number"
                step="0.05"
                data-testid="ayni-node-editor-pos-x"
                value={draft.x}
                onChange={(e) => setDraft({ ...draft, x: e.target.value })}
                className="rounded-lg border border-[#af9aca]/50 bg-[#E3E0D2]/30 px-2 py-1 text-xs font-mono text-[#1D1D1B] focus:outline-none focus:ring-2 focus:ring-[#af9aca]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10px] font-mono text-[#1D1D1B]/70">
              Y
              <input
                type="number"
                step="0.05"
                data-testid="ayni-node-editor-pos-y"
                value={draft.y}
                onChange={(e) => setDraft({ ...draft, y: e.target.value })}
                className="rounded-lg border border-[#af9aca]/50 bg-[#E3E0D2]/30 px-2 py-1 text-xs font-mono text-[#1D1D1B] focus:outline-none focus:ring-2 focus:ring-[#af9aca]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10px] font-mono text-[#1D1D1B]/70">
              Zoom
              <input
                type="number"
                step="0.1"
                data-testid="ayni-node-editor-pos-zoom"
                value={draft.zoom}
                onChange={(e) => setDraft({ ...draft, zoom: e.target.value })}
                className="rounded-lg border border-[#af9aca]/50 bg-[#E3E0D2]/30 px-2 py-1 text-xs font-mono text-[#1D1D1B] focus:outline-none focus:ring-2 focus:ring-[#af9aca]"
              />
            </label>
          </div>
        </div>

        <label className="flex flex-col gap-1 text-[11px] font-bold uppercase tracking-wider text-[#1D1D1B]/80">
          Contenido
          <select
            data-testid="ayni-node-editor-content-kind"
            value={draft.contentKind}
            onChange={(e) =>
              setDraft({
                ...draft,
                contentKind: e.target.value as NavNodeEditorDraft['contentKind'],
              })
            }
            className="rounded-xl border border-[#af9aca]/50 bg-[#E3E0D2]/30 px-3 py-1.5 text-xs font-semibold text-[#1D1D1B] normal-case tracking-normal focus:outline-none focus:ring-2 focus:ring-[#af9aca]"
          >
            <option value="Texto">Texto</option>
            <option value="Residuo">Residuo</option>
            <option value="Modulo">Modulo</option>
            <option value="Vacio">Vacio</option>
            <option value="None">Sin contenido</option>
          </select>
        </label>

        {draft.contentKind === 'Texto' && (
          <textarea
            data-testid="ayni-node-editor-content-value"
            rows={3}
            value={draft.contentValue}
            onChange={(e) => setDraft({ ...draft, contentValue: e.target.value })}
            placeholder="Texto del nodo..."
            className="rounded-xl border border-[#af9aca]/50 bg-[#E3E0D2]/30 px-3 py-1.5 text-xs font-medium text-[#1D1D1B] resize-y focus:outline-none focus:ring-2 focus:ring-[#af9aca]"
          />
        )}

        {(draft.contentKind === 'Residuo' || draft.contentKind === 'Modulo') && (
          <input
            type="text"
            data-testid="ayni-node-editor-content-value"
            value={draft.contentValue}
            onChange={(e) => setDraft({ ...draft, contentValue: e.target.value })}
            placeholder={draft.contentKind === 'Residuo' ? 'ID del residuo' : 'Nombre del módulo'}
            className="rounded-xl border border-[#af9aca]/50 bg-[#E3E0D2]/30 px-3 py-1.5 text-xs font-mono text-[#1D1D1B] focus:outline-none focus:ring-2 focus:ring-[#af9aca]"
          />
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            data-testid="ayni-node-editor-cancel"
            onClick={onCancel}
            className="px-3 py-1.5 rounded-xl text-xs font-bold border border-[#af9aca]/40 bg-white hover:bg-[#E3E0D2]/60 text-[#1D1D1B] transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            data-testid="ayni-node-editor-save"
            style={{ backgroundColor: accent }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold text-white hover:opacity-90 shadow-sm transition-opacity"
          >
            <Save className="w-3.5 h-3.5" />
            Guardar
          </button>
        </div>
      </form>
    </div>
  );
};
