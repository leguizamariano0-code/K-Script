// Módulo `uiAst`: Árbol de Sintaxis Abstracta para el sistema UI / K-CSS de `.koko` v2.0.
// Espejo fiel de `korivm/src/kscript/ui_ast.rs` (Fase A).

import type { LayoutSection } from './ast';
import type { UiAlign, UiGridSpec, UiTypographyScale, VibeTokens } from './uiTokens';

export type WindRoseSlot =
  | 'North'
  | 'NorthSub'
  | 'West'
  | 'WestTotal'
  | 'Center'
  | 'East'
  | 'South';

export function windRoseSlotSymbol(slot: WindRoseSlot): string {
  switch (slot) {
    case 'North':
      return '[^]';
    case 'NorthSub':
      return '[^S]';
    case 'West':
      return '[<|]';
    case 'WestTotal':
      return '[<|T]';
    case 'Center':
      return '[□]';
    case 'East':
      return '[|>]';
    case 'South':
      return '[v]';
  }
}

export type AirScale =
  | { kind: 'Zero' }
  | { kind: 'One' }
  | { kind: 'Two' }
  | { kind: 'Explicit'; value: number };

export function airScaleFromDashes(dashes: number): AirScale {
  switch (dashes) {
    case 1:
      return { kind: 'Zero' };
    case 2:
      return { kind: 'Two' };
    case 3:
      return { kind: 'One' };
    default:
      return { kind: 'Explicit', value: dashes };
  }
}

export function airScaleUnits(scale: AirScale): number {
  switch (scale.kind) {
    case 'Zero':
      return 0;
    case 'One':
      return 1;
    case 'Two':
      return 2;
    case 'Explicit':
      return scale.value;
  }
}

export interface UiModifier {
  key: string;
  value?: string;
  numericValue?: number;
}

export type UiContentItem =
  | { kind: 'Air'; scale: AirScale; dashes: number }
  | { kind: 'Text'; text: string }
  | { kind: 'Widget'; label: string; options: string[]; modifiers: UiModifier[] }
  | { kind: 'SlotRef'; slot: WindRoseSlot }
  | { kind: 'Group'; items: UiContentItem[] };

export interface UiContent {
  raw: string;
  items: UiContentItem[];
  modifiers: UiModifier[];
}

export function createEmptyUiContent(): UiContent {
  return { raw: '', items: [], modifiers: [] };
}

export function extractUiContentLabels(content: UiContent): string[] {
  const out: string[] = [];
  for (const item of content.items) {
    if (item.kind === 'Text') {
      out.push(item.text);
    } else if (item.kind === 'Widget' && item.label.length > 0) {
      out.push(item.label);
    } else if (item.kind === 'Group') {
      for (const sub of item.items) {
        if (sub.kind === 'Text') {
          out.push(sub.text);
        } else if (sub.kind === 'Widget' && sub.label.length > 0) {
          out.push(sub.label);
        }
      }
    }
  }
  return out;
}

export function extractUiContentAirDashes(content: UiContent): number[] {
  const out: number[] = [];
  for (const item of content.items) {
    if (item.kind === 'Air') {
      out.push(item.dashes);
    }
  }
  return out;
}

export interface WindRoseLayout {
  north?: UiContent;
  northSub?: UiContent;
  west?: UiContent;
  westTotal?: UiContent;
  center?: UiContent;
  east?: UiContent;
  south?: UiContent;
  declaredSlots: WindRoseSlot[];
}

export function createEmptyWindRoseLayout(): WindRoseLayout {
  return { declaredSlots: [] };
}

export function getWindRoseSlot(layout: WindRoseLayout, slot: WindRoseSlot): UiContent | undefined {
  switch (slot) {
    case 'North':
      return layout.north;
    case 'NorthSub':
      return layout.northSub;
    case 'West':
      return layout.west;
    case 'WestTotal':
      return layout.westTotal;
    case 'Center':
      return layout.center;
    case 'East':
      return layout.east;
    case 'South':
      return layout.south;
  }
}

export function setWindRoseSlot(
  layout: WindRoseLayout,
  slot: WindRoseSlot,
  content: UiContent
): void {
  if (!layout.declaredSlots.includes(slot)) {
    layout.declaredSlots.push(slot);
  }
  switch (slot) {
    case 'North':
      layout.north = content;
      break;
    case 'NorthSub':
      layout.northSub = content;
      break;
    case 'West':
      layout.west = content;
      break;
    case 'WestTotal':
      layout.westTotal = content;
      break;
    case 'Center':
      layout.center = content;
      break;
    case 'East':
      layout.east = content;
      break;
    case 'South':
      layout.south = content;
      break;
  }
}

export function ensureWindRoseSlotDeclared(layout: WindRoseLayout, slot: WindRoseSlot): void {
  if (!layout.declaredSlots.includes(slot)) {
    layout.declaredSlots.push(slot);
  }
  if (!getWindRoseSlot(layout, slot)) {
    setWindRoseSlot(layout, slot, createEmptyUiContent());
  }
}

export type UiGlyphOrientation = 'Vertical' | 'Horizontal';

export interface UiGlyphLayout {
  orientation: UiGlyphOrientation;
  columns?: number;
  items: UiContentItem[];
  modifiers: UiModifier[];
}

export interface KokoTheme {
  essence?: string;
  background?: string;
  primary?: string;
  accent?: string;
  tokens: Array<[string, string]>;
}

export interface ResponsiveMutation {
  sourceSlot: WindRoseSlot;
  condition: string;
  targetSlot: WindRoseSlot;
  modifiers: UiModifier[];
}

export interface UiReference {
  target: string;
  section?: string;
}

export interface KokoUiSection {
  name: string;
  windowControls?: string;
  windRose: WindRoseLayout;
  airScale?: AirScale;
  vibe?: VibeTokens;
  align?: UiAlign;
  typographyScale?: UiTypographyScale;
  grid?: UiGridSpec;
  focus?: string;
  active?: boolean;
  componente?: string;
  modifiers: UiModifier[];
  glyphLayouts: UiGlyphLayout[];
  mapSections: LayoutSection[];
  responsive: ResponsiveMutation[];
  children: KokoUiSection[];
}

export function createEmptyUiSection(name: string): KokoUiSection {
  return {
    name,
    windRose: createEmptyWindRoseLayout(),
    modifiers: [],
    glyphLayouts: [],
    mapSections: [],
    responsive: [],
    children: [],
  };
}

export interface KokoUiTree {
  sections: KokoUiSection[];
  theme?: KokoTheme;
  responsive: ResponsiveMutation[];
  references: UiReference[];
}

export function buildUiTreeFromSections(sections: KokoUiSection[]): KokoUiTree {
  const responsive: ResponsiveMutation[] = [];
  let theme: KokoTheme | undefined;
  for (const sec of sections) {
    responsive.push(...sec.responsive);
    if (!theme && sec.vibe) {
      theme = {
        essence: sec.vibe.name,
        background: sec.vibe.bg,
        primary: sec.vibe.primary,
        accent: sec.vibe.accent,
        tokens: [
          ['text', sec.vibe.text],
          ['radius', String(sec.vibe.radius)],
          ['blur', String(sec.vibe.blur)],
          ['typography', sec.vibe.typography],
        ],
      };
    }
  }
  return {
    sections,
    ...(theme ? { theme } : {}),
    responsive,
    references: [],
  };
}
