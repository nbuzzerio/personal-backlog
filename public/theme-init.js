// Apply an explicit preference before the stylesheet can render the page.
try {
  const root = document.documentElement;
  const theme = localStorage.getItem(root.dataset.themeKey);
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
} catch {
  // The stylesheet follows the system preference when storage is unavailable.
}
