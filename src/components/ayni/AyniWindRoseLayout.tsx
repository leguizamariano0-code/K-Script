import React from 'react';
import { getWindRoseSlot, type WindRoseLayout, type WindRoseSlot, type UiContent } from '../../kscript/uiAst';
import { AyniContentRenderer } from './AyniContentRenderer';
import { AyniAirScale } from './AyniAirScale';

export interface AyniWindRoseLayoutProps {
  layout?: WindRoseLayout;
  className?: string;
}

export const AyniWindRoseLayout: React.FC<AyniWindRoseLayoutProps> = ({
  layout,
  className = '',
}) => {
  if (!layout) return null;

  const getSlotAlignClass = (align?: string): string => {
    switch (align?.toLowerCase()) {
      case 'centro':
      case 'center':
        return 'items-center justify-center text-center';
      case 'derecha':
      case 'right':
        return 'items-end justify-end text-right';
      case 'izquierda':
      case 'left':
      case 'space-between':
      case 'espaciado':
        return 'items-start justify-between';
      default:
        return 'items-start justify-start';
    }
  };

  const renderSlotContent = (slot: WindRoseSlot) => {
    const content: UiContent | undefined = getWindRoseSlot(layout, slot);
    if (!content || content.items.length === 0) return null;

    const alignMod = content.modifiers.find((m) => m.key === 'alinear' || m.key === 'align');
    const alignClass = getSlotAlignClass(alignMod?.value);

    return (
      <AyniAirScale
        className={`w-full h-full p-4 rounded-2xl bg-white/70 backdrop-blur-md border border-[#af9aca]/30 shadow-sm flex flex-col ${alignClass}`}
      >
        <div className="flex flex-col gap-2 w-full">
          {content.items.map((item, idx) => {
            if (item.kind === 'Text') {
              return (
                <AyniContentRenderer
                  key={idx}
                  content={item.text}
                  className="text-xs font-semibold text-[#1D1D1B]"
                />
              );
            }
            if (item.kind === 'Widget') {
              return (
                <div
                  key={idx}
                  className="px-3 py-2 rounded-xl bg-[#E3E0D2]/50 border border-[#af9aca]/20 text-xs font-mono font-bold flex items-center justify-between gap-2"
                >
                  <span>{item.label}</span>
                  {item.options && item.options.length > 0 && (
                    <span className="text-[10px] text-[#1D1D1B]/60">
                      [{item.options.join(', ')}]
                    </span>
                  )}
                </div>
              );
            }
            if (item.kind === 'Air') {
              return (
                <div
                  key={idx}
                  style={{ width: `${Math.max(8, item.dashes * 8)}px` }}
                  className="h-px bg-[#af9aca]/40 my-1"
                />
              );
            }
            return null;
          })}
        </div>
      </AyniAirScale>
    );
  };

  const hasWest = Boolean(getWindRoseSlot(layout, 'West') || getWindRoseSlot(layout, 'WestTotal'));
  const hasEast = Boolean(getWindRoseSlot(layout, 'East'));

  return (
    <div
      data-testid="ayni-wind-rose-layout"
      className={`grid grid-cols-1 md:grid-cols-12 gap-4 w-full p-4 ${className}`}
    >
      {getWindRoseSlot(layout, 'North') && (
        <div className="md:col-span-12">{renderSlotContent('North')}</div>
      )}
      {getWindRoseSlot(layout, 'NorthSub') && (
        <div className="md:col-span-12">{renderSlotContent('NorthSub')}</div>
      )}
      {getWindRoseSlot(layout, 'West') && (
        <div className="md:col-span-3">{renderSlotContent('West')}</div>
      )}
      {getWindRoseSlot(layout, 'WestTotal') && (
        <div className="md:col-span-3">{renderSlotContent('WestTotal')}</div>
      )}
      <div
        className={`${
          hasWest ? (hasEast ? 'md:col-span-6' : 'md:col-span-9') : hasEast ? 'md:col-span-9' : 'md:col-span-12'
        }`}
      >
        {renderSlotContent('Center') ?? (
          <div className="p-8 rounded-2xl bg-white/60 backdrop-blur-md border border-[#af9aca]/30 text-center text-xs text-[#1D1D1B]/60 font-mono">
            [Stage Central Vacío]
          </div>
        )}
      </div>
      {getWindRoseSlot(layout, 'East') && (
        <div className="md:col-span-3">{renderSlotContent('East')}</div>
      )}
      {getWindRoseSlot(layout, 'South') && (
        <div className="md:col-span-12">{renderSlotContent('South')}</div>
      )}
    </div>
  );
};
