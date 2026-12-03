import MarkdownIt, { type Options, type Renderer, type Token } from "markdown-it";
import { fullOf, parseAlbums, textFormat, thumbOf, viewOf, type Album, type AlbumEntry } from "./catalog.ts";
import { element, escapeHtml, mulberry32, required } from "./dom.ts";
import { shuffled } from "./shuffle.ts";
import { paintFlow } from "./home.ts";

const MONTHS = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];

// "2026-08-01 01:21" reads as "1 августа 2026, 01:21"; a value this function cannot
// read is printed as it came
function formatDate(value: string | undefined): string {
  const [date = "", time] = (value ?? "").split(" ");
  const parts = date.split("-").map(Number);
  const year = parts[0] ?? 0;
  const month = parts[1] ?? 0;
  const day = parts[2] ?? 0;
  const monthName = MONTHS[month - 1];
  if (!year || !monthName) return value ?? "";
  return `${day} ${monthName} ${year}${time ? `, ${time}` : ""}`;
}

function formatBytes(bytes: number | undefined): string {
  if (!bytes) return "";
  // small prints are read in kilobytes: 0,1 МБ says less than 85 КБ
  if (bytes < 1048576) return `${Math.round(bytes / 1024)} КБ`;
  return `${(bytes / 1048576).toFixed(1).replace(".", ",")} МБ`;
}

function plural(count: number, one: string, few: string, many: string): string {
  const ten = count % 10;
  const hundred = count % 100;
  if (ten === 1 && hundred !== 11) return one;
  if (ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14)) return few;
  return many;
}

// The album data lives in albums.json beside the page, so the pictures and the words
// can change without touching this file. A failed read leaves the folders empty and says
// so, instead of carrying a second copy of the data here
let ALBUMS: Album[] = [];
// The first route paints the shelf before albums.json arrives, and an empty shelf then
// means "not yet", not "broken"
let albumsState: "loading" | "ready" | "failed" = "loading";

export async function loadAlbums(): Promise<Album[]> {
  try {
    const response = await fetch("albums.json", { cache: "no-store" });
    const data: unknown = await response.json();
    ALBUMS = parseAlbums(data);
    albumsState = "ready";
  } catch {
    ALBUMS = [];
    albumsState = "failed";
  }
  renderAlbums();
  return ALBUMS;
}

// Three prints at random: the folder is a folder, and what lies on top of it changes with
// every visit, so the shelf never looks arranged
function threePrints(photos: readonly AlbumEntry[]): AlbumEntry[] {
  const pool = [...photos];
  const picked: AlbumEntry[] = [];
  while (picked.length < 3 && pool.length) {
    picked.push(...pool.splice(Math.floor(Math.random() * pool.length), 1));
  }
  return picked;
}

function renderAlbums(): void {
  if (albumsState === "loading") {
    albumGrid.innerHTML = '<p class="note">открываю папки…</p>';
    return;
  }
  if (!ALBUMS.length) {
    albumGrid.innerHTML =
      albumsState === "failed"
        ? '<p class="note error">альбомы не прочитались: albums.json рядом со страницей не открылся</p>'
        : '<p class="note">альбомов пока нет</p>';
    return;
  }
  albumGrid.innerHTML = ALBUMS.map((album, index) => {
    const photos = album.photos.length;
    const texts = album.texts.length;
    const label: string =
      [
        photos && `${photos} ${plural(photos, "кадр", "кадра", "кадров")}`,
        texts && `${texts} ${plural(texts, "текст", "текста", "текстов")}`,
      ]
        .filter(Boolean)
        .join(" · ") || "пока пусто";
    // A folder shows three prints drawn from the album. The widest of them goes in front and
    // sets the shape of the pocket, so every print keeps its own proportion and the two
    // behind only show their paper edges
    const top = threePrints(album.entries);
    const wide = (photo: AlbumEntry): number => (photo.w || 3) / (photo.h || 2);
    top.sort((left, right) => wide(right) - wide(left));
    const front = top[0];
    const ratio = front?.w && front.h ? `${front.w} / ${front.h}` : "1";
    const stack = [...top]
      .reverse()
      .map((photo) => {
        const format = textFormat(photo.file);
        return format
          ? `<span class="gallery-text-preview">.${format}</span>`
          : `<img src="${escapeHtml(thumbOf(album, photo.file))}" style="aspect-ratio: ${photo.w || 3} / ${photo.h || 2}" alt="" loading="lazy" decoding="async">`;
      })
      .join("");
    return `<button class="folder${album.entries.length ? "" : " is-empty"}" type="button" data-album="${escapeHtml(album.id)}" aria-label="открыть папку ${escapeHtml(album.title)}">
      <span class="folder-back" aria-hidden="true"></span>
      <span class="folder-tab" aria-hidden="true">${String(index + 1).padStart(2, "0")}</span>
      <span class="folder-photo" style="--cover: ${ratio}" aria-hidden="true">${stack}</span>
      <span class="folder-front" aria-hidden="true"><span class="folder-label"><strong>${escapeHtml(album.title)}</strong><em>${label}</em></span></span>
    </button>`;
  }).join("");
}

