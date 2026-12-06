import { initTheme, startCloud } from "./web-kit.ts";
import { element, reducedMotion } from "./dom.ts";
import { loadAlbums, resizeGallery, routeGallery } from "./gallery.ts";
import { initHome, refreshHome, resizeHome, setHomeAlbums, startHomeText, startShots } from "./home.ts";
import { spanWall } from "./projects.ts";
import { THEME_KEY } from "./theme-key.ts";

const views = {
  me: element("view-me", HTMLElement),
  projects: element("view-projects", HTMLElement),
  gallery: element("view-gallery", HTMLElement),
};
const barButtons = [...element("tabs", HTMLElement).querySelectorAll<HTMLButtonElement>("button[data-view]")];
let lastRoute = "";

function route(): void {
  const fallback = document.body.dataset["initialView"] ?? "";
  const [name, albumId, frame] = (location.hash.replace("#", "") || fallback).split("/");
  const view = name === "projects" || name === "gallery" ? name : "me";
  for (const [key, node] of Object.entries(views)) node.hidden = key !== view;
  for (const button of barButtons) button.setAttribute("aria-selected", String(button.dataset["view"] === view));

  if (view === "me") refreshHome();
  if (view === "projects") spanWall();
  if (view === "gallery") routeGallery(albumId, frame);

  const key = `${view}/${albumId ?? ""}`;
  if (key !== lastRoute) {
    lastRoute = key;
    scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
  }
}

for (const button of barButtons) button.addEventListener("click", () => {
  location.hash = `#${button.dataset["view"] ?? ""}`;
});
addEventListener("hashchange", route);

let resizeTimer = 0;
addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    resizeHome();
    resizeGallery();
  }, 160);
});

let cloud: ReturnType<typeof startCloud> | undefined;
initTheme({
  button: element("theme", HTMLButtonElement),
  icon: element("theme-icon", SVGPathElement),
  key: THEME_KEY,
  onChange: () => cloud?.recolor(),
});

try {
  cloud = startCloud(element("cloud", HTMLCanvasElement), { pitch: 6, radius: 170 });
} catch {
  // The page can run without the decorative canvas
}

async function start(): Promise<void> {
  initHome();
  route();
  await startHomeText();
  setHomeAlbums(await loadAlbums());
  if (!views.gallery.hidden) route();
  startShots();
}

void start();
