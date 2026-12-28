import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KokoNavTree, NavNode } from '../../kscript/navAst';
import type { KokoTheme } from '../../kscript/uiAst';
import { useAyniAccessibleMode } from './AyniAccessibilityContext';
import { AyniNavControls } from './AyniNavControls';
import { AyniNavTooltip } from './AyniNavTooltip';

export const MIN_NAV_ZOOM = 0.3;
export const MAX_NAV_ZOOM = 5.0;
export const DEFAULT_NAV_ZOOM = 1.0;

export interface AyniFractalNavProps {
  navTree: KokoNavTree | null;
  theme?: KokoTheme;
  accessibilityMode?: boolean;
  onNodeClick?: (nodeId: string) => void;
  /** Doble click en nodo editable (v3.2.d): solo se dispara si `node.editable === true`. */
  onNodeDoubleClick?: (nodeId: string) => void;
  /** Nivel de zoom controlado opcional (si se omite, usa estado interno con default 1.0). */
  currentZoom?: number;
  /** Zoom inicial cuando el componente controla su propio estado (default 1.0). */
  initialZoom?: number;
  /** Nombre del archivo .koko para persistir zoom en localStorage (`ayni-nav-zoom-{kokoName}`). */
  kokoName?: string;
  /** Callback opcional cuando cambia el nodo seleccionado. */
  onSelectedNodeChange?: (nodeId: string | null) => void;
  /** Nodo inicialmente seleccionado (útil en SSR/tests). */
  initialSelectedNodeId?: string | null;
  /** Nodo inicialmente enfocado (útil en SSR/tests). */
  initialFocusedNodeId?: string | null;
  className?: string;
}

export interface ComputedNavNode {
  node: NavNode;
  x: number;
  y: number;
  depth: number;
}

