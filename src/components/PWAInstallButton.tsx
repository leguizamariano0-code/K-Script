import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'studio' | 'dark';
}

export function PWAInstallButton({ variant = 'studio' }: PWAInstallButtonProps) {
  const { canInstall, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSPrompt, setShowIOSPrompt] = useState(false);

  if (isInstalled) return null;

  if (isIOS && !canInstall) {
    return (
      <>
        <button
          type="button"
          data-testid="pwa-install-ios-button"
          onClick={() => setShowIOSPrompt(true)}
          title="Instalar Kori Studio como aplicación nativa en iOS"
          className={
            variant === 'dark'
              ? 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-[#af9aca]/20 hover:bg-[#af9aca]/30 text-[#af9aca] border border-[#af9aca]/35 transition-all'
              : 'flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#1D1D1B] text-[#E3E0D2] hover:bg-black border border-[#af9aca]/40 shadow-sm transition-all'
          }
        >
          <Download className="w-3.5 h-3.5 text-[#af9aca]" strokeWidth={2.5} />
          <span>Instalar App</span>
        </button>

        {showIOSPrompt && (
          <div className="fixed inset-0 bg-[#1D1D1B]/60 backdrop-blur-sm flex items-end sm:items-center justify-center z-[120] p-4">
            <div className="bg-[#E3E0D2] text-[#1D1D1B] border border-[#af9aca]/50 rounded-2xl p-6 max-w-sm w-full shadow-2xl font-['Nunito',sans-serif]">
              <div className="flex items-start justify-between gap-3 mb-3">
                <h3 className="text-lg font-extrabold text-[#1D1D1B]">
                  Instalar Kori Studio
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSPrompt(false)}
                  className="p-1 rounded-lg hover:bg-black/10 text-[#1D1D1B]/70"
                  aria-label="Cerrar instrucciones de instalación"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-[#1D1D1B]/80 mb-4 leading-relaxed">
                Instalalo en tu dispositivo para abrir contenedores{' '}
                <span className="font-mono font-bold">.koko</span> offline y a pantalla completa:
              </p>
              <ol className="text-sm text-[#1D1D1B]/90 space-y-2.5 mb-5">
                <li className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#af9aca] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>
                    Tocá el botón Compartir{' '}
                    <Share className="inline w-4 h-4 text-[#af9aca] mx-0.5" />
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#af9aca] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>Seleccioná &ldquo;Agregar a inicio&rdquo;</span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSPrompt(false)}
                className="w-full py-2.5 rounded-xl bg-[#1D1D1B] text-[#E3E0D2] font-bold text-xs uppercase tracking-wider hover:bg-black transition-all"
              >
                Entendido
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  if (!canInstall) return null;

  return (
    <button
      type="button"
      data-testid="pwa-install-button"
      onClick={() => {
        void install();
      }}
      title="Instalar Kori Studio como aplicación nativa de escritorio/móvil para abrir .koko con doble clic"
      className={
        variant === 'dark'
          ? 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-[#af9aca]/20 hover:bg-[#af9aca]/30 text-[#af9aca] border border-[#af9aca]/35 transition-all'
          : 'flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#1D1D1B] text-[#E3E0D2] hover:bg-black border border-[#af9aca]/50 shadow-sm transition-all'
      }
    >
      <Download className="w-4 h-4 text-[#af9aca]" strokeWidth={2.5} />
      <span>Instalar App</span>
    </button>
  );
}
