// Home page: the card, the pictures behind it and the decorative text that flows
// around them. Pretext breaks the text into lines; this module feeds it one width
// per line, so the text walks around the pictures instead of a bounding box.

import {
  layoutNextLineRange,
  materializeLineRange,
  prepareWithSegments,
} from "@chenglou/pretext";
import type { LayoutCursor, PreparedTextWithSegments } from "@chenglou/pretext";
import { type Album, fileBase, thumbOf } from "./catalog.ts";
import { element, mulberry32, reducedMotion, required } from "./dom.ts";
import { shuffled } from "./shuffle.ts";

const FLOW_FONT = '12.5px "Mya Nunito"';
const FLOW_LINE = 19;
const FLOW_MIN_GAP = 150;
const FLOW_MAX_LINE = 430;

// ---------- decorative text: notes from the local corpus ----------

const FALLBACK_TEXT =
  "Каза́нь (тат. Казан) — город в России, столица Республики Татарстан, порт на левом берегу реки Волги при впадении в неё реки Казанки. " +
  "Крупнейший по численности населения город в Приволжском федеральном округе и на реке Волге, пятый по численности населения город в стране. " +
  "Один из крупнейших экономических, научных, образовательных, религиозных, досуговых, культурных, финансовых и спортивных центров России. " +
  "Казанский кремль и астрономические обсерватории Казанского федерального университета входят в число объектов Всемирного наследия ЮНЕСКО. " +
  "Самый крупный город России, не являющийся центром федерального округа страны. Исторический центр Казанского ханства, Казанского уезда, Казанской губернии и Татарской АССР. " +
  "Город имеет зарегистрированный бренд «Третья столица России». В 2005 году было отпраздновано тысячелетие Казани. " +
  "Казань неоднократно принимала международные соревнования высокого уровня по различным видам спорта, в том числе XXVII Всемирную летнюю Универсиаду в 2013 году, " +
  "а также ряд матчей чемпионата мира по футболу 2018 года, в 2024 году проводились международные «Игры БРИКС». " +
  "Кроме того, 22—24 октября 2024 года в Казани проходил XVI Саммит БРИКС. В 2014 году в рейтинге сайта о путешествиях TripAdvisor столица Татарстана заняла 8-е место в мире " +
  "и 3-е место в Европе среди развивающихся туристических направлений. В 2017—2018 годах в рейтинге Airbnb Казань заняла 3-е место в рейтинге самых популярных у туристов городов России. " +
  "В 2024 году признана лучшим городом России по оценке качества городского хозяйства. «Спортивная столица» России. " +
  "Указом Президента Российской Федерации от 2 июля 2020 года городу было присвоено звание «Город трудовой доблести».";

// Fragments of my own notes, not a random Wikipedia article: the corpus is local, so
// swapping the text every few seconds costs no traffic at all
type CorpusItem = { readonly text: string; readonly src?: unknown };
let corpus: CorpusItem[] = [];
let corpusIndex = 0;
let flowText = FALLBACK_TEXT;

function isCorpusItem(value: unknown): value is CorpusItem {
  return (
    typeof value === "object" &&
    value !== null &&
    "text" in value &&
    typeof value.text === "string" &&
    value.text.length > 0
  );
}

async function loadCorpus(): Promise<void> {
  try {
    const response = await fetch("assets/corpus.json", { cache: "no-store" });
    const payload: unknown = await response.json();
    corpus = Array.isArray(payload) ? payload.filter(isCorpusItem) : [];
  } catch {
    corpus = [];
  }
  if (!corpus.length) return;
  corpusIndex = 0;
  nextCorpus();
}

function nextCorpus(target = 20000): void {
  if (!corpus.length) return;
  // Notes are joined until the text is surely longer than the page needs, so it never
  // runs out and loops halfway down; a fragment may not come back before the corpus
  // turns over once
  const parts: string[] = [];
  const seen = new Set<unknown>();
  const sources = new Set(corpus.map((item) => item.src));
  let length = 0;
  // The next frame must not depend on where this frame fills its text budget
  corpusIndex = (corpusIndex + 1) % corpus.length;
  let cursor = corpusIndex;
  for (let guard = 0; guard < 400; guard += 1) {
    if (length >= target) break;
    const item = corpus[cursor];
    cursor = (cursor + 1) % corpus.length;
    if (!item?.text) continue;
    // A source may not come back before the corpus has been through once; after that
    // it may, or the text would stop at four notes and stay short
    if (seen.size < sources.size && seen.has(item.src)) continue;
    seen.add(item.src);
    parts.push(item.text);
    length += item.text.length + 1;
  }
  if (parts.length) flowText = parts.join(" ");
}

