import { createContext, useContext, useState, type ReactNode } from 'react';
import { Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { vi } from '@/lib/i18n/vi';
import { PwaStatus } from '@/components/PwaStatus';
import { ToastRegion } from '@/components/ToastRegion';
import { platform } from '@/platform';

const ThemeContext = createContext<{ dark: boolean; toggle: () => void } | undefined>(undefined);
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [dark, setDark] = useState(() => platform.themePreference.get() === 'dark');
  const toggle = () => {
    const next = !dark;
    setDark(next);
    platform.themePreference.set(next ? 'dark' : 'light');
  };
  return (
    <ThemeContext.Provider value={{ dark, toggle }}>
      <div className={dark ? 'app-theme dark' : 'app-theme'}>
        {children}
        <ToastRegion />
        <PwaStatus />
      </div>
    </ThemeContext.Provider>
  );
}
export function useTheme() {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error('ThemeProvider is required.');
  return theme;
}
export function ThemeToggle() {
  const { dark, toggle } = useTheme();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={dark ? vi.lightTheme : vi.darkTheme}
      onClick={toggle}
    >
      {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </Button>
  );
}
