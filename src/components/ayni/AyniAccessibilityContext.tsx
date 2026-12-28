import React, { createContext, useContext } from 'react';

export interface AyniAccessibilityContextValue {
  accessibleMode: boolean;
}

export const AyniAccessibilityContext = createContext<AyniAccessibilityContextValue>({
  accessibleMode: false,
});

export interface AyniAccessibilityProviderProps {
  accessibleMode: boolean;
  children: React.ReactNode;
}

export const AyniAccessibilityProvider: React.FC<AyniAccessibilityProviderProps> = ({
  accessibleMode,
  children,
}) => (
  <AyniAccessibilityContext.Provider value={{ accessibleMode }}>
    {children}
  </AyniAccessibilityContext.Provider>
);

export function useAyniAccessibleMode(override?: boolean): boolean {
  const ctx = useContext(AyniAccessibilityContext);
  return override !== undefined ? override : ctx.accessibleMode;
}