const albumGrid = element("albums", HTMLElement);
const albumList = element("album-list", HTMLElement);
const albumView = element("album-view", HTMLElement);
const board = element("board", HTMLElement);
const strip = element("board-strip", HTMLElement);
const albumTitle = element("album-title", HTMLElement);
const albumNote = element("album-note", HTMLElement);
const pagePrev = element("page-prev", HTMLButtonElement);
const pageNext = element("page-next", HTMLButtonElement);
const pageCounter = element("page-count", HTMLElement);
const pageDots = element("page-dots", HTMLElement);
const boardFoot = element("board-foot", HTMLElement);
const viewGallery = element("view-gallery", HTMLElement);

type TextPreview = {
  ink: HTMLElement;
  label: HTMLElement;
  url: string;
  format: "txt" | "md";
  excerpt: string;
};

const textPreviews = new WeakMap<Element, TextPreview>();
const previewResize = new ResizeObserver((entries) => {
  for (const { target } of entries) paintTextPreview(target);
});
const previewVisible = new IntersectionObserver(
  (entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      previewVisible.unobserve(target);
      void loadTextPreview(target);
    }
  },
  { root: board },
);

const labelRaster = required(
  document.createElement("canvas").getContext("2d", { willReadFrequently: true }),
  "a 2d canvas context for label outlines",
);

type Obstacle = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  padding: number;
};

function contourOfLabel(label: HTMLElement, ink: HTMLElement): Obstacle[] {
  if (!label.clientWidth || !label.clientHeight) return [];
  const style = getComputedStyle(label);
  const stroke = Number.parseFloat(style.getPropertyValue("--label-outline")) || 0;
  const margin = Math.ceil(stroke / 2);
  const width = label.clientWidth + 2 * margin;
  const height = label.clientHeight + 2 * margin;
  labelRaster.canvas.width = width;
  labelRaster.canvas.height = height;
  labelRaster.translate(margin, margin);
  labelRaster.textAlign = "center";
  labelRaster.lineJoin = "round";
  if (stroke) labelRaster.lineWidth = stroke;
  for (const row of label.children) {
    if (!(row instanceof HTMLElement)) continue;
    const rowStyle = getComputedStyle(row);
    const text = row.textContent;
    const baselineNode = row.firstElementChild;
    if (!(baselineNode instanceof HTMLElement)) continue;
    const baseline = row.offsetTop + baselineNode.offsetTop;
    labelRaster.font = `${rowStyle.fontStyle} ${rowStyle.fontWeight} ${rowStyle.fontSize} ${rowStyle.fontFamily}`;
    if (
      rowStyle.direction === "ltr" ||
      rowStyle.direction === "rtl" ||
      rowStyle.direction === "inherit"
    )
      labelRaster.direction = rowStyle.direction;
    if (row.scrollWidth > row.clientWidth) {
      const { actualBoundingBoxAscent, actualBoundingBoxDescent } =
        labelRaster.measureText(`${text}…`);
      labelRaster.fillRect(
        row.offsetLeft - margin,
        baseline - actualBoundingBoxAscent - margin,
        row.clientWidth + 2 * margin,
        actualBoundingBoxAscent + actualBoundingBoxDescent + 2 * margin,
      );
    } else {
      const center = row.offsetLeft + row.clientWidth / 2;
      if (stroke) labelRaster.strokeText(text, center, baseline);
      labelRaster.fillText(text, center, baseline);
    }
  }

  const { data } = labelRaster.getImageData(0, 0, width, height);
  const left = label.offsetLeft - ink.offsetLeft - margin;
  const top = label.offsetTop - ink.offsetTop - margin;
  const obstacles: Obstacle[] = [];
  for (let y = 0; y < height; y += 1) {
    let start = -1;
    for (let x = 0; x <= width; x += 1) {
      const occupied = x < width && (data[(y * width + x) * 4 + 3] ?? 0) > 0;
      if (occupied && start < 0) start = x;
      if (occupied || start < 0) continue;
      obstacles.push({
        left: left + start,
        right: left + x,
        top: top + y - 2,
        bottom: top + y + 3,
        padding: 2,
      });
      start = -1;
    }
  }
  return obstacles;
}

function paintTextPreview(preview: Element): void {
  const data = textPreviews.get(preview);
  if (!data) return;
  const { ink, label, excerpt } = data;
  if (!excerpt || !ink.clientWidth) return;
  const obstacles = contourOfLabel(label, ink);
  const style = getComputedStyle(ink);
  paintFlow(ink, excerpt, ink.clientWidth, ink.clientHeight, obstacles, {
    excerpt: true,
    maxRestarts: 0,
    font: `${style.fontSize} ${style.fontFamily}`,
    lineHeight: Number.parseFloat(style.lineHeight),
  });
}