export interface ComputedNavEdge {
  fromId: string;
  toId: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface FractalNavLayout {
  rootId: string;
  nodes: ComputedNavNode[];
  edges: ComputedNavEdge[];
  viewBox: {
    minX: number;
    minY: number;
    width: number;
    height: number;
  };
}

export interface NavHierarchyMaps {
  rootId: string;
  nodeMap: Map<string, NavNode>;
  childrenMap: Map<string, string[]>;
  parentMap: Map<string, string | undefined>;
  depthMap: Map<string, number>;
  bfsOrder: string[];
}

export interface NavKeyActionResult {
  focusedNodeId: string | null;
  selectedNodeId: string | null;
  activateNodeId: string | null;
  handled: boolean;
  requiredMinZoom?: number;
}

const LEVEL_RADII = [0, 150, 100, 70] as const;

function getRadiusForDepth(depth: number): number {
  if (depth <= 0) return 0;
  if (depth < LEVEL_RADII.length) return LEVEL_RADII[depth];
  return Math.max(40, Math.round(70 * Math.pow(0.75, depth - 3)));
}

function getThemeColors(theme?: KokoTheme) {
  const tokenText = theme?.tokens?.find(([k]) => k === 'text')?.[1];
  return {
    bg: theme?.background ?? '#E3E0D2',
    primary: theme?.primary ?? '#af9aca',
    accent: theme?.accent ?? '#e94e5a',
    text: tokenText ?? '#1D1D1B',
  };
}

function formatNodeLabel(id: string): string {
  return id.replace(/_/g, ' ').trim();
}

function hasExplicitPosition(node: NavNode): boolean {
  const { x, y } = node.posicion;
  return Number.isFinite(x) && Number.isFinite(y) && (x !== 0 || y !== 0);
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return DEFAULT_NAV_ZOOM;
  return Math.max(MIN_NAV_ZOOM, Math.min(MAX_NAV_ZOOM, Number(zoom.toFixed(3))));
}

/**
 * Resuelve si un doble click sobre un nodo debe abrir el editor (solo si `editable === true`).
 */
export function resolveNodeDoubleClick(node: NavNode | null | undefined): string | null {
  if (!node || !node.editable) return null;
  return node.id;
}

/**
 * Calcula el nuevo zoom a partir de un evento de rueda del mouse.
 */
export function computeZoomFromWheel(currentZoom: number, deltaY: number): number {
  const factor = deltaY < 0 ? 1.15 : deltaY > 0 ? 1 / 1.15 : 1;
  return clampZoom(currentZoom * factor);
}

/**
 * Regla exacta de visibilidad por zoom (Fase 3.2.c):
 * - zoom < 0.5            → solo root (depth 0)
 * - 0.5 <= zoom < 1.5     → root + hijos (depth <= 1)
 * - 1.5 <= zoom < 3.0     → root + hijos + nietos (depth <= 2)
 * - zoom >= 3.0           → todo el árbol
 */
export function isNodeVisibleAtZoomLevel(depth: number, currentZoom: number): boolean {
  if (depth === 0) return true;
  if (currentZoom < 0.5) return false;
  if (currentZoom < 1.5) return depth <= 1;
  if (currentZoom < 3.0) return depth <= 2;
  return true;
}

function minZoomForDepth(depth: number): number {
  if (depth <= 0) return MIN_NAV_ZOOM;
  if (depth === 1) return 0.5;
  if (depth === 2) return 1.5;
  return 3.0;
}

export function buildNavHierarchyMaps(navTree: KokoNavTree): NavHierarchyMaps {
  const nodeMap = new Map<string, NavNode>();
  for (const node of navTree.nodes) {
    nodeMap.set(node.id, node);
  }

  const rootNode =
    (navTree.root_node ? nodeMap.get(navTree.root_node) : undefined) ??
    navTree.nodes.find((n) => !n.padre) ??
    navTree.nodes[0];

  const rootId = rootNode.id;
  const childrenMap = new Map<string, string[]>();
  const parentMap = new Map<string, string | undefined>();

  for (const node of navTree.nodes) {
    if (!childrenMap.has(node.id)) childrenMap.set(node.id, []);
    if (node.padre && nodeMap.has(node.padre)) {
      parentMap.set(node.id, node.padre);
      if (!childrenMap.has(node.padre)) childrenMap.set(node.padre, []);
      const list = childrenMap.get(node.padre)!;
      if (!list.includes(node.id)) list.push(node.id);
    }
    for (const childId of node.hijos) {
      if (nodeMap.has(childId)) {
        const list = childrenMap.get(node.id)!;
        if (!list.includes(childId)) list.push(childId);
        if (!parentMap.has(childId)) parentMap.set(childId, node.id);
      }
    }
  }

  // BFS desde la raíz para profundidades y orden de Tab
  const depthMap = new Map<string, number>();
  const bfsOrder: string[] = [];
  const visited = new Set<string>();
  const queue: Array<{ id: string; depth: number }> = [{ id: rootId, depth: 0 }];
  visited.add(rootId);

  while (queue.length > 0) {
    const current = queue.shift()!;
    depthMap.set(current.id, current.depth);
    bfsOrder.push(current.id);
    for (const childId of childrenMap.get(current.id) ?? []) {
      if (!visited.has(childId)) {
        visited.add(childId);
        queue.push({ id: childId, depth: current.depth + 1 });
      }
    }
  }

  for (const node of navTree.nodes) {
    if (!visited.has(node.id)) {
      visited.add(node.id);
      depthMap.set(node.id, 1);
      bfsOrder.push(node.id);
    }
  }

  return { rootId, nodeMap, childrenMap, parentMap, depthMap, bfsOrder };
}

/**
 * Resuelve la navegación por teclado (Tab, Shift+Tab, Enter, Space, Escape y Flechas)
 * de forma pura y testeable.
 */
export function resolveNavKeyAction(params: {
  key: string;
  shiftKey?: boolean;
  maps: NavHierarchyMaps;
  visibleIds: string[];
  focusedNodeId: string | null;
  selectedNodeId: string | null;
}): NavKeyActionResult {
  const { key, shiftKey = false, maps, visibleIds, focusedNodeId, selectedNodeId } = params;
  const activeId = focusedNodeId ?? selectedNodeId ?? maps.rootId;

  if (key === 'Tab') {
    if (visibleIds.length === 0) {
      return { focusedNodeId, selectedNodeId, activateNodeId: null, handled: false };
    }
    const idx = visibleIds.indexOf(activeId);
    const nextIdx = shiftKey
      ? idx <= 0
        ? visibleIds.length - 1
        : idx - 1
      : idx < 0 || idx >= visibleIds.length - 1
        ? 0
        : idx + 1;
    return {
      focusedNodeId: visibleIds[nextIdx],
      selectedNodeId,
      activateNodeId: null,
      handled: true,
    };
  }

  if (key === 'Enter' || key === ' ') {
    return {
      focusedNodeId: activeId,
      selectedNodeId: activeId,
      activateNodeId: activeId,
      handled: true,
    };
  }

  if (key === 'Escape') {
    return {
      focusedNodeId,
      selectedNodeId: null,
      activateNodeId: null,
      handled: true,
    };
  }

  if (key === 'ArrowRight') {
    const children = maps.childrenMap.get(activeId) ?? [];
    if (children.length === 0) {
      return { focusedNodeId: activeId, selectedNodeId, activateNodeId: null, handled: true };
    }
    const firstChild = children[0];
    const childDepth = maps.depthMap.get(firstChild) ?? 1;
    return {
      focusedNodeId: firstChild,
      selectedNodeId: firstChild,
      activateNodeId: null,
      handled: true,
      requiredMinZoom: minZoomForDepth(childDepth),
    };
  }

  if (key === 'ArrowLeft') {
    const parentId = maps.parentMap.get(activeId);
    if (!parentId) {
      return { focusedNodeId: activeId, selectedNodeId, activateNodeId: null, handled: true };
    }
    return {
      focusedNodeId: parentId,
      selectedNodeId: parentId,
      activateNodeId: null,
      handled: true,
    };
  }

  if (key === 'ArrowDown' || key === 'ArrowUp') {
    const parentId = maps.parentMap.get(activeId);
    if (!parentId) {
      return { focusedNodeId: activeId, selectedNodeId, activateNodeId: null, handled: true };
    }
    const siblings = maps.childrenMap.get(parentId) ?? [];
    const idx = siblings.indexOf(activeId);
    if (idx < 0 || siblings.length <= 1) {
      return { focusedNodeId: activeId, selectedNodeId, activateNodeId: null, handled: true };
    }
    const nextIdx = key === 'ArrowDown' ? Math.min(siblings.length - 1, idx + 1) : Math.max(0, idx - 1);
    const nextId = siblings[nextIdx];
    return {
      focusedNodeId: nextId,
      selectedNodeId: nextId,
      activateNodeId: null,
      handled: true,
    };
  }

  return { focusedNodeId, selectedNodeId, activateNodeId: null, handled: false };
}

/**
 * Calcula el layout 2D (manual si Posicion != (0,0), radial automático si está ausente),
 * el orden BFS para navegación por teclado y el viewBox dinámico del SVG.
 */
export function computeFractalNavLayout(
  navTree: KokoNavTree,
  options?: { accessibilityMode?: boolean; currentZoom?: number }
): FractalNavLayout {
  const accessibilityMode = options?.accessibilityMode ?? false;
  const effectiveZoom = options?.currentZoom ?? 3.0;
  const { rootId, nodeMap, childrenMap, depthMap, bfsOrder } = buildNavHierarchyMaps(navTree);

  // Detectar si las posiciones explícitas están en rango normalizado (<= 2)
  const explicitCoords = navTree.nodes.filter(hasExplicitPosition).map((n) => n.posicion);
  const maxExplicitAbs = explicitCoords.reduce(
    (acc, p) => Math.max(acc, Math.abs(p.x), Math.abs(p.y)),
    0
  );

  let normalizedScale = 1;
  if (explicitCoords.length > 0 && maxExplicitAbs <= 2.0) {
    const allPos = navTree.nodes.map((n) => n.posicion);
    let minDist = Infinity;
    for (let i = 0; i < allPos.length; i++) {
      for (let j = i + 1; j < allPos.length; j++) {
        const dx = allPos[i].x - allPos[j].x;
        const dy = allPos[i].y - allPos[j].y;
        const d = Math.hypot(dx, dy);
        if (d > 1e-4 && d < minDist) minDist = d;
      }
    }
    normalizedScale = Number.isFinite(minDist)
      ? Math.max(360, Math.min(1250, 95 / minDist))
      : 420;
  }

  // Posiciones radiales base recursivas alrededor de cada padre
  const radialPos = new Map<string, { x: number; y: number }>();
  radialPos.set(rootId, { x: 0, y: 0 });

  const placeRadialChildren = (parentId: string, depth: number, baseAngle: number) => {
    const children = (childrenMap.get(parentId) ?? []).filter(
      (cid) => (depthMap.get(cid) ?? 0) === depth + 1
    );
    const parentPos = radialPos.get(parentId) ?? { x: 0, y: 0 };
    const count = children.length;
    if (count === 0) return;

    const radius = getRadiusForDepth(depth + 1);
    const step = (2 * Math.PI) / count;
    children.forEach((childId, idx) => {
      const angle = baseAngle + idx * step;
      const x = parentPos.x + radius * Math.cos(angle);
      const y = parentPos.y + radius * Math.sin(angle);
      radialPos.set(childId, {
        x: Number.isFinite(x) ? x : 0,
        y: Number.isFinite(y) ? y : 0,
      });
      placeRadialChildren(childId, depth + 1, angle);
    });
  };
  placeRadialChildren(rootId, 0, -Math.PI / 2);

  // Resolver posición final de cada nodo (manual o radial)
  const finalPos = new Map<string, { x: number; y: number }>();
  for (const id of bfsOrder) {
    const node = nodeMap.get(id)!;
    if (hasExplicitPosition(node)) {
      const x = node.posicion.x * normalizedScale;
      const y = node.posicion.y * normalizedScale;
      finalPos.set(id, {
        x: Number.isFinite(x) ? x : 0,
        y: Number.isFinite(y) ? y : 0,
      });
    } else {
      finalPos.set(id, radialPos.get(id) ?? { x: 0, y: 0 });
    }
  }

  // Filtrar nodos visibles según umbral de zoom
  const visibleNodes: ComputedNavNode[] = [];
  const visibleSet = new Set<string>();
  for (const id of bfsOrder) {
    const node = nodeMap.get(id)!;
    const depth = depthMap.get(id) ?? 0;
    if (!isNodeVisibleAtZoomLevel(depth, effectiveZoom)) continue;
    const pos = finalPos.get(id) ?? { x: 0, y: 0 };
    visibleNodes.push({
      node,
      x: pos.x,
      y: pos.y,
      depth,
    });
    visibleSet.add(id);
  }

  // Construir aristas padre-hijo entre nodos visibles (sin duplicar)
  const edgeKeys = new Set<string>();
  const edges: ComputedNavEdge[] = [];
  for (const { node } of visibleNodes) {
    const children = childrenMap.get(node.id) ?? [];
    for (const childId of children) {
      if (!visibleSet.has(childId)) continue;
      const key = `${node.id}->${childId}`;
      if (edgeKeys.has(key)) continue;
      edgeKeys.add(key);
      const p = finalPos.get(node.id) ?? { x: 0, y: 0 };
      const c = finalPos.get(childId) ?? { x: 0, y: 0 };
      edges.push({
        fromId: node.id,
        toId: childId,
        x1: p.x,
        y1: p.y,
        x2: c.x,
        y2: c.y,
      });
    }
  }

  // ViewBox basado en el árbol completo para evitar saltos bruscos durante zoom
  const padX = accessibilityMode ? 170 : 120;
  const padTop = 80;
  const padBottom = accessibilityMode ? 115 : 85;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const n of visibleNodes) {
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.y > maxY) maxY = n.y;
  }

  if (!Number.isFinite(minX)) {
    minX = -150;
    maxX = 150;
    minY = -100;
    maxY = 100;
  }

  const vbMinX = Math.round(minX - padX);
  const vbMinY = Math.round(minY - padTop);
  const vbWidth = Math.max(320, Math.round(maxX - minX + padX * 2));
  const vbHeight = Math.max(240, Math.round(maxY - minY + padTop + padBottom));

  return {
    rootId,
    nodes: visibleNodes,
    edges,
    viewBox: {
      minX: vbMinX,
      minY: vbMinY,
      width: vbWidth,
      height: vbHeight,
    },
  };
}

