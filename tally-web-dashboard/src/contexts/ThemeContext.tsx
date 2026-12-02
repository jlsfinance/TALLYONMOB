import { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';

const NativeAppearance = registerPlugin<{ setTheme(options: { dark: boolean }): Promise<void> }>('NativeAppearance');

type Theme = 'light' | 'dark' | 'system';

interface ThemeContextType {
    theme: Theme;
    effectiveTheme: 'light' | 'dark';
    toggleTheme: () => void;
    setThemeMode: (mode: Theme) => void;
    isDark: boolean;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: ReactNode }) {
    const [theme, setTheme] = useState<Theme>(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('theme') as Theme;
            if (saved === 'dark' || saved === 'light' || saved === 'system') return saved;
        }
        return 'system';
    });

    const [systemDark, setSystemDark] = useState(() => {
        if (typeof window !== 'undefined') {
            return window.matchMedia('(prefers-color-scheme: dark)').matches;
        }
        return true;
    });

    const effectiveTheme: 'light' | 'dark' = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;

    useEffect(() => {
        const mq = window.matchMedia('(prefers-color-scheme: dark)');
        const handler = (e: MediaQueryListEvent) => setSystemDark(e.matches);
        mq.addEventListener('change', handler);
        return () => mq.removeEventListener('change', handler);
    }, []);

    useEffect(() => {
        localStorage.setItem('theme', theme);
        const root = document.documentElement;
        const dark = effectiveTheme === 'dark';
        if (dark) {
            root.classList.add('dark');
        } else {
            root.classList.remove('dark');
        }
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) {
            meta.setAttribute('content', dark ? '#131314' : '#FFFFFF');
        }
    }, [theme, effectiveTheme]);

    useEffect(() => {
        if (Capacitor.getPlatform() !== 'android') return;
        let current = true;
        void import('@capacitor/status-bar').then(async ({ StatusBar, Style }) => {
            if (!current) return;
            await StatusBar.setStyle({ style: effectiveTheme === 'dark' ? Style.Dark : Style.Light });
            if (current) await StatusBar.setBackgroundColor({ color: effectiveTheme === 'dark' ? '#131314' : '#FFFFFF' });
            if (current) await NativeAppearance.setTheme({ dark: effectiveTheme === 'dark' });
        }).catch(() => {});
        return () => { current = false; };
    }, [effectiveTheme]);

    const toggleTheme = () => {
        setTheme(effectiveTheme === 'dark' ? 'light' : 'dark');
    };

    const setThemeMode = (mode: Theme) => {
        setTheme(mode);
    };

    return (
        <ThemeContext.Provider value={{ theme, effectiveTheme, toggleTheme, setThemeMode, isDark: effectiveTheme === 'dark' }}>
            {children}
        </ThemeContext.Provider>
    );
}

export function useTheme() {
    const context = useContext(ThemeContext);
    if (!context) {
        throw new Error('useTheme must be used within a ThemeProvider');
    }
    return context;
}
