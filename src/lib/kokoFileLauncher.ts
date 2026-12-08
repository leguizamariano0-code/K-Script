export interface LaunchedKokoFile {
  filename: string;
  content: string;
  source: 'launchQueue' | 'url';
}

type LaunchSubscriber = (file: LaunchedKokoFile) => void;

let launchQueueInitialized = false;
let pendingLaunchedFile: LaunchedKokoFile | null = null;
const launchSubscribers = new Set<LaunchSubscriber>();

export function hasFileLaunchIntent(search: string): boolean {
  if (!search) return false;
  const params = new URLSearchParams(search);
  return params.has('file');
}

export function resolveKokoPublicPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (
    trimmed.includes('..') ||
    trimmed.includes('\\') ||
    trimmed.includes(':') ||
    trimmed.includes('//') ||
    trimmed.includes('?') ||
    trimmed.includes('#')
  ) {
    return null;
  }

  let cleaned = trimmed.replace(/^\/+/, '');
  if (cleaned.toLowerCase().startsWith('examples/')) {
    cleaned = cleaned.slice('examples/'.length);
  }

  if (!cleaned || cleaned.includes('/')) {
    return null;
  }

  if (!/^[a-zA-Z0-9._-]+\.koko$/i.test(cleaned)) {
    return null;
  }

  return `/examples/${cleaned}`;
}

export function resolveKokoUrlParam(search: string): string | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  const raw = params.get('file');
  return resolveKokoPublicPath(raw);
}

export async function fetchKokoExampleFromUrl(
  urlPath: string
): Promise<LaunchedKokoFile> {
  const safePath = resolveKokoPublicPath(urlPath);
  if (!safePath) {
    throw new Error(`Ruta .koko no permitida o inválida: "${urlPath}"`);
  }

  const filename = safePath.split('/').pop() || 'archivo.koko';
  const response = await fetch(safePath, {
    headers: { Accept: 'text/plain, application/koko, */*' },
  });

  if (!response.ok) {
    throw new Error(`No se pudo abrir "${filename}" (HTTP ${response.status})`);
  }

  const content = await response.text();
  const head = content.trimStart().slice(0, 32).toLowerCase();
  if (head.startsWith('<!doctype') || head.startsWith('<html')) {
    throw new Error(
      `El archivo "${filename}" no existe en /examples/ (el servidor devolvió HTML)`
    );
  }

  return {
    filename,
    content,
    source: 'url',
  };
}

export function attachLaunchQueueConsumer(
  targetWindow: Pick<Window, 'launchQueue'> | undefined,
  onFile: LaunchSubscriber
): boolean {
  if (!targetWindow?.launchQueue?.setConsumer) {
    return false;
  }

  targetWindow.launchQueue.setConsumer(async (launchParams) => {
    const handles = launchParams?.files;
    if (!handles || handles.length === 0) return;

    const preferredHandle =
      handles.find((h) => h.name?.toLowerCase().endsWith('.koko')) ?? handles[0];

    try {
      const file = await preferredHandle.getFile();
      const content = await file.text();
      onFile({
        filename: file.name || 'documento.koko',
        content,
        source: 'launchQueue',
      });
    } catch (err) {
      console.error('[Kori PWA] Error leyendo archivo desde launchQueue:', err);
    }
  });

  return true;
}

export function initKokoLaunchQueue(): boolean {
  if (launchQueueInitialized) return true;
  if (typeof window === 'undefined') return false;

  const attached = attachLaunchQueueConsumer(window, (launched) => {
    pendingLaunchedFile = launched;
    launchSubscribers.forEach((cb) => {
      try {
        cb(launched);
      } catch (err) {
        console.error('[Kori PWA] Error en suscriptor de launchQueue:', err);
      }
    });
  });

  if (attached) {
    launchQueueInitialized = true;
  }
  return attached;
}

export function peekPendingLaunchedFile(): LaunchedKokoFile | null {
  return pendingLaunchedFile;
}

export function consumePendingLaunchedFile(): LaunchedKokoFile | null {
  const current = pendingLaunchedFile;
  pendingLaunchedFile = null;
  return current;
}

export function subscribeLaunchedKokoFile(cb: LaunchSubscriber): () => void {
  launchSubscribers.add(cb);
  return () => {
    launchSubscribers.delete(cb);
  };
}