function readPersistedZoom(kokoName?: string): number | null {
  if (!kokoName || typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(`ayni-nav-zoom-${kokoName}`);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? clampZoom(parsed) : null;
  } catch {
    return null;
  }
}

function writePersistedZoom(kokoName: string | undefined, zoom: number): void {
  if (!kokoName || typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(`ayni-nav-zoom-${kokoName}`, String(clampZoom(zoom)));
  } catch {
    // Ignorar errores de cuota / privacidad
  }
}

export const AyniFractalNav: React.FC<AyniFractalNavProps> = ({
  navTree,
  theme,
  accessibilityMode,
  onNodeClick,
  onNodeDoubleClick,
  currentZoom,
  initialZoom,
  kokoName,
  onSelectedNodeChange,
  initialSelectedNodeId = null,
  initialFocusedNodeId = null,
  className = '',
}) => {
  const effectiveAccessible = useAyniAccessibleMode(accessibilityMode);
  const colors = getThemeColors(theme);

  const [internalZoom, setInternalZoom] = useState<number>(() => {
    const persisted = readPersistedZoom(kokoName);
    if (persisted !== null) return persisted;
    return clampZoom(initialZoom ?? DEFAULT_NAV_ZOOM);
  });
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [animateZoom, setAnimateZoom] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(initialSelectedNodeId);
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(initialFocusedNodeId);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const nodeRefs = useRef<Map<string, SVGGElement>>(new Map());
  const pointerDownRef = useRef<{ x: number; y: number } | null>(null);
  const pinchRef = useRef<{ distance: number; zoom: number; midX: number; midY: number } | null>(null);

  const effectiveZoom = currentZoom !== undefined ? clampZoom(currentZoom) : internalZoom;

  // Sincronizar zoom persistido cuando cambia el nombre del .koko
  useEffect(() => {
    if (currentZoom !== undefined) return;
    const persisted = readPersistedZoom(kokoName);
    setInternalZoom(persisted !== null ? persisted : clampZoom(initialZoom ?? DEFAULT_NAV_ZOOM));
    setPan({ x: 0, y: 0 });
  }, [kokoName, initialZoom, currentZoom]);

  // Guardar zoom en localStorage cuando cambia
  useEffect(() => {
    if (currentZoom !== undefined) return;
    writePersistedZoom(kokoName, internalZoom);
  }, [kokoName, internalZoom, currentZoom]);

  const maps = useMemo(() => {
    if (!navTree || navTree.nodes.length === 0) return null;
    return buildNavHierarchyMaps(navTree);
  }, [navTree]);

  const layout = useMemo(() => {
    if (!navTree || navTree.nodes.length === 0) return null;
    return computeFractalNavLayout(navTree, {
      accessibilityMode: effectiveAccessible,
      currentZoom: effectiveZoom,
    });
  }, [navTree, effectiveAccessible, effectiveZoom]);

  const visibleIdSet = useMemo(() => {
    return new Set(layout ? layout.nodes.map((n) => n.node.id) : []);
  }, [layout]);

  const visibleIds = useMemo(() => {
    return layout ? layout.nodes.map((n) => n.node.id) : [];
  }, [layout]);

  const updateSelected = useCallback(
    (nextId: string | null) => {
      setSelectedNodeId(nextId);
      onSelectedNodeChange?.(nextId);
    },
    [onSelectedNodeChange]
  );

  const handleActivateNode = useCallback(
    (nodeId: string) => {
      setFocusedNodeId(nodeId);
      updateSelected(nodeId);
      onNodeClick?.(nodeId);
    },
    [onNodeClick, updateSelected]
  );

  // Convierte coordenadas de cliente a coordenadas SVG del viewBox actual
  const clientToSvg = useCallback(
    (clientX: number, clientY: number) => {
      const svg = svgRef.current;
      if (!svg || !layout) return { x: 0, y: 0 };
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
      const { minX, minY, width, height } = layout.viewBox;
      return {
        x: minX + ((clientX - rect.left) / rect.width) * width,
        y: minY + ((clientY - rect.top) / rect.height) * height,
      };
    },
    [layout]
  );

  const applyZoomCentered = useCallback(
    (nextZoomRaw: number, focalSvg: { x: number; y: number }, smooth: boolean) => {
      if (currentZoom !== undefined) return;
      const nextZoom = clampZoom(nextZoomRaw);
      const prevZoom = effectiveZoom;
      if (Math.abs(nextZoom - prevZoom) < 1e-4) return;
      const ratio = nextZoom / prevZoom;
      setAnimateZoom(smooth);
      setPan((prev) => ({
        x: focalSvg.x - (focalSvg.x - prev.x) * ratio,
        y: focalSvg.y - (focalSvg.y - prev.y) * ratio,
      }));
      setInternalZoom(nextZoom);
    },
    [currentZoom, effectiveZoom]
  );

  const handleWheel = useCallback(
    (e: React.WheelEvent<SVGSVGElement>) => {
      if (currentZoom !== undefined) return;
      e.preventDefault();
      const nextZoom = computeZoomFromWheel(effectiveZoom, e.deltaY);
      const focal = clientToSvg(e.clientX, e.clientY);
      applyZoomCentered(nextZoom, focal, false);
    },
    [currentZoom, effectiveZoom, clientToSvg, applyZoomCentered]
  );

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<SVGSVGElement>) => {
      if (e.touches.length !== 2) return;
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const distance = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      pinchRef.current = {
        distance: Math.max(distance, 1),
        zoom: effectiveZoom,
        midX: (t1.clientX + t2.clientX) / 2,
        midY: (t1.clientY + t2.clientY) / 2,
      };
    },
    [effectiveZoom]
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<SVGSVGElement>) => {
      if (e.touches.length !== 2 || !pinchRef.current || currentZoom !== undefined) return;
      e.preventDefault();
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const distance = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const scaleFactor = distance / pinchRef.current.distance;
      const nextZoom = clampZoom(pinchRef.current.zoom * scaleFactor);
      const focal = clientToSvg(
        (t1.clientX + t2.clientX) / 2,
        (t1.clientY + t2.clientY) / 2
      );
      applyZoomCentered(nextZoom, focal, false);
    },
    [currentZoom, clientToSvg, applyZoomCentered]
  );

  const handleTouchEnd = useCallback(() => {
    pinchRef.current = null;
  }, []);

  const handleZoomIn = useCallback(() => {
    setAnimateZoom(true);
    setInternalZoom((prev) => clampZoom(prev * 1.25));
  }, []);

  const handleZoomOut = useCallback(() => {
    setAnimateZoom(true);
    setInternalZoom((prev) => clampZoom(prev / 1.25));
  }, []);

  const handleZoomReset = useCallback(() => {
    setAnimateZoom(true);
    setInternalZoom(DEFAULT_NAV_ZOOM);
    setPan({ x: 0, y: 0 });
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<SVGElement>) => {
      if (!maps) return;
      const result = resolveNavKeyAction({
        key: e.key,
        shiftKey: e.shiftKey,
        maps,
        visibleIds,
        focusedNodeId,
        selectedNodeId,
      });
      if (!result.handled) return;

      e.preventDefault();
      if (result.requiredMinZoom !== undefined && effectiveZoom < result.requiredMinZoom && currentZoom === undefined) {
        setAnimateZoom(true);
        setInternalZoom(clampZoom(result.requiredMinZoom));
      }
      setFocusedNodeId(result.focusedNodeId);
      if (result.selectedNodeId !== selectedNodeId) {
        updateSelected(result.selectedNodeId);
      }
      if (result.activateNodeId) {
        onNodeClick?.(result.activateNodeId);
      }
      if (result.focusedNodeId) {
        const el = nodeRefs.current.get(result.focusedNodeId);
        if (el) el.focus();
      }
    },
    [maps, visibleIds, focusedNodeId, selectedNodeId, effectiveZoom, currentZoom, updateSelected, onNodeClick]
  );

  const updateTooltipFromEvent = useCallback((e: React.MouseEvent<SVGGElement>) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setTooltipPos({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  }, []);

  if (!navTree) {
    return null;
  }

  if (navTree.nodes.length === 0 || !layout || !maps) {
    return (
      <div
        data-testid="ayni-fractal-nav-empty"
        role="status"
        style={{ backgroundColor: colors.bg, color: colors.text }}
        className={`w-full h-full flex items-center justify-center rounded-2xl border border-[#af9aca]/30 p-6 text-sm font-semibold ${className}`}
      >
        Árbol vacío
      </div>
    );
  }

  const { viewBox, nodes, edges, rootId } = layout;
  const viewBoxStr = `${viewBox.minX} ${viewBox.minY} ${viewBox.width} ${viewBox.height}`;
  const lineColor = effectiveAccessible ? colors.text : colors.primary;
  const lineOpacity = effectiveAccessible ? 0.85 : 0.3;
  const textColor = effectiveAccessible ? '#000000' : colors.text;

  const transformValue =
    Math.abs(pan.x) < 0.01 && Math.abs(pan.y) < 0.01
      ? `scale(${effectiveZoom})`
      : `translate(${pan.x.toFixed(2)} ${pan.y.toFixed(2)}) scale(${effectiveZoom})`;

  const hoveredNode = hoveredNodeId ? maps.nodeMap.get(hoveredNodeId) ?? null : null;
  const tooltipText = hoveredNode ? hoveredNode.descripcion ?? hoveredNode.id : null;

  return (
    <div
      ref={containerRef}
      data-testid="ayni-fractal-nav"
      style={{ backgroundColor: colors.bg }}
      className={`relative w-full h-full flex flex-col overflow-hidden rounded-2xl border border-[#af9aca]/30 ${className}`}
    >
      <div className="relative flex-1 min-h-0 w-full">
        {currentZoom === undefined && (
          <AyniNavControls
            zoom={effectiveZoom}
            minZoom={MIN_NAV_ZOOM}
            maxZoom={MAX_NAV_ZOOM}
            onZoomIn={handleZoomIn}
            onZoomOut={handleZoomOut}
            onReset={handleZoomReset}
            theme={theme}
            accessibilityMode={effectiveAccessible}
          />
        )}

        <svg
          ref={svgRef}
          role="group"
          aria-label={`Árbol de navegación: ${rootId}`}
          viewBox={viewBoxStr}
          preserveAspectRatio="xMidYMid meet"
          className="w-full h-full block select-none touch-none"
          style={{ backgroundColor: colors.bg }}
          onWheel={handleWheel}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onKeyDown={handleKeyDown}
        >
          <g
            data-testid="ayni-fractal-nav-zoom-layer"
            transform={transformValue}
            style={
              animateZoom
                ? { transition: 'transform 200ms ease-out', transformOrigin: '0px 0px' }
                : { transformOrigin: '0px 0px' }
            }
          >
            {/* Conexiones padre-hijo */}
            <g data-testid="ayni-fractal-nav-edges" aria-hidden="true">
              {edges.map((edge) => (
                <line
                  key={`${edge.fromId}-${edge.toId}`}
                  x1={edge.x1}
                  y1={edge.y1}
                  x2={edge.x2}
                  y2={edge.y2}
                  stroke={lineColor}
                  strokeOpacity={lineOpacity}
                  strokeWidth={effectiveAccessible ? 2.5 : 1.75}
                  strokeLinecap="round"
                />
              ))}
            </g>

            {/* Nodos en orden BFS desde el root */}
            <g data-testid="ayni-fractal-nav-nodes">
              {nodes.map(({ node, x, y, depth }) => {
                const isSelected = selectedNodeId === node.id;
                const isFocused = focusedNodeId === node.id;
                const isHovered = hoveredNodeId === node.id;
                const children = maps.childrenMap.get(node.id) ?? [];
                const hasChildren = children.length > 0;
                const areChildrenVisible = hasChildren && children.some((c) => visibleIdSet.has(c));

                const ariaLabel = node.descripcion
                  ? `${node.id}: ${node.descripcion}`
                  : node.id;
                const label = formatNodeLabel(node.id);
                const iconText = node.icono?.trim() || (depth === 0 ? '◉' : '•');
                const circleStroke = isSelected
                  ? colors.accent
                  : effectiveAccessible
                    ? '#1D1D1B'
                    : colors.accent;

                return (
                  <g
                    key={node.id}
                    ref={(el) => {
                      if (el) nodeRefs.current.set(node.id, el);
                      else nodeRefs.current.delete(node.id);
                    }}
                    data-node-id={node.id}
                    data-testid={`nav-node-${node.id}`}
                    data-editable={node.editable ? 'true' : 'false'}
                    data-selected={isSelected ? 'true' : undefined}
                    data-focused={isFocused ? 'true' : undefined}
                    role={onNodeClick ? 'button' : undefined}
                    tabIndex={onNodeClick ? 0 : undefined}
                    aria-label={ariaLabel}
                    aria-current={isSelected ? 'true' : undefined}
                    aria-expanded={hasChildren ? areChildrenVisible : undefined}
                    style={
                      isFocused
                        ? { outline: `2px solid ${colors.accent}`, outlineOffset: '3px' }
                        : { outline: 'none' }
                    }
                    className={
                      onNodeDoubleClick && node.editable
                        ? 'cursor-pointer'
                        : onNodeClick
                          ? 'cursor-pointer'
                          : undefined
                    }
                    onFocus={() => setFocusedNodeId(node.id)}
                    onPointerDown={(e) => {
                      pointerDownRef.current = { x: e.clientX, y: e.clientY };
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      const down = pointerDownRef.current;
                      pointerDownRef.current = null;
                      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) {
                        return;
                      }
                      handleActivateNode(node.id);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      const editableId = resolveNodeDoubleClick(node);
                      if (editableId) {
                        handleActivateNode(editableId);
                        onNodeDoubleClick?.(editableId);
                      }
                    }}
                    onMouseEnter={(e) => {
                      setHoveredNodeId(node.id);
                      updateTooltipFromEvent(e);
                    }}
                    onMouseMove={updateTooltipFromEvent}
                    onMouseLeave={() => setHoveredNodeId((prev) => (prev === node.id ? null : prev))}
                  >
                    <title>{node.descripcion ?? node.id}</title>
                    <circle
                      cx={x}
                      cy={y}
                      r={20}
                      fill={effectiveAccessible ? '#FFFFFF' : colors.primary}
                      stroke={circleStroke}
                      strokeOpacity={isSelected || effectiveAccessible ? 1 : 0.45}
                      strokeWidth={isSelected ? 4 : effectiveAccessible ? 3 : 2}
                    />
                    <text
                      x={x}
                      y={y}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={20}
                      fill={textColor}
                      aria-hidden="true"
                    >
                      {iconText}
                    </text>
                    {node.editable && (isHovered || effectiveAccessible) && (
                      <text
                        data-testid="nav-node-editable-indicator"
                        x={x + 17}
                        y={y - 16}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize={11}
                        fill={colors.accent}
                        aria-hidden="true"
                      >
                        ✎
                      </text>
                    )}
                    <text
                      x={x}
                      y={y + 34}
                      textAnchor="middle"
                      fontSize={effectiveAccessible ? 11 : 10}
                      fontWeight={isSelected || effectiveAccessible || depth === 0 ? 700 : 600}
                      fill={textColor}
                    >
                      {label}
                    </text>
                    {effectiveAccessible && node.descripcion && (
                      <text
                        data-testid="nav-node-descripcion"
                        x={x}
                        y={y + 49}
                        textAnchor="middle"
                        fontSize={9.5}
                        fontWeight={500}
                        fill="#1D1D1B"
                      >
                        {node.descripcion}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          </g>
        </svg>

        {!effectiveAccessible && (
          <AyniNavTooltip
            text={tooltipText}
            nodeId={hoveredNodeId}
            position={tooltipPos}
            theme={theme}
            accessibilityMode={false}
          />
        )}
      </div>

      {effectiveAccessible && (
        <AyniNavTooltip
          text={tooltipText}
          nodeId={hoveredNodeId}
          theme={theme}
          accessibilityMode={true}
        />
      )}
    </div>
  );
};