async function loadTextPreview(preview: Element): Promise<void> {
  const data = textPreviews.get(preview);
  if (!data) return;
  try {
    const source = (await readGalleryText(data.url)).slice(0, 2400);
    if (data.format === "md") {
      const snippet = document.createElement("template");
      snippet.innerHTML = renderMarkdown(source, data.url);
      data.excerpt = snippet.content.textContent.trim();
    } else {
      data.excerpt = source.trim();
    }
    if (preview.isConnected) previewResize.observe(preview);
  } catch {
    return;
  }
}

function makeTextPreview(album: Album, entry: AlbumEntry, format: "txt" | "md"): HTMLElement {
  const preview = document.createElement("span");
  preview.className = "gallery-text-preview";
  const ink = document.createElement("span");
  ink.className = "gallery-text-ink";
  ink.setAttribute("aria-hidden", "true");
  const label = document.createElement("span");
  label.className = "gallery-text-label";
  const addLabelRow = (tag: "span" | "strong", text: string): HTMLElement => {
    const row = document.createElement(tag);
    const baseline = document.createElement("span");
    baseline.className = "gallery-text-baseline";
    baseline.setAttribute("aria-hidden", "true");
    row.append(baseline, text);
    label.append(row);
    return row;
  };
  if (entry.title && entry.title !== entry.file) addLabelRow("strong", entry.title);
  const fileRow = addLabelRow("span", entry.file);
  fileRow.className = "gallery-text-file";
  preview.append(ink, label);
  const url = new URL(fullOf(album, entry.file), document.baseURI).href;
  textPreviews.set(preview, { ink, label, url, format, excerpt: "" });
  previewVisible.observe(preview);
  return preview;
}

function clearBoard(): void {
  previewVisible.disconnect();
  previewResize.disconnect();
  strip.replaceChildren();
}

// The frame around a print costs this much in each direction. The numbers follow
// .board .photo: 5px of paper on each side, 19px below the picture, and a 2px border
const FRAME_X = 14;
const FRAME_Y = 28;

// A sheet carries a different number of prints every time the folder is opened: the plan
// is drawn from the visit's own seed, so leafing back to a sheet shows it as it was
const SHEET_SIZE: Readonly<Record<"wide" | "narrow", readonly [number, number]>> = {
  wide: [2, 4],
  narrow: [2, 3],
};

// How the prints of one sheet sit on it: a layout per count, as columns and rows. One print
// takes the whole sheet, two sit side by side, three or four fill a square of two by two,
// five and six take two rows of three. A portrait sheet puts them all in one column
const SHEET_GRID: Readonly<Record<number, readonly [number, number]>> = {
  1: [1, 1],
  2: [2, 1],
  3: [2, 2],
  4: [2, 2],
  5: [3, 2],
  6: [3, 2],
};

type SheetRange = { start: number; count: number };

let openAlbum: Album | null = null;
let page = 0;
let boardSeed = 0;
let sheetRanges: SheetRange[] = [];
let builtOrientation = false;

