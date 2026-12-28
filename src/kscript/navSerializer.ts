// Serializador de KokoNavTree -> bloques `NODO:` en formato `.koko` v3.2.
// Preserva MANIFIESTO, INVARIANT, TOPOLOGICOS, RESIDUO, MODULOS y demás bloques originales.

import type { Manifiesto } from './ast';
import type { KokoNavTree, NavContent, NavNode } from './navAst';

function escapeKokoString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
}

function formatFloat(n: number): string {
  if (!Number.isFinite(n)) return '0.0';
  const rounded = Number(n.toFixed(4));
  return Number.isInteger(rounded) ? `${rounded}.0` : String(rounded);
}

function serializeNavContent(content: NavContent): string {
  switch (content.kind) {
    case 'Texto':
      return `Texto["${escapeKokoString(content.value)}"]`;
    case 'Residuo':
      return `Residuo["${escapeKokoString(content.id)}"]`;
    case 'Modulo':
      return `Modulo["${escapeKokoString(content.id)}"]`;
    case 'Vacio':
      return 'Vacio';
  }
}

/**
 * Serializa un `NavNode` individual a sintaxis plana `.koko` v3.2.
 */
export function serializeNavNodeToKoko(node: NavNode): string {
  const lines: string[] = [`NODO: ${node.id}`];

  if (node.padre && node.padre.trim().length > 0) {
    lines.push(`    Padre: ${node.padre}`);
  }

  lines.push(
    `    Posicion: [${formatFloat(node.posicion.x)}, ${formatFloat(node.posicion.y)}, ${formatFloat(node.posicion.zoom)}]`
  );

  if (node.icono !== undefined && node.icono !== '') {
    lines.push(`    Icono: "${escapeKokoString(node.icono)}"`);
  }

  if (node.descripcion !== undefined && node.descripcion !== '') {
    lines.push(`    Descripcion: "${escapeKokoString(node.descripcion)}"`);
  }

  if (node.contenido) {
    lines.push(`    Contenido: ${serializeNavContent(node.contenido)}`);
  }

  lines.push(`    Editable: ${node.editable ? 'true' : 'false'}`);
  lines.push(';');
  return lines.join('\n');
}

/**
 * Reemplaza los bloques `NODO:` de una fuente `.koko` preservando MANIFIESTO, INVARIANT,
 * RESIDUO, MODULOS, TOPOLOGICOS, RESONANCIA, PESOS, etc.
 */
export function serializeNavTreeIntoKokoSource(
  originalSource: string | null,
  tree: KokoNavTree,
  fallbackMeta?: {
    name?: string;
    manifiesto?: Manifiesto;
    invariants?: string[];
  }
): string {
  const serializedNodes = tree.nodes.map(serializeNavNodeToKoko).join('\n\n');

  if (!originalSource || !originalSource.trim()) {
    const rimaName = (fallbackMeta?.name || tree.root_node || 'FractalNavExport').replace(
      /[^A-Za-z0-9_]/g,
      '_'
    );
    const tipo = fallbackMeta?.manifiesto?.tipo ?? 'app';
    const desc = fallbackMeta?.manifiesto?.descripcion ?? 'Árbol de navegación fractal exportado';
    const icono = fallbackMeta?.manifiesto?.icono ?? 'map';
    const formato = fallbackMeta?.manifiesto?.formato ?? 'koko';
    const invariants =
      fallbackMeta?.invariants && fallbackMeta.invariants.length > 0
        ? fallbackMeta.invariants
        : ['INVARIANT: Etica >= 0.85;', 'INVARIANT: Incertidumbre <= 0.50;'];

    return [
      `RIMA: ${rimaName}`,
      '',
      'VERSION: "3.2.0-fractal-nav";',
      'AUTOR: "Kokomari Studio";',
      '',
      `MANIFIESTO: Tipo["${escapeKokoString(tipo)}"] | Descripcion["${escapeKokoString(desc)}"] | Icono["${escapeKokoString(icono)}"] | Formato["${escapeKokoString(formato)}"];`,
      '',
      ...invariants,
      '',
      'FRECUENCIAS: 0.174 | 0.285 | 0.396 | 0.417 | 0.432 | 0.528 | 0.639 | 0.741 | 0.852 | 0.963;',
      '',
      serializedNodes,
      '',
      'RESONANCIA: Vector[0.3500, 0.2500, 0.4500, 0.2000, 0.9600, 0.4000, 0.5280, 0.0800];',
      '',
      'PESOS: Topologicos[0.40] | Causales[0.20] | Resonancia[0.40] | Interferencia[0.00];',
      '',
    ].join('\n');
  }

  // Remover todos los bloques NODO: ... ; (soportando saltos de línea y strings con ';')
  const nodoBlockRegex = /(?:^|\r?\n)[ \t]*NODO\s*:(?:[^;"]|"(?:\\.|[^"\\])*")*;/gi;
  let insertionIndex: number | null = null;
  const cleaned = originalSource.replace(nodoBlockRegex, (_match, offset: number) => {
    if (insertionIndex === null) insertionIndex = offset;
    return '\n';
  });

  if (insertionIndex !== null) {
    const before = originalSource.slice(0, insertionIndex).trimEnd();
    const after = originalSource
      .slice(insertionIndex)
      .replace(nodoBlockRegex, '')
      .replace(/^\s+/, '');

    const parts = [before, serializedNodes, after].filter((p) => p.length > 0);
    return `${parts.join('\n\n')}\n`;
  }

  // Si el archivo original aún no tenía bloques NODO:, insertar antes de RESONANCIA/PESOS o al final
  const tailMatch = cleaned.match(/\n[ \t]*(?:RESONANCIA|PESOS)\s*:/i);
  if (tailMatch && tailMatch.index !== undefined) {
    const before = cleaned.slice(0, tailMatch.index).trimEnd();
    const after = cleaned.slice(tailMatch.index).trimStart();
    return `${before}\n\n${serializedNodes}\n\n${after}\n`;
  }

  return `${cleaned.trimEnd()}\n\n${serializedNodes}\n`;
}

export function exportEditedNavFilename(originalName?: string): string {
  const base = (originalName ?? 'fractal_tree')
    .replace(/\.koko$/i, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${base || 'fractal_tree'}_edited.koko`;
}