// ---------- line geometry ----------

export type FlowObstacle = {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly padding?: number;
};

type Gap = { readonly left: number; readonly width: number };

export type FlowOptions = {
  readonly maxRestarts?: number;
  readonly textShift?: number;
  readonly excerpt?: boolean;
  readonly font?: string;
  readonly lineHeight?: number;
};

// Free horizontal runs of a band, with the pictures of that band cut out
function gapsFor(
  obstacles: readonly FlowObstacle[],
  top: number,
  bottom: number,
  width: number,
): Gap[] {
  const spans: [number, number][] = [];
  for (const box of obstacles) {
    if (box.bottom <= top + 1 || box.top >= bottom - 1) continue;
    const padding = box.padding ?? 5;
    spans.push([
      Math.max(0, box.left - padding),
      Math.min(width, box.right + padding),
    ]);
  }
  if (!spans.length) return [{ left: 0, width }];
  spans.sort((a, b) => a[0] - b[0]);
  const gaps: Gap[] = [];
  let cursor = 0;
  for (const [left, right] of spans) {
    if (left > cursor) gaps.push({ left: cursor, width: left - cursor });
    cursor = Math.max(cursor, right);
  }
  if (cursor < width) gaps.push({ left: cursor, width: width - cursor });
  return gaps;
}

let flowKey = "";

// Text split into as many streams as there are columns, cut at word boundaries
function splitInto(text: string, parts: number): string[] {
  if (parts <= 1) return [text];
  const chunks: string[] = [];
  let start = 0;
  for (let index = 1; index < parts; index += 1) {
    let cut = Math.round((text.length * index) / parts);
    const space = text.indexOf(" ", cut);
    if (space > 0) cut = space + 1;
    chunks.push(text.slice(start, cut));
    start = cut;
  }
  chunks.push(text.slice(start));
  return chunks;
}

// Which column each stream takes in this band: the outer gaps when the pictures cut
// the band into pieces, otherwise the one wide gap cut into columns
function assignGaps(gaps: readonly Gap[], lanes: number): (Gap | null)[] {
  if (!gaps.length) return [];
  const out: (Gap | null)[] = new Array<Gap | null>(lanes).fill(null);
  const wide = gaps
    .filter((gap) => gap.width >= FLOW_MIN_GAP)
    .sort((a, b) => a.left - b.left);
  if (!wide.length) return out;
  const first = wide[0];
  const last = wide[wide.length - 1];
  if (wide.length >= lanes) {
    out[0] = first ?? null;
    out[lanes - 1] = last ?? null;
    return out;
  }
  const gap = wide[0];
  if (!gap) return out;
  const gutter = 26;
  const width = (gap.width - gutter * (lanes - 1)) / lanes;
  if (width >= FLOW_MIN_GAP) {
    for (let index = 0; index < lanes; index += 1)
      out[index] = { left: gap.left + index * (width + gutter), width };
    return out;
  }
  out[0] = gap;
  return out;
}

