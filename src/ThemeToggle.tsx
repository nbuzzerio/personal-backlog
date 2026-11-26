import { useState, useSyncExternalStore } from 'react';

const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');

function subscribeToSystemTheme(onChange: () => void) {
  systemTheme.addEventListener('change', onChange);
  return () => systemTheme.removeEventListener('change', onChange);
}

function systemPrefersDark() {
  return systemTheme.matches;
}

export function ThemeToggle() {
  const root = document.documentElement;
  const [preference, setPreference] = useState(() => root.dataset.theme);
  const systemDark = useSyncExternalStore(
    subscribeToSystemTheme,
    systemPrefersDark,
  );
  const dark = preference ? preference === 'dark' : systemDark;
  const nextTheme = dark ? 'light' : 'dark';
  const label = `Switch to ${nextTheme} mode`;

  function toggleTheme() {
    root.dataset.theme = nextTheme;
    setPreference(nextTheme);
    try {
      const key = root.dataset.themeKey;
      if (key) localStorage.setItem(key, nextTheme);
    } catch {
      // The selected theme still applies for this page session.
    }
  }

  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={label}
      title={label}
      onClick={toggleTheme}
    >
      <svg
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {dark ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5" />
          </>
        ) : (
          <path d="M21 13.2A9 9 0 0 1 10.8 3 9 9 0 1 0 21 13.2Z" />
        )}
      </svg>
    </button>
  );
}
