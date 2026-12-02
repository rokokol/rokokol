export function required<T>(value: T | null | undefined, context: string): T {
  if (value === null || value === undefined) throw new Error(`Missing ${context}`);
  return value;
}

export function element<T extends Element>(
  id: string,
  constructor: abstract new (...args: never[]) => T,
): T {
  const node = document.getElementById(id);
  if (!(node instanceof constructor)) throw new Error(`Invalid or missing element #${id}`);
  return node;
}

export { escapeHtml } from "./html.ts";

export const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

export function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