function hashSeed(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

// Sheets of a hand-made board differ in length; the last one is never too thin to be a
// sheet, so the shortfall is taken back from the sheet before it
function planSheets(total: number, [min, max]: readonly [number, number], rand: () => number): number[] {
  if (!total) return [0];
  const plan: number[] = [];
  let left = total;
  while (left > 0) {
    let take = Math.min(left, min + Math.floor(rand() * (max - min + 1)));
    const rest = left - take;
    if (rest > 0 && rest < min) {
      take = left - min;
      if (take < min) take = left;
    }
    plan.push(take);
    left -= take;
  }
  return plan;
}

// A sheet is cut into uneven cells, and each print is fitted into its own cell with room
// to spare and then pushed off centre. The fit is resolved on both sides, so a print never
// leaves its cell, and the tilt is paid for out of the same room before the print is
// placed, so two prints cannot touch. The seed comes from the album, the visit and the
// sheet number, which keeps a sheet as it was until the folder is opened again
function scatter(photos: readonly AlbumEntry[], nodes: HTMLElement[], seed: string): void {
  const width = board.clientWidth;
  const height = board.clientHeight;
  if (!width || !height || !nodes.length) return;
  const pad = Math.round(Math.min(34, Math.max(16, width * 0.03)));
  const areaW = width - pad * 2;
  const areaH = height - pad * 2;
  const rand = mulberry32(hashSeed(`${seed}|${nodes.length}`));

  const portrait = height > width;
  const grid: readonly [number, number] = portrait
    ? [1, nodes.length]
    : SHEET_GRID[nodes.length] ?? [3, Math.ceil(nodes.length / 3)];
  let [columns, rows] = grid;

  // A row shorter than a print plus its paper and its gap would hold a stamp, so the rows
  // are merged into wider ones instead
  const rowLimit = Math.max(1, Math.floor(areaH / 120));
  if (rows > rowLimit) {
    rows = rowLimit;
    columns = Math.ceil(nodes.length / rows);
  }

  const rowWeights = Array.from(
    { length: rows },
    () => 1 / rows + (rand() - 0.5) * (0.36 / rows),
  );
  const rowTotal = rowWeights.reduce((sum, value) => sum + value, 0);
  const rowEdge: number[] = [];
  let walked = 0;
  for (const weight of rowWeights) {
    rowEdge.push(walked / rowTotal);
    walked += weight;
  }
  // every row splits its width on its own, which is what keeps the sheet from reading
  // as a table; the weights are drawn near one so no cell can fall too thin and leave a
  // print the size of a stamp
  const splits = Array.from({ length: rows }, (): number[] => {
    if (columns === 1) return [1];
    const weights = Array.from(
      { length: columns },
      () => 1 + (rand() - 0.5) * 0.4,
    );
    const total = weights.reduce((sum, value) => sum + value, 0);
    return weights.map((value) => value / total);
  });

  // The height a print can slide through is cut into one band per print of its row and
  // handed out in random order, so a row spreads down the sheet instead of bunching at
  // the top, and two sheets do not spread the same way
  const rowCount = (row: number): number => Math.min(columns, nodes.length - row * columns);
  const bands = Array.from({ length: rows }, (_, row) => {
    const order = Array.from({ length: rowCount(row) }, (_, index) => index);
    for (let index = order.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(rand() * (index + 1));
      const first = order[index] ?? index;
      order[index] = order[swap] ?? swap;
      order[swap] = first;
    }
    return order;
  });

  nodes.forEach((node, index) => {
    const photo = photos[index];
    const row = Math.floor(index / columns);
    const column = index % columns;
    const fraction = splits[row] ?? [];
    const cellW = (fraction[column] ?? 0) * areaW;
    const cellH = ((rowWeights[row] ?? 0) / rowTotal) * areaH;
    const cellX =
      fraction.slice(0, column).reduce((sum, value) => sum + value, 0) * areaW;
    const cellY = (rowEdge[row] ?? 0) * areaH;

    const gap = Math.max(8, Math.min(18, Math.min(cellW, cellH) * 0.04));
    const ratio = (photo?.w || 3) / (photo?.h || 2);
    const shrink = 0.9 + rand() * 0.1;
    const tilt = (rand() - 0.5) * 6;
    const sine = Math.abs(Math.sin((tilt * Math.PI) / 180));
    const cosine = Math.cos((tilt * Math.PI) / 180);

    // The print is fitted twice: once to learn how far its corners reach when tilted, and
    // once into the room that is left after the corners are paid for
    const fit = (roomW: number, roomH: number): { w: number; h: number } => {
      const imageW =
        Math.max(24, Math.min(roomW - FRAME_X, (roomH - FRAME_Y) * ratio)) *
        shrink;
      return { w: imageW + FRAME_X, h: imageW / ratio + FRAME_Y };
    };
    const rough = fit(cellW - gap * 2, cellH - gap * 2);
    const reachX = (rough.w * (1 - cosine) + rough.h * sine) / 2;
    const reachY = (rough.w * sine + rough.h * (1 - cosine)) / 2;
    const roomW = cellW - gap * 2 - reachX * 2;
    const roomH = cellH - gap * 2 - reachY * 2;
    const frame = fit(roomW, roomH);

    const x =
      pad + cellX + gap + reachX + Math.max(0, roomW - frame.w) * rand();
    const yFrac = ((bands[row]?.[index - row * columns] ?? 0) + rand()) / rowCount(row);
    const y = pad + cellY + gap + reachY + Math.max(0, roomH - frame.h) * yFrac;

    node.style.left = `${x.toFixed(1)}px`;
    node.style.top = `${y.toFixed(1)}px`;
    node.style.width = `${frame.w.toFixed(1)}px`;
    node.style.height = `${frame.h.toFixed(1)}px`;
    node.style.zIndex = String(1 + Math.round(rand() * 5));
    node.style.setProperty("--tape", `${(-3 + rand() * 5).toFixed(1)}deg`);
    node.style.setProperty("--rot", `${tilt.toFixed(2)}deg`);
  });
}

function layoutBoard(): void {
  const album = openAlbum;
  if (!album) return;
  [...strip.children].forEach((sheet, index) => {
    const range = sheetRanges[index];
    if (!range) return;
    const nodes = [...sheet.querySelectorAll<HTMLElement>(".photo")];
    scatter(
      album.entries.slice(range.start, range.start + range.count),
      nodes,
      `${album.id}|${boardSeed}|${index}`,
    );
  });
}

function renderDots(): void {
  const total = strip.children.length;
  pageDots.replaceChildren();
  pageDots.hidden = total < 2;
  boardFoot.hidden = total < 2;
  if (total < 2) return;
  const fragment = document.createDocumentFragment();
  for (let index = 0; index < total; index += 1) {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = "board-dot";
    dot.dataset["page"] = String(index);
    dot.setAttribute("aria-label", `страница ${index + 1}`);
    dot.setAttribute("aria-current", "false");
    fragment.append(dot);
  }
  pageDots.append(fragment);
}

function updatePager(): void {
  const total = strip.children.length || 1;
  pageCounter.textContent = `${String(page + 1).padStart(2, "0")} / ${String(total).padStart(2, "0")}`;
  pagePrev.disabled = page === 0;
  pageNext.disabled = page === total - 1;
  [...pageDots.children].forEach((dot, index) => {
    dot.setAttribute("aria-current", String(index === page));
  });
}

// Only the sheet on screen takes focus and speech: an off-screen one keeps its buttons
// in the tab order otherwise, and the browser scrolls the hidden strip to reach them
function markSheets(): void {
  [...strip.children].forEach((sheet, index) => {
    if (index === page) {
      sheet.removeAttribute("inert");
      sheet.removeAttribute("aria-hidden");
      return;
    }
    sheet.setAttribute("inert", "");
    sheet.setAttribute("aria-hidden", "true");
  });
}

function goToPage(next: number): void {
  const total = strip.children.length || 1;
  page = Math.max(0, Math.min(total - 1, next));
  board.style.setProperty("--page", String(page));
  markSheets();
  updatePager();
}

// A sheet holds one screen of the board: the prints at the album's own size, with the
// index of the photo they open kept on the button
function buildBoard(): void {
  clearBoard();
  const album = openAlbum;
  if (!album) return;
  builtOrientation = board.clientHeight > board.clientWidth;
  const rand = mulberry32(hashSeed(`${album.id}|${boardSeed}`));
  const plan = planSheets(
    album.entries.length,
    builtOrientation ? SHEET_SIZE.narrow : SHEET_SIZE.wide,
    rand,
  );

  sheetRanges = [];
  let start = 0;
  for (const count of plan) {
    sheetRanges.push({ start, count });
    start += count;
  }

  sheetRanges.forEach((range, index) => {
    const sheet = document.createElement("div");
    sheet.className = "board-page";
    sheet.setAttribute("role", "group");
    sheet.setAttribute(
      "aria-label",
      `страница ${index + 1} из ${sheetRanges.length}`,
    );
    if (!range.count) {
      sheet.classList.add("is-empty");
      sheet.innerHTML = "<p>в папке пусто</p>";
    }
    album.entries
      .slice(range.start, range.start + range.count)
      .forEach((entry, offset) => {
        const node = document.createElement("button");
        const format = textFormat(entry.file);
        const title = entry.title || entry.file;
        node.type = "button";
        node.className = "photo";
        node.dataset["photo"] = String(range.start + offset);
        node.setAttribute(
          "aria-label",
          `открыть ${format ? "текст" : "кадр"}: ${title}`,
        );
        if (format) {
          node.append(makeTextPreview(album, entry, format));
        } else {
          const image = document.createElement("img");
          image.src = thumbOf(album, entry.file);
          image.alt = "";
          image.loading = index === 0 ? "eager" : "lazy";
          image.decoding = "async";
          image.draggable = false;
          node.append(image);
        }
        sheet.append(node);
      });
    strip.append(sheet);
  });

  // the strip must arrive on its first sheet without sliding in from the last one
  strip.style.transition = "none";
  page = 0;
  board.style.setProperty("--page", "0");
  void strip.getBoundingClientRect();
  strip.style.transition = "";

  layoutBoard();
  renderDots();
  markSheets();
  updatePager();
}

type DragState = { pointer: number; x: number; width: number; moved: boolean };

let drag: DragState | null = null;
let swallowClick = false;

function moveDrag(event: PointerEvent): void {
  if (!drag || event.pointerId !== drag.pointer) return;
  const delta = event.clientX - drag.x;
  if (!drag.moved) {
    if (Math.abs(delta) < 8) return;
    drag.moved = true;
    board.classList.add("is-dragging");
  }
  board.style.setProperty("--drag", `${delta}px`);
}

function endDrag(event: PointerEvent): void {
  removeEventListener("pointermove", moveDrag);
  removeEventListener("pointerup", endDrag);
  removeEventListener("pointercancel", endDrag);
  const state = drag;
  drag = null;
  if (!state?.moved) return;
  board.classList.remove("is-dragging");
  board.style.removeProperty("--drag");
  swallowClick = true;
  setTimeout(() => {
    swallowClick = false;
  }, 0);
  const delta = event.clientX - state.x;
  const threshold = Math.min(140, state.width * 0.15);
  goToPage(Math.abs(delta) > threshold ? page + (delta < 0 ? 1 : -1) : page);
}

board.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || strip.children.length < 2) return;
  drag = {
    pointer: event.pointerId,
    x: event.clientX,
    width: board.clientWidth,
    moved: false,
  };
  addEventListener("pointermove", moveDrag);
  addEventListener("pointerup", endDrag);
  addEventListener("pointercancel", endDrag);
});

