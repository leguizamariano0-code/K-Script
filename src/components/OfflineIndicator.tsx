import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      data-testid="offline-indicator"
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-[110] flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#1D1D1B]/95 text-[#E3E0D2] border border-[#e94e5a]/50 shadow-lg backdrop-blur-md text-xs font-bold font-['Nunito',sans-serif]"
    >
      <WifiOff className="w-4 h-4 text-[#e94e5a]" strokeWidth={2.5} />
      <span>Modo Offline Activo — Motor WASM local operativo</span>
    </div>
  );
}
