import { useEffect } from "react";

type ThemeMode = "light";

const THEME_STORAGE_KEY = "axonnic-theme";

export function useTheme() {
  useEffect(() => {
    const root = document.documentElement;
    // Force single light theme mode globally.
    root.classList.remove("dark");
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
  }, []);

  const setTheme = (_nextTheme: "light" | "dark") => {
    const root = document.documentElement;
    root.classList.remove("dark");
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
  };

  return { theme: "light" as ThemeMode, setTheme };
}