export function paintFlow(
  layer: HTMLElement,
  text: string,
  width: number,
  height: number,
  obstacles: readonly FlowObstacle[],
  {
    maxRestarts = 2,
    textShift = 0,
    excerpt = false,
    font = FLOW_FONT,
    lineHeight = FLOW_LINE,
  }: FlowOptions = {},
): void {
  const lanes = excerpt ? 1 : 2;
  // A hidden layer measures as zero, so the size guard already covers it
  if (!text || width < (excerpt ? 24 : 80) || height < (excerpt ? lineHeight : 120))
    return;

  const key = `${layer.id}|${String(width)}|${String(height)}|${String(obstacles.length)}|${String(Math.round(textShift))}|${String(lanes)}|${text.slice(0, 40)}`;
  if (!excerpt) {
    if (key === flowKey) return;
    flowKey = key;
  }

  const chunks = splitInto(text, lanes);
  // Split and segment once per text: the layout reruns on every scroll step, and doing
  // this work again there costs the frame it should be drawn in
  const preparedKey = `${String(lanes)}|${font}|${text}`;
  let prepared = preparedTexts.get(preparedKey);
  if (!prepared) {
    prepared = [];
    for (const chunk of chunks) {
      try {
        prepared.push(chunk.trim() ? prepareWithSegments(chunk, font) : null);
      } catch {
        prepared.push(null);
      }
    }
    if (preparedTexts.size >= 4) {
      const oldest = preparedTexts.keys().next();
      if (!oldest.done) preparedTexts.delete(oldest.value);
    }
    preparedTexts.set(preparedKey, prepared);
  }
  if (prepared.every((entry) => entry === null)) return;

  // Spans are reused between frames: the text is repainted on every scroll step so
  // that it keeps flowing around the pictures while it runs faster than the page
  let pool = flowPools.get(layer);
  if (!pool) {
    pool = [];
    flowPools.set(layer, pool);
  }
  let used = 0;
  const take = (): HTMLSpanElement => {
    let span = pool[used];
    if (!span) {
      span = document.createElement("span");
      span.style.font = font;
      span.style.lineHeight = `${String(lineHeight)}px`;
      pool.push(span);
      layer.append(span);
    }
    used += 1;
    span.hidden = false;
    return span;
  };

  type LaneState = {
    cursor: LayoutCursor | null;
    restarts: number;
    done: boolean;
  };
  const state: LaneState[] = chunks.map(() => ({
    cursor: null,
    restarts: 0,
    done: false,
  }));
  let y = 0;
  let painted = 0;
  const limit = textShift + height + (excerpt ? -lineHeight : lineHeight);
  while (y <= limit && painted < 1200 && state.some((lane) => !lane.done)) {
    const visible = y - textShift;
    const gaps = gapsFor(obstacles, visible, visible + lineHeight, width);
    let targets: ReadonlyArray<readonly [number, Gap | null]>;
    if (excerpt) {
      targets = gaps
        .filter((gap) => gap.width >= 24)
        .map((gap): readonly [number, Gap] => [0, gap]);
    } else {
      targets = [...assignGaps(gaps, lanes).entries()];
    }
    for (const [lane, target] of targets) {
      const entry = prepared[lane];
      const laneState = state[lane];
      if (!target || !entry || !laneState || laneState.done) continue;
      const room = excerpt
        ? target.width
        : Math.min(target.width, FLOW_MAX_LINE);
      let range = layoutNextLineRange(
        entry,
        room,
        laneState.cursor ?? undefined,
      );
      if (!range && laneState.restarts < maxRestarts) {
        laneState.restarts += 1;
        laneState.cursor = null;
        range = layoutNextLineRange(entry, room);
      }
      if (!range) {
        laneState.done = true;
        continue;
      }
      // Lines above the band still advance the cursor, but their text is never read
      if (visible >= -lineHeight) {
        const line = materializeLineRange(entry, range);
        const span = take();
        span.style.left = `${String(target.left)}px`;
        span.style.top = `${String(visible)}px`;
        span.textContent = excerpt ? line.text.trimEnd() : line.text;
        painted += 1;
      }
      laneState.cursor = range.end;
    }
    y += lineHeight;
  }
  for (let index = used; index < pool.length; index += 1) {
    const span = pool[index];
    if (span) span.hidden = true;
  }
}

const flowPools = new WeakMap<HTMLElement, HTMLSpanElement[]>();
const preparedTexts = new Map<string, (PreparedTextWithSegments | null)[]>();

// ---------- the collage ----------

let albums: Album[] = [];

type AlbumPhoto = { album: Album; photo: Album["photos"][number] };

function pickPanels(): AlbumPhoto[] {
  const target = 5 + Math.floor(Math.random() * 6);
  const pools = shuffled(albums.filter((album) => album.photos.length > 0), Math.random)
    .map((album) => ({ album, photos: shuffled(album.photos, Math.random) }));
  const count = Math.min(target, pools.reduce((total, { photos }) => total + photos.length, 0));
  const picks: AlbumPhoto[] = [];
  // Give each album a turn so large albums do not crowd out small ones
  while (picks.length < count) {
    for (const { album, photos } of pools) {
      const photo = photos.pop();
      if (photo) picks.push({ album, photo });
      if (picks.length === count) break;
    }
  }
  return picks;
}

// A new scatter on every load: the seed is drawn once, so a resize keeps the composition
const layoutSeed = Math.floor(Math.random() * 2147483647);

type PanelBox = { x: number; y: number; w: number; h: number };