board.addEventListener("click", (event) => {
  if (swallowClick) {
    swallowClick = false;
    return;
  }
  const target = event.target;
  if (!(target instanceof Element)) return;
  const node = target.closest(".photo");
  if (!(node instanceof HTMLElement)) return;
  openViewer(Number(node.dataset["photo"]));
});

// Keyboard focus on a print brings its sheet into view, so tabbing never lands on a
// print the board is not showing
board.addEventListener(
  "focus",
  (event) => {
    const target = event.target;
    const node = target instanceof Element ? target.closest(".photo") : null;
    if (!node) return;
    const sheet = [...strip.children].findIndex((child) => child.contains(node));
    if (sheet >= 0 && sheet !== page) goToPage(sheet);
  },
  true,
);

// A trackpad sideways swipe turns a sheet; a plain vertical wheel still scrolls the page
let wheelAt = 0;
board.addEventListener(
  "wheel",
  (event) => {
    if (strip.children.length < 2) return;
    const sideways =
      Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey;
    const delta = event.deltaX || (sideways ? event.deltaY : 0);
    if (!sideways || !delta) return;
    event.preventDefault();
    const now = performance.now();
    if (now - wheelAt < 420) return;
    wheelAt = now;
    goToPage(page + (delta > 0 ? 1 : -1));
  },
  { passive: false },
);

