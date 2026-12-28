// Módulo `navAst`: Árbol de Sintaxis Abstracta para Navegación Fractal (v3.2.a).
// Espejo fiel de `korivm/src/kscript/nav_ast.rs`.

export interface NavPosition {
  x: number;
  y: number;
  zoom: number;
}

export type NavContent =
  | { kind: 'Texto'; value: string }
  | { kind: 'Residuo'; id: string }
  | { kind: 'Modulo'; id: string }
  | { kind: 'Vacio' };

export interface NavNode {
  id: string;
  padre?: string;
  posicion: NavPosition;
  icono?: string;
  descripcion?: string;
  contenido?: NavContent;
  hijos: string[];
  editable: boolean;
}

export interface KokoNavTree {
  nodes: NavNode[];
  root_node?: string;
}

export function createDefaultNavPosition(): NavPosition {
  return { x: 0.0, y: 0.0, zoom: 0.0 };
}

export function createEmptyNavNode(id: string): NavNode {
  return {
    id,
    posicion: createDefaultNavPosition(),
    hijos: [],
    editable: true,
  };
}

export function cloneNavNode(node: NavNode): NavNode {
  return {
    id: node.id,
    ...(node.padre !== undefined ? { padre: node.padre } : {}),
    posicion: { ...node.posicion },
    ...(node.icono !== undefined ? { icono: node.icono } : {}),
    ...(node.descripcion !== undefined ? { descripcion: node.descripcion } : {}),
    ...(node.contenido !== undefined
      ? {
          contenido:
            node.contenido.kind === 'Vacio'
              ? { kind: 'Vacio' }
              : { ...node.contenido },
        }
      : {}),
    hijos: [...node.hijos],
    editable: node.editable,
  };
}