// Boxes in fractions: x and width of the stage width, y and height of its height.
// Pictures keep to the two side bands, never overlap each other, and may tuck under
// the card; the arrangement is drawn fresh on every load
function scatterPanels(
  count: number,
  width: number,
  height: number,
  viewHeight: number,
): PanelBox[] {
  const rand = mulberry32(layoutSeed);
  // A frame stays whole at both ends of the scroll: the margin covers its tilt, its
  // hover shadow and the drift of the fastest picture, and no bound stops it midway
  const gutterX = (30 + 0.06 * 260) / width;
  const gutterY = 44 / height;
  const drift = (0.78 * Math.max(0, height - viewHeight)) / height;
  const fit = (box: PanelBox): PanelBox => ({
    x: Math.min(Math.max(box.x, gutterX), Math.max(gutterX, 1 - box.w - gutterX)),
    y: Math.min(
      Math.max(box.y, gutterY),
      Math.max(gutterY, 1 - box.h - drift - gutterY),
    ),
    w: box.w,
    h: box.h,
  });
  // height over width: a panel's height in fractions of the stage height
  const aspect = height / Math.max(1, width);
  const cols = height >= width ? 3 : 4;
  const rows = Math.max(1, Math.ceil(count / cols));
  const cellW = 1 / cols;
  const cellH = 1 / rows;
  const placed: PanelBox[] = [];
  // Neighbours may overlap by a quarter of the smaller picture, which reads as paper
  // taped over paper, but never swallow one another whole
  const overlapsTooMuch = (a: PanelBox, b: PanelBox): boolean => {
    const dx = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const dy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (dx <= 0 || dy <= 0) return false;
    return (dx * dy) / (Math.min(a.w, b.w) * Math.min(a.h, b.h)) > 0.25;
  };
  const touches = (a: PanelBox, b: PanelBox): boolean =>
    a.x < b.x + b.w + 0.006 &&
    b.x < a.x + a.w + 0.006 &&
    a.y < b.y + b.h + 0.006 &&
    b.y < a.y + a.h + 0.006;
  const collides = (a: PanelBox, b: PanelBox): boolean =>
    touches(a, b) && overlapsTooMuch(a, b);
  // The card stays readable: a picture may tuck under it, but not disappear there
  const cardZone: PanelBox = { x: 0.19, y: 0, w: 0.62, h: 0.34 };
  const share = (a: PanelBox, b: PanelBox): number => {
    const dx = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const dy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (dx <= 0 || dy <= 0) return 0;
    return (dx * dy) / (a.w * a.h);
  };

  // One picture per cell of a grid over the whole page, then jitter inside the cell:
  // the spread stays even but no two rows look alike
  for (let index = 0; index < count; index += 1) {
    const col = index % cols;
    const row = Math.floor(index / cols);
    let w = 0.16 + rand() * 0.1;
    let box: PanelBox | null = null;
    for (let attempt = 0; attempt < 900 && !box; attempt += 1) {
      if (attempt > 0 && attempt % 150 === 0) w *= 0.93;
      const h = w / aspect + 0.018;
      const x =
        col * cellW - 0.3 * w + rand() * Math.max(0.001, cellW - 0.1 * w);
      const y =
        row * cellH - 0.3 * h + rand() * Math.max(0.001, cellH - 0.1 * h);
      const candidate = { x, y, w, h };
      if (share(candidate, cardZone) > 0.15) continue;
      if (placed.some((other) => collides(candidate, other))) continue;
      box = candidate;
    }
    placed.push(
      fit(
        box ?? {
          x: col * cellW,
          y: row * cellH,
          w,
          h: w / aspect + 0.018,
        },
      ),
    );
  }
  return placed;
}

function homeStage(): HTMLElement {
  return required(document.querySelector<HTMLElement>(".me-stage"), "home stage");
}

function flowLayer(): HTMLElement {
  return element("flow", HTMLDivElement);
}

function panelsLayer(): HTMLElement {
  return element("panels", HTMLDivElement);
}

function meCard(): HTMLElement {
  return element("me-card", HTMLElement);
}

function meView(): HTMLElement {
  return element("view-me", HTMLElement);
}