pagePrev.addEventListener("click", () => {
  goToPage(page - 1);
});
pageNext.addEventListener("click", () => {
  goToPage(page + 1);
});
pageDots.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const dot = target.closest("[data-page]");
  if (dot instanceof HTMLElement) goToPage(Number(dot.dataset["page"]));
});

function openAlbumView(id: string): void {
  const album = ALBUMS.find((item) => item.id === id);
  if (!album) {
    closeAlbum();
    return;
  }
  // A new seed for the visit picks a fresh file order and a fresh board layout
  boardSeed = Math.floor(Math.random() * 2147483647);
  openAlbum = {
    ...album,
    entries: shuffled(
      album.entries,
      mulberry32(hashSeed(`${album.id}|${boardSeed}|entries`)),
    ),
  };
  albumList.hidden = true;
  albumView.hidden = false;
  albumTitle.textContent = album.title;
  albumNote.textContent = album.description ?? "";
  buildBoard();
}

function closeAlbum(): void {
  openAlbum = null;
  albumView.hidden = true;
  albumList.hidden = false;
  clearBoard();
  hideViewer();
}

albumGrid.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const card = target.closest("[data-album]");
  if (!(card instanceof HTMLElement)) return;
  location.hash = `#gallery/${card.dataset["album"] ?? ""}`;
});

export function routeGallery(albumId: string | undefined, frame: string | undefined): void {
  if (albumId) {
    // The sheet is rebuilt only when the folder changes: closing the frame must leave
    // the board on the sheet it was open at
    if (openAlbum?.id !== albumId) openAlbumView(albumId);
    if (frame) showViewer(Number(frame) - 1);
    else hideViewer();
  } else {
    closeAlbum();
    renderAlbums();
  }
}

export function resizeGallery(): void {
  if (albumView.hidden || !openAlbum) return;
  // a phone turns the sheet on its side, and then its plan and its cells are drawn
  // again; a resize within one orientation only moves the prints
  if (board.clientHeight > board.clientWidth === builtOrientation) layoutBoard();
  else {
    const keep = page;
    buildBoard();
    goToPage(keep);
  }
}

const viewer = element("viewer", HTMLElement);
const viewerImage = element("viewer-image", HTMLImageElement);
const viewerText = element("viewer-text", HTMLElement);
const viewerMeta = element("viewer-meta", HTMLElement);
const viewerAlbumName = element("viewer-album", HTMLElement);
const viewerCounter = element("viewer-counter", HTMLElement);
const viewerTitle = element("viewer-title", HTMLElement);
const viewerDate = element("viewer-date", HTMLElement);
const viewerDesc = element("viewer-desc", HTMLElement);
const viewerKv = element("viewer-kv", HTMLElement);
const viewerDownload = element("viewer-download", HTMLAnchorElement);
const viewerSize = element("viewer-size", HTMLElement);
const viewerPrev = element("viewer-prev", HTMLButtonElement);
const viewerNext = element("viewer-next", HTMLButtonElement);
const viewerClose = element("viewer-close", HTMLButtonElement);

let viewerIndex = -1;
let imageRequest = 0;
let viewerPushed = false;
let viewerOpener: Element | null = null;

const viewerOpen = (): boolean => !viewer.hidden;

