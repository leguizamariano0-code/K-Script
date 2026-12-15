import React from 'react';
import { airScaleUnits, type AirScale } from '../../kscript/uiAst';

export interface AyniAirScaleProps {
  scale?: AirScale;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

export const AyniAirScale: React.FC<AyniAirScaleProps> = ({
  scale,
  className = '',
  style = {},
  children,
}) => {
  const getAirCssValue = (): string => {
    if (!scale) return '1rem';
    const units = airScaleUnits(scale);
    return `${Math.max(4, units * 8)}px`;
  };

  const airValue = getAirCssValue();

  const combinedStyle: React.CSSProperties = {
    padding: airValue,
    gap: airValue,
    ...style,
  };

  return (
    <div
      data-testid="ayni-air-scale"
      style={combinedStyle}
      className={`flex flex-col transition-all ${className}`}
    >
      {children}
    </div>
  );
};