function buildPanels(): void {
  const photos = pickPanels();
  const stage = homeStage();
  const boxes = scatterPanels(
    photos.length,
    stage.clientWidth || 1200,
    stage.clientHeight || 900,
    innerHeight,
  );
  const angler = mulberry32(layoutSeed ^ 0x5bf03635);
  const fragment = document.createDocumentFragment();
  photos.forEach(({ album, photo }, index) => {
    const box = boxes[index];
    if (!box) return;
    const panel = document.createElement("div");
    panel.className = "panel";
    panel.style.setProperty("--panel-x", `${box.x * 100}cqw`);
    panel.style.setProperty("--panel-y", `${box.y * 100}cqh`);
    panel.style.setProperty("--panel-width", `${box.w * 100}cqw`);
    const depth = 0.6 + angler() * 0.9;
    const speed = 0.6 + angler() * 0.18;
    panel.style.setProperty("--d", depth.toFixed(2));
    panel.style.setProperty("--rot", `${(angler() * 12 - 6).toFixed(1)}deg`);
    panel.style.setProperty("--speed", speed.toFixed(3));
    panel.dataset["depth"] = depth.toFixed(2);
    panel.dataset["speed"] = speed.toFixed(3);
    panel.style.setProperty("--bob", `${String(4 + (index % 4) * 0.7)}s`);
    panel.style.setProperty("--delay", `${String(index * 0.06)}s`);

    const inner = document.createElement("figure");
    inner.className = "panel-inner";

    const image = document.createElement("img");
    image.src = thumbOf(album, photo.file);
    image.alt = "";
    image.loading = "eager";
    image.decoding = "async";

    const caption = document.createElement("figcaption");
    caption.className = "panel-cap";
    caption.textContent = photo.title || fileBase(photo.file);

    inner.append(image, caption);
    panel.append(inner);
    fragment.append(panel);
  });
  panelsLayer().replaceChildren(fragment);
  measurePanels();
}

type PanelBoxInStage = {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly depth: number;
  readonly speed: number;
};

// The frames move only by transform, so their layout boxes are read once per layout
// and the drift is added in the arithmetic: a rectangle per frame would force a
// synchronous layout of the whole text layer on every scroll step
let panelBoxes: PanelBoxInStage[] = [];

function measurePanels(): void {
  panelBoxes = [...panelsLayer().children].flatMap((panel) => {
    if (!(panel instanceof HTMLElement)) return [];
    return [{
      left: panel.offsetLeft,
      top: panel.offsetTop,
      right: panel.offsetLeft + panel.offsetWidth,
      bottom: panel.offsetTop + panel.offsetHeight,
      depth: Number(panel.dataset["depth"] ?? 1),
      speed: Number(panel.dataset["speed"] ?? 0.68),
    }];
  });
}

function paintCollage(shift = 0, textShift = shift * TEXT_SPEED): void {
  const stage = homeStage();
  const flow = flowLayer();
  const width = stage.clientWidth;
  const height = flow.clientHeight;
  if (!width || !height) return;

  // Each picture drifts at its own speed, and the pointer tilts it, so the text has to
  // aim at where it is now
  const stageBox = stage.getBoundingClientRect();
  const stageStyle = getComputedStyle(stage);
  const tiltX = Number(stageStyle.getPropertyValue("--collage-tilt-x")) * 10;
  const tiltY = Number(stageStyle.getPropertyValue("--collage-tilt-y")) * 10;
  const obstacles: FlowObstacle[] = panelBoxes.map((box) => {
    const left = tiltX * box.depth;
    const top = tiltY * box.depth + shift * box.speed;
    return {
      left: box.left + left,
      top: box.top + top,
      right: box.right + left,
      bottom: box.bottom + top,
    };
  });
  const cardBox = meCard().getBoundingClientRect();
  obstacles.push({
    left: cardBox.left - stageBox.left,
    top: cardBox.top - stageBox.top,
    right: cardBox.right - stageBox.left,
    bottom: cardBox.bottom - stageBox.top,
  });
  paintFlow(flow, flowText, width, height, obstacles, { textShift });
}

// Three depths under the page: the card moves with it, each picture drifts on its
// own speed, and the text sweeps fastest, laid out again every frame so it keeps
// flowing around whatever it crosses
const TEXT_SPEED = 1.9;
let lastTextShift: number | null = null;
let fontsReady = false;

