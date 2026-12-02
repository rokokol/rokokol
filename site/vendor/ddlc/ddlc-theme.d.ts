type ThemeMode = "system" | "light" | "dark";
export function initTheme(options: {
  button: HTMLButtonElement;
  icon: SVGPathElement;
  key: string;
  onChange?: (mode: ThemeMode) => void;
}): { readonly mode: ThemeMode };
