import { THEME_KEY } from "./theme-key.ts";

try {
  const theme = localStorage.getItem(THEME_KEY);
  if (theme === "light" || theme === "dark") document.documentElement.dataset["theme"] = theme;
} catch {
  // The stylesheet follows the system theme if storage is not available
}
