import React, { useState } from 'react';
import { Send, Bot, User, Sparkles } from 'lucide-react';
import type { KokoUiSection } from '../../kscript/uiAst';

import { useAyniAccessibleMode } from './AyniAccessibilityContext';

export interface AyniChatProps {
  section: KokoUiSection;
  descripcion?: string;
  accessibleMode?: boolean;
}

interface Message {
  id: number;
  sender: 'ai' | 'user';
  text: string;
  time: string;
}

export const AyniChat: React.FC<AyniChatProps> = ({
  section,
  descripcion,
  accessibleMode,
}) => {
  const isAccessible = useAyniAccessibleMode(accessibleMode);
  const resolvedDescripcion = descripcion?.trim() || undefined;
  const [messages, setMessages] = useState<Message[]>([
    { id: 1, sender: 'ai', text: 'Saludos buscador. El oráculo biótico está sincronizado con la Frecuencia 528Hz.', time: '07:42' },
    { id: 2, sender: 'user', text: '¿Cuál es el estado del bioma y la ética en este nodo?', time: '07:43' },
    { id: 3, sender: 'ai', text: 'Estable. η = 0.960. Todos los invariantes de seguridad post-cuántica y telemetría están activos.', time: '07:43' },
  ]);
  const [inputVal, setInputVal] = useState('');

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputVal.trim()) return;
    const userMsg: Message = {
      id: Date.now(),
      sender: 'user',
      text: inputVal.trim(),
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInputVal('');

    setTimeout(() => {
      const aiMsg: Message = {
        id: Date.now() + 1,
        sender: 'ai',
        text: 'Resonancia confirmada. Procesando consulta a través de la matriz semántica de Ayni.',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, aiMsg]);
    }, 600);
  };

  return (
    <div
      data-testid="ayni-chat"
      role="region"
      aria-label={resolvedDescripcion}
      className="flex flex-col gap-1.5 w-full"
    >
    <div
      className={`flex flex-col rounded-[var(--radius)] backdrop-blur-[var(--blur)] shadow-xl overflow-hidden text-[var(--text)] w-full font-['Nunito',sans-serif] h-[500px] ${
        isAccessible
          ? 'bg-white border-2 border-[#1D1D1B] contrast-125'
          : 'bg-white/70 border border-[var(--primary)]/40'
      }`}
    >
      {/* Header */}
      <div className="px-6 py-4 bg-white/80 border-b border-[var(--primary)]/20 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-[var(--primary)]/20 flex items-center justify-center">
            <Bot className="w-4 h-4 text-[var(--primary)]" />
          </div>
          <div>
            <h2 className="text-sm font-extrabold tracking-tight">Oráculo Biótico Ayni</h2>
            <p className="text-[11px] text-[var(--text)]/70">Asistente ontológico y semántico</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-800">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          En línea
        </span>
      </div>

      {/* Historial de Mensajes */}
      <div className="flex-1 p-6 overflow-y-auto flex flex-col gap-4">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex items-start gap-3 max-w-[80%] ${m.sender === 'user' ? 'ml-auto flex-row-reverse' : ''}`}
          >
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                m.sender === 'user' ? 'bg-[var(--accent)] text-white' : 'bg-[var(--primary)] text-white'
              }`}
            >
              {m.sender === 'user' ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
            </div>
            <div
              className={`p-4 rounded-2xl shadow-sm text-xs ${
                m.sender === 'user'
                  ? 'bg-[var(--accent)] text-white rounded-tr-none'
                  : 'bg-white/90 border border-[var(--primary)]/20 text-[var(--text)] rounded-tl-none'
              }`}
            >
              <p className="font-medium leading-relaxed">{m.text}</p>
              <span className={`block text-[10px] mt-1.5 font-mono ${m.sender === 'user' ? 'text-white/70 text-right' : 'text-[var(--text)]/50'}`}>
                {m.time}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Input con ~aire:8 */}
      <form onSubmit={handleSend} className="p-4 bg-white/80 border-t border-[var(--primary)]/20 flex items-center gap-3">
        <input
          type="text"
          value={inputVal}
          onChange={(e) => setInputVal(e.target.value)}
          placeholder="Escribe tu consulta al oráculo..."
          className="flex-1 px-4 py-3 rounded-2xl bg-[#E3E0D2]/50 border border-[var(--primary)]/30 text-xs text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/50"
        />
        <button
          type="submit"
          style={{ backgroundColor: 'var(--primary)' }}
          className="px-5 py-3 rounded-2xl text-white text-xs font-bold shadow-md hover:opacity-90 transition-opacity flex items-center gap-2"
        >
          <Send className="w-4 h-4" />
          <span>Enviar</span>
        </button>
      </form>
    </div>
      {isAccessible && resolvedDescripcion && (
        <p
          data-testid="ayni-component-descripcion"
          className="px-2 text-xs text-[#4A4A48] font-medium"
        >
          {resolvedDescripcion}
        </p>
      )}
    </div>
  );
};