function parallax(): void {
  if (meView().hidden || !fontsReady) return;
  // Reduced motion takes the movement away, never the decoration itself
  // The drift follows the page, not the view's top: the view starts below the header, so
  // its top stops moving while the page can still scroll, and that would change the
  // pictures' speed on the last stretch to the top
  const shift = reducedMotion
    ? 0
    : Math.max(0, Math.min(scrollY, meView().offsetHeight - innerHeight));
  panelsLayer().style.setProperty(
    "--scroll-shift",
    reducedMotion ? "0" : String(shift),
  );
  const textShift = shift * TEXT_SPEED;
  if (lastTextShift !== null && Math.abs(textShift - lastTextShift) < 3) return;
  lastTextShift = textShift;
  paintCollage(shift, textShift);
}

let scrollFrame = 0;

function onScroll(): void {
  if (!scrollFrame)
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      parallax();
    });
}

function tiltStage(): void {
  if (reducedMotion) return;
  const stage = homeStage();
  stage.addEventListener("pointermove", (event) => {
    const box = stage.getBoundingClientRect();
    stage.style.setProperty(
      "--collage-tilt-x",
      String(((event.clientX - box.left) / box.width - 0.5) * 2),
    );
    stage.style.setProperty(
      "--collage-tilt-y",
      String(((event.clientY - box.top) / box.height - 0.5) * 2),
    );
  });
  stage.addEventListener("pointerleave", () => {
    stage.style.setProperty("--collage-tilt-x", "0");
    stage.style.setProperty("--collage-tilt-y", "0");
  });
}

// The card stays in the middle of the screen while the text and the pictures behind it
// move; a card taller than the screen cannot be held that way, so it scrolls normally
function placeCard(): void {
  const card = meCard();
  const room = innerHeight - 24;
  const height = card.offsetHeight;
  if (height <= room) {
    card.style.position = "sticky";
    card.style.setProperty(
      "--card-top",
      `${String(Math.max(12, Math.round((innerHeight - height) / 2)))}px`,
    );
  } else {
    card.style.position = "relative";
    card.style.removeProperty("--card-top");
  }
}

// A strip of the album's prints sits in the head of the big projects and swaps on a
// timer, so it never shows the same set twice
export function startShots(): void {
  const box = document.getElementById("shots");
  const album = albums.find((item) => item.photos.length > 0);
  if (!box || !album) return;
  const photos = album.photos;

  const slots = [0, 1, 2].map((index) => {
    const slot = document.createElement("span");
    slot.className = "shot";
    slot.style.setProperty("--i", String(index));
    slot.style.setProperty("--rot", `${String((index - 1) * 3.2)}deg`);
    const image = document.createElement("img");
    image.alt = "";
    slot.append(image);
    box.append(slot);
    return { slot, image };
  });

  const swap = (): void => {
    for (const { slot, image } of slots) {
      const photo = photos[Math.floor(Math.random() * photos.length)];
      if (!photo) continue;
      image.src = thumbOf(album, photo.file);
      slot.classList.remove("shot-in");
      void slot.getBoundingClientRect();
      slot.classList.add("shot-in");
    }
  };
  swap();
  setInterval(swap, 4200);
}

export function initHome(): void {
  tiltStage();
  placeCard();
  addEventListener("scroll", onScroll, { passive: true });
}

export function refreshHome(): void {
  lastTextShift = null;
  if (!meView().hidden) parallax();
}

export function resizeHome(): void {
  flowKey = "";
  lastTextShift = null;
  measurePanels();
  placeCard();
  if (!meView().hidden) parallax();
}

export function setHomeAlbums(next: Album[]): void {
  albums = next;
  buildPanels();
  if (!meView().hidden) {
    lastTextShift = null;
    parallax();
  }
}

export async function startHomeText(): Promise<void> {
  await document.fonts.load(FLOW_FONT).catch(() => undefined);
  await document.fonts.ready.catch(() => undefined);
  fontsReady = true;
  await loadCorpus();
  if (!corpus.length) {
    // Offline: the single paragraph below would leave the page half empty, so it is
    // repeated to the length the corpus would have had
    flowText = FALLBACK_TEXT.repeat(6);
  }
  lastTextShift = null;
  parallax();

  // The first frame after the fonts land sometimes measures before the panel boxes
  // settle, which leaves the page short of text; one more pass fixes it
  requestAnimationFrame(() => {
    lastTextShift = null;
    if (!meView().hidden) parallax();
  });

  // The text on the background is swapped on a timer; the corpus is local
  setInterval(() => {
    nextCorpus();
    flowKey = "";
    lastTextShift = null;
    if (!meView().hidden) parallax();
  }, 1000);
}
