import { createContext, useContext, type ReactNode } from 'react';

const FloatingLabelsContext = createContext(false);

export function FloatingLabelsProvider({
  enabled = true,
  children,
}: {
  enabled?: boolean;
  children: ReactNode;
}) {
  return (
    <FloatingLabelsContext.Provider value={enabled}>{children}</FloatingLabelsContext.Provider>
  );
}

export function useFloatingLabels(override?: boolean): boolean {
  const fromContext = useContext(FloatingLabelsContext);
  return override ?? fromContext;
}
