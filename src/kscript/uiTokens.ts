// Módulo `uiTokens`: Tokens de Vibes y modificadores críticos de Ayni (Fase B).
// Espejo fiel de `korivm/src/kscript/ui_tokens.rs`.

export type VibeName = 'Amatista' | 'Cosmica' | 'Bosque' | 'Fenix';

export interface VibeTokens {
  name: string;
  bg: string;
  primary: string;
  accent: string;
  text: string;
  radius: number;
  blur: number;
  typography: string;
}

export function presetVibeTokens(vibe: VibeName): VibeTokens {
  switch (vibe) {
    case 'Amatista':
      return {
        name: 'Amatista',
        bg: '#1d1d1b',
        primary: '#af9aca',
        accent: '#e94e5a',
        text: '#e3e0d2',
        radius: 8,
        blur: 12,
        typography: 'Inter',
      };
    case 'Cosmica':
      return {
        name: 'Cósmica',
        bg: '#0a0a0f',
        primary: '#b8b8d4',
        accent: '#ffffff',
        text: '#e3e0d2',
        radius: 12,
        blur: 16,
        typography: 'Inter',
      };
    case 'Bosque':
      return {
        name: 'Bosque',
        bg: '#1a2e1a',
        primary: '#7fa87f',
        accent: '#a8d5a8',
        text: '#e3e0d2',
        radius: 4,
        blur: 8,
        typography: 'IBM Plex Mono',
      };
    case 'Fenix':
      return {
        name: 'Fénix',
        bg: '#2e1a1a',
        primary: '#f59e0b',
        accent: '#e94e5a',
        text: '#fef3c7',
        radius: 16,
        blur: 12,
        typography: 'Playfair Display',
      };
  }
}

export function resolveVibeTokens(key: string): VibeTokens | undefined {
  const normalized = key.trim().toLowerCase();
  switch (normalized) {
    case 'amatista':
      return presetVibeTokens('Amatista');
    case 'cósmica':
    case 'cosmica':
      return presetVibeTokens('Cosmica');
    case 'bosque':
      return presetVibeTokens('Bosque');
    case 'fénix':
    case 'fenix':
      return presetVibeTokens('Fenix');
    default:
      return undefined;
  }
}

export type UiAlign = 'Centro' | 'Izquierda' | 'Derecha' | 'SpaceBetween' | 'SpaceAround';

export function parseUiAlign(value: string): UiAlign | undefined {
  const norm = value.trim().toLowerCase();
  switch (norm) {
    case 'centro':
    case 'center':
      return 'Centro';
    case 'izquierda':
    case 'left':
    case 'start':
      return 'Izquierda';
    case 'derecha':
    case 'right':
    case 'end':
      return 'Derecha';
    case 'space-between':
    case 'space_between':
    case 'between':
      return 'SpaceBetween';
    case 'space-around':
    case 'space_around':
    case 'around':
      return 'SpaceAround';
    default:
      return undefined;
  }
}

export type UiTypographyScale = 'H1' | 'H2' | 'H3' | 'Display' | 'Cuerpo' | 'Caption';

export function parseUiTypographyScale(value: string): UiTypographyScale | undefined {
  const norm = value.trim().toLowerCase();
  switch (norm) {
    case 'h1':
      return 'H1';
    case 'h2':
      return 'H2';
    case 'h3':
      return 'H3';
    case 'display':
      return 'Display';
    case 'cuerpo':
    case 'body':
      return 'Cuerpo';
    case 'caption':
      return 'Caption';
    default:
      return undefined;
  }
}

export type UiGridSpec =
  | { kind: 'Matrix'; columns: number; rows: number }
  | { kind: 'AutoFit' };

export function parseUiGridSpec(value: string): UiGridSpec | undefined {
  const stripped = value
    .trim()
    .replace(/^\[/, '')
    .replace(/\]$/, '')
    .trim()
    .toLowerCase();

  if (stripped === 'auto-fit' || stripped === 'autofit' || stripped === 'auto_fit') {
    return { kind: 'AutoFit' };
  }

  const compact = stripped.replace(/\s+/g, '');
  const parts = compact.split('x');
  if (parts.length !== 2) return undefined;
  const columns = Number.parseInt(parts[0], 10);
  const rows = Number.parseInt(parts[1], 10);
  if (Number.isNaN(columns) || Number.isNaN(rows) || columns === 0 || rows === 0) {
    return undefined;
  }
  return { kind: 'Matrix', columns, rows };
}

export function parseUiBool(value: string): boolean | undefined {
  const norm = value.trim().toLowerCase();
  switch (norm) {
    case 'true':
    case 'activo':
    case 'si':
    case 'sí':
    case '1':
      return true;
    case 'false':
    case 'inactivo':
    case 'no':
    case '0':
      return false;
    default:
      return undefined;
  }
}