// Only what the photo really carries: a field with no value is not printed at all
function kvRows(photo: AlbumEntry): string {
  const rows: [string, unknown][] = [
    ...Object.entries(photo.exif ?? {}),
    ["кадр", photo.w && photo.h ? `${photo.w} × ${photo.h}` : ""],
    ["файл", photo.file],
    ["вес", formatBytes(photo.bytes)],
  ];
  return rows
    .filter(
      ([, value]) => value !== undefined && value !== null && value !== "",
    )
    .map(
      ([key, value]) =>
        `<dt>${escapeHtml(key)}</dt><dd>${escapeHtml(value)}</dd>`,
    )
    .join("");
}

type MarkdownEnv = { url: string };

const markdown = new MarkdownIt({ html: false });
const linkRules: readonly (readonly [string, string])[] = [
  ["link_open", "href"],
  ["image", "src"],
];
for (const [type, attribute] of linkRules) {
  const render = markdown.renderer.rules[type];
  markdown.renderer.rules[type] = (
    tokens: Token[],
    index: number,
    options: Options,
    env: MarkdownEnv,
    renderer: Renderer,
  ): string => {
    const token = tokens[index];
    if (!token) return "";
    const path = token.attrGet(attribute);
    if (path) {
      const url = URL.canParse(path, env.url) ? new URL(path, env.url).href : "";
      if (url && markdown.validateLink(url)) token.attrSet(attribute, url);
      else token.attrs?.splice(token.attrIndex(attribute), 1);
    }
    return render
      ? render(tokens, index, options, env, renderer)
      : renderer.renderToken(tokens, index, options);
  };
}
const renderMarkdown = (source: string, url: string): string => markdown.render(source, { url });
let textRequest: AbortController | undefined;

async function readGalleryText(url: string, signal?: AbortSignal): Promise<string> {
  const response = await fetch(url, signal ? { signal } : {});
  if (!response.ok) throw new Error(String(response.status));
  return response.text();
}

async function showText(url: string, format: "txt" | "md"): Promise<void> {
  textRequest?.abort();
  const controller = new AbortController();
  textRequest = controller;
  const { signal } = controller;
  viewerText.classList.toggle("is-plain", format === "txt");
  viewerText.scrollTop = 0;
  viewerText.textContent = "Открываю файл…";
  try {
    const source = await readGalleryText(url, signal);
    if (signal.aborted) return;
    if (format === "md") viewerText.innerHTML = renderMarkdown(source, url);
    else viewerText.textContent = source;
  } catch {
    if (!signal.aborted) viewerText.textContent = "Не удалось открыть файл";
  }
}

function fillViewer(index: number): void {
  const album = openAlbum;
  const entries = album?.entries ?? [];
  if (!album || !entries.length) return;
  viewerIndex = Math.max(
    0,
    Math.min(
      entries.length - 1,
      Number.isFinite(index) ? Math.round(index) : 0,
    ),
  );
  const photo = entries[viewerIndex];
  if (!photo) return;
  const format = textFormat(photo.file);

  viewerAlbumName.textContent = album.title;
  viewerCounter.textContent = `${String(viewerIndex + 1).padStart(2, "0")} / ${String(entries.length).padStart(2, "0")}`;
  viewerTitle.textContent = photo.title || photo.file;
  viewerDate.textContent = formatDate(photo.date);
  viewerDesc.textContent = photo.desc ?? "";
  viewerDesc.hidden = !photo.desc;
  viewerMeta.textContent = format ? "файл" : "exif";
  viewerKv.innerHTML = kvRows(photo);
  viewerSize.textContent = formatBytes(photo.bytes);

  viewerDownload.href = fullOf(album, photo.file);
  viewerDownload.setAttribute("download", photo.file);
  viewerDownload.setAttribute(
    "aria-label",
    [`скачать ${photo.file}`, formatBytes(photo.bytes)]
      .filter(Boolean)
      .join(", "),
  );

  viewerPrev.disabled = viewerIndex === 0;
  viewerNext.disabled = viewerIndex === entries.length - 1;
  viewerText.hidden = !format;
  viewerImage.hidden = Boolean(format);

  if (format) {
    imageRequest += 1;
    void showText(viewerDownload.href, format);
  } else {
    textRequest?.abort();
    viewerText.replaceChildren();
    const src = viewOf(album, photo.file);
    if (viewerImage.getAttribute("src") !== src) {
      // The element keeps showing the old frame until the new one decodes, so it stays
      // invisible in the meantime; otherwise the picture lags behind its own caption
      imageRequest += 1;
      const request = imageRequest;
      viewerImage.classList.remove("is-in");
      viewerImage.classList.add("is-loading");
      viewerImage.src = src;
      const reveal = (): void => {
        if (request !== imageRequest) return;
        viewerImage.classList.remove("is-loading");
        void viewerImage.getBoundingClientRect();
        viewerImage.classList.add("is-in");
      };
      viewerImage.decode().then(reveal, reveal);
    }
    viewerImage.alt = photo.title || photo.file;
  }

  // the sheet under the window follows the frame
  const sheet = sheetRanges.findIndex(
    (range) =>
      viewerIndex >= range.start && viewerIndex < range.start + range.count,
  );
  if (sheet >= 0 && sheet !== page) goToPage(sheet);
}

function openViewer(index: number): void {
  if (!openAlbum?.entries.length) return;
  viewerOpener = document.activeElement;
  viewerPushed = true;
  location.hash = `#gallery/${openAlbum.id}/${index + 1}`;
}

// The arrows belong to the picture: they appear while the pointer is over the frame itself
// or over one of them, and go as soon as it leaves. A key press or the opening shows them
// for a moment, because there is nothing to hover with a keyboard
const AWAKE_MS = 1600;
const LEAVE_MS = 260;
let viewerIdle = 0;
let viewerLeave = 0;

function wakeViewer(): void {
  clearTimeout(viewerLeave);
  clearTimeout(viewerIdle);
  viewerIdle = 0;
  viewer.classList.add("is-awake");
}

function sleepViewer(delay = 0): void {
  clearTimeout(viewerIdle);
  clearTimeout(viewerLeave);
  viewerIdle = 0;
  if (delay) {
    viewerLeave = window.setTimeout(() => {
      viewer.classList.remove("is-awake");
    }, delay);
    return;
  }
  viewer.classList.remove("is-awake");
}

function flashViewer(): void {
  wakeViewer();
  viewerIdle = window.setTimeout(() => {
    viewer.classList.remove("is-awake");
  }, AWAKE_MS);
}

// Reached both from a click, through the address, and from a deep link
function showViewer(index: number): void {
  if (!openAlbum?.entries.length) return;
  const wasOpen = viewerOpen();
  fillViewer(index);
  viewer.hidden = false;
  document.body.classList.add("no-scroll");
  flashViewer();
  if (!wasOpen) viewerClose.focus({ preventScroll: true });
}

function hideViewer(): void {
  if (!viewerOpen()) return;
  viewer.hidden = true;
  textRequest?.abort();
  viewerIndex = -1;
  clearTimeout(viewerIdle);
  clearTimeout(viewerLeave);
  viewer.classList.remove("is-awake");
  document.body.classList.remove("no-scroll");
  const opener = viewerOpener;
  if (opener instanceof HTMLElement && opener.isConnected)
    opener.focus({ preventScroll: true });
  viewerOpener = null;
}

function closeViewer(): void {
  if (!viewerOpen()) return;
  if (viewerPushed) {
    viewerPushed = false;
    history.back();
    return;
  }
  if (openAlbum) location.hash = `#gallery/${openAlbum.id}`;
}

// Another frame in the same window leaves one history entry, so Back closes the window
// instead of walking through the frames
function stepViewer(delta: number): void {
  const album = openAlbum;
  const total = album?.entries.length ?? 0;
  const next = viewerIndex + delta;
  if (!album || next < 0 || next >= total) return;
  fillViewer(next);
  history.replaceState(null, "", `#gallery/${album.id}/${next + 1}`);
}

viewerClose.addEventListener("click", closeViewer);
viewerPrev.addEventListener("click", () => {
  stepViewer(-1);
});
viewerNext.addEventListener("click", () => {
  stepViewer(1);
});

// A click on the dark field closes the window; the frame and the card keep theirs
viewer.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (
    target.closest(
      ".viewer-arrow, .viewer-info, .viewer-image, .viewer-text",
    )
  )
    return;
  closeViewer();
});

// The arrows follow the frame under the pointer, not the whole window: moving to the card
// or to the dark field lets them go, with a short grace so a move onto an arrow lands
viewer.addEventListener("pointermove", (event) => {
  const target = event.target;
  if (
    target instanceof Element &&
    target.closest(".viewer-image, .viewer-text, .viewer-arrow")
  )
    wakeViewer();
  else sleepViewer(LEAVE_MS);
});
viewer.addEventListener("pointerleave", () => {
  sleepViewer(LEAVE_MS);
});

// Tab stays inside the open window
function trapFocus(event: KeyboardEvent): void {
  if (event.key !== "Tab" || !viewerOpen()) return;
  const stops = [
    ...viewer.querySelectorAll<HTMLElement>(
      "a[href], button:not(:disabled), [tabindex='0']",
    ),
  ].filter((node) => !node.closest("[hidden]"));
  if (!stops.length) return;
  const first = required(stops[0], "the first focus stop in the viewer");
  const last = required(stops[stops.length - 1], "the last focus stop in the viewer");
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

addEventListener("keydown", (event) => {
  if (viewerOpen()) {
    flashViewer();
    if (event.key === "Escape") {
      event.preventDefault();
      closeViewer();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      stepViewer(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      stepViewer(1);
    }
    trapFocus(event);
    return;
  }
  if (viewGallery.hidden || !openAlbum) return;
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  if (
    event.target instanceof Element &&
    event.target.closest("input, textarea, select")
  )
    return;
  event.preventDefault();
  goToPage(page + (event.key === "ArrowRight" ? 1 : -1));
});
