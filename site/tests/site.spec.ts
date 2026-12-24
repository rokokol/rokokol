import { expect, test } from "@playwright/test";
import corpus from "../public/assets/corpus.json" with { type: "json" };
import resumes from "../resumes.json" with { type: "json" };

test("keeps the album shelf quiet until albums.json arrives", async ({ page }) => {
  let release = (): void => {};
  const arrived = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/albums.json", async (route) => {
    await arrived;
    await route.continue();
  });
  await page.goto("./#gallery");
  const shelf = page.locator("#albums");
  await expect(shelf).toHaveText("открываю папки…");
  await expect(page.getByText("albums.json рядом со страницей не открылся")).toHaveCount(0);
  release();
  await expect(shelf.getByRole("button").first()).toBeVisible();
});

test("names the failure when albums.json does not answer", async ({ page }) => {
  await page.route("**/albums.json", (route) => route.fulfill({ status: 500, body: "nope" }));
  await page.goto("./#gallery");
  await expect(page.getByText("альбомы не прочитались")).toBeVisible();
});

test("asks for a bundle whose name carries its content", async ({ page }) => {
  await page.goto("./");
  const bundles = await page.locator("script[type=module], script[src^=theme-init], link[rel=stylesheet][href^=site]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("src") ?? node.getAttribute("href")));
  expect(bundles.length).toBe(3);
  for (const name of bundles) expect(name).toMatch(/^(site|theme-init)\.[0-9a-f]{8}\.(js|css)$/);
});

test("describes the site to a link preview and serves its banner", async ({ page }) => {
  await page.goto("./");
  await expect(page).toHaveTitle("rokokol.art — Гик (фрик) и энтузиаст (в прайме)");
  const meta = (property: string) => page.locator(`meta[property="${property}"], meta[name="${property}"]`);
  await expect(meta("description")).toHaveAttribute("content", "Тут я оставляю всякие нишевые штуки, проекты и просто делюсь всячиной");
  await expect(meta("og:image")).toHaveAttribute("content", /^https:\/\/rokokol\.art\/assets\/banner\.png$/);
  await expect(meta("og:image:width")).toHaveAttribute("content", "1200");
  await expect(meta("og:image:height")).toHaveAttribute("content", "630");
  await expect(page.locator("head")).not.toContainText(/рототип/);

  const image = await page.request.get("assets/banner.png");
  expect(image.status()).toBe(200);
  expect(image.headers()["content-type"]).toBe("image/png");
  const bytes = await image.body();
  expect(bytes.readUInt32BE(16)).toBe(1200);
  expect(bytes.readUInt32BE(20)).toBe(630);
});

test("lists the resume and serves its PDF without JavaScript", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, ...(baseURL ? { baseURL } : {}) });
  try {
    const page = await context.newPage();
    await page.goto("./");
    const section = page.getByRole("region", { name: "Резюме" });
    await expect(section).toHaveCount(resumes.length ? 1 : 0);
    const links = section.getByRole("list").getByRole("link");
    await expect(links).toHaveCount(resumes.length);
    for (const [index, { title }] of resumes.entries()) {
      const link = links.nth(index);
      await expect(link).toHaveAccessibleName(title.trim());
      await expect(link).toBeVisible();
      const widths = await section.getByRole("list").evaluate((list) => ({
        list: list.getBoundingClientRect().width,
        buttons: [...list.querySelectorAll("a")].map((button) => button.getBoundingClientRect().width),
      }));
      for (const width of widths.buttons) expect(Math.abs(width - widths.list)).toBeLessThan(1);
      const href = await link.getAttribute("href");
      if (href === null) throw new Error("Missing resume link");
      const pdf = await page.request.get(new URL(href, page.url()).href);
      expect(pdf.ok()).toBe(true);
      expect(pdf.headers()["content-type"]).toMatch(/^application\/pdf\b/);
      expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
    }
  } finally {
    await context.close();
  }
});

test("keeps the home and project sections under a Pages path", async ({ page }) => {
  const pageErrors: Error[] = [];
  const assetErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  page.on("response", (response) => {
    if (new URL(response.url()).hostname === "127.0.0.1" && response.status() >= 400) {
      assetErrors.push(response.url());
    }
  });

  await page.goto("./");
  await expect(page.getByRole("tab", { name: "обо мне" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#panels img").first()).toHaveJSProperty("complete", true);
  await expect.poll(() => page.locator("#panels img").first().evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);

  await page.getByRole("tab", { name: "проекты" }).click();
  await expect(page).toHaveURL(/\/rokokol\/#projects$/);
  await expect(page.getByRole("link", { name: /MolvAI/ })).toHaveAttribute("href", "https://molvai.rokokol.art");
  await expect(page.getByRole("link", { name: /MyaOS/, exact: false }).first()).toBeVisible();

  await page.getByRole("button", { name: /Theme: system/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: /Theme: light/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(pageErrors).toEqual([]);
  expect(assetErrors).toEqual([]);
});

test("opens the album and a photo, then closes the viewer with Escape", async ({ page }) => {
  await page.goto("./#gallery");
  const folder = page.getByRole("button", { name: "открыть папку Астроавгуст 2026" });
  await expect(folder).toBeVisible();
  await expect(page.locator('#albums button[data-album="sayonara"]')).toHaveCount(0);
  await folder.click();
  await expect(page.locator("#album-title")).toHaveText("Астроавгуст 2026");
  const albumURL = page.url();
  await page.getByRole("group", { name: "работы в альбоме" }).getByRole("button").first().click();
  const viewer = page.getByRole("dialog");
  await expect(viewer).toBeVisible();
  await expect(viewer.getByRole("region", { name: "Текст файла" })).toBeHidden();
  await expect(viewer.getByRole("link", { name: /скачать/i })).toHaveAttribute("href", /\/full\/.+\.jpg$/);
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
  await expect(page).toHaveURL(albumURL);
});

test("shows camera metadata in a photo preview", async ({ page }) => {
  await page.goto("./#gallery/nikolskoe");
  const board = page.getByRole("group", { name: "работы в альбоме" });
  await expect(board).toBeVisible();
  await board.getByRole("button").first().click();

  const metadata = page.locator("#viewer-kv");
  const next = page.getByRole("button", { name: "Следующая работа" });
  const previous = page.getByRole("button", { name: "Предыдущая работа" });
  for (let frame = 0; frame < 27; frame += 1) {
    if (await metadata.getByText("объектив", { exact: true }).count()) break;
    await (await next.isEnabled() ? next : previous).click();
  }
  await expect(metadata.getByText("объектив", { exact: true })).toBeVisible();
  await expect(metadata).toContainText("EF");
});

test("keeps off-screen board sheets out of the tab order", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./#gallery/nikolskoe");
  const board = page.getByRole("group", { name: "работы в альбоме" });
  const sheets = board.locator(".board-page");
  await expect(sheets.nth(1)).toHaveCount(1);
  await expect(sheets.nth(1)).toHaveAttribute("inert", "");
  await expect(sheets.nth(1)).toHaveAttribute("aria-hidden", "true");
  await expect(sheets.first()).not.toHaveAttribute("inert", "");

  await board.locator(".photo").first().focus();
  const visited: (number | null)[] = [];
  for (let step = 0; step < 9; step += 1) {
    await page.keyboard.press("Tab");
    visited.push(await page.evaluate(() => {
      const sheet = document.activeElement?.closest(".board-page");
      return sheet instanceof Element ? [...document.querySelectorAll(".board-page")].indexOf(sheet) : null;
    }));
  }
  expect(visited.filter((index) => index !== null && index > 0)).toEqual([]);
  expect(await board.evaluate((node) => node.scrollLeft)).toBe(0);
});

test("never shows the previous frame while the next one loads", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: /Theme: system/ }).click();
  await page.getByRole("button", { name: /Theme: light/ }).click();
  const footer = page.getByRole("contentinfo");
  // Canvas reads whatever colour syntax the browser computes, alpha included
  const contrast = await footer.locator(".foot-signature").evaluate((node) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is missing");
    const paint = (colours: string[]): number[] => {
      for (const colour of colours) {
        context.fillStyle = colour;
        context.fillRect(0, 0, 1, 1);
      }
      return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const luminance = ([r = 0, g = 0, b = 0]: number[]): number => {
      const channel = (value: number): number => {
        const scaled = value / 255;
        return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const footer = node.closest("footer") ?? node;
    const backdrop = paint([
      getComputedStyle(document.body).backgroundColor,
      getComputedStyle(footer).backgroundColor,
    ]);
    const own = paint([getComputedStyle(node).color]);
    const low = Math.min(luminance(own), luminance(backdrop));
    const high = Math.max(luminance(own), luminance(backdrop));
    return (high + 0.05) / (low + 0.05);
  });
  expect(contrast).toBeGreaterThan(4.5);

  await page.goto("./#gallery/nikolskoe");
  await page.getByRole("group", { name: "работы в альбоме" }).getByRole("button").first().click();
  const viewer = page.getByRole("dialog");
  const image = viewer.locator("#viewer-image");
  await expect(image).toBeVisible();
  const first = await image.getAttribute("src");

  await page.route("**/view/**", async (route) => {
    await new Promise((resolve) => { setTimeout(resolve, 400); });
    await route.continue();
  });
  await page.keyboard.press("ArrowRight");
  await expect(viewer.locator("#viewer-title")).not.toBeEmpty();
  await expect(image).toHaveClass(/is-loading/);
  expect(await image.getAttribute("src")).not.toBe(first);
  await expect(image).not.toHaveClass(/is-loading/, { timeout: 5000 });
  expect(await image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
});

for (const { count, random, viewport } of [
  { count: 5, random: 0, viewport: { width: 1440, height: 900 } },
  { count: 10, random: 0.999, viewport: { width: 390, height: 844 } },
]) {
  test(`shows ${count} distinct photos from different albums on the home page`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript((value: number) => { Math.random = () => value; }, random);
    await page.goto("./");
    const photos = page.locator("#panels .panel-inner img");
    await expect(photos).toHaveCount(count);
    const sources = await photos.evaluateAll((images: HTMLImageElement[]) => images.map((image) => image.src));
    expect(new Set(sources).size).toBe(count);
    expect(new Set(sources.map((source) => new URL("../", source).href)).size).toBeGreaterThan(1);
    await expect.poll(() => photos.evaluateAll((images: HTMLImageElement[]) => images.every((image) => image.naturalWidth > 0))).toBe(true);
  });
}

test("stops collage parallax when a fast upward scroll reaches the top", async ({ page }) => {
  await page.setViewportSize({ width: 1702, height: 950 });
  await page.addInitScript(() => { Math.random = () => 0.1; });
  await page.goto("./");
  const stage = page.locator(".me-stage");
  const frame = stage.locator(".panel").first();
  await expect(frame).toBeVisible();
  await page.evaluate(() => { window.scrollTo({ top: 500, behavior: "instant" }); });
  await expect.poll(() => frame.evaluate((node) => {
    const shift = getComputedStyle(node).getPropertyValue("--scroll-shift");
    return Number(shift) > 300 && node.getAnimations().length === 0;
  })).toBe(true);

  const residual = await frame.evaluate(async (node) => {
    const nextFrame = async (): Promise<void> => new Promise((resolve) => {
      requestAnimationFrame(() => { resolve(); });
    });
    for (const top of [420, 340, 260, 180, 100, 30, 0]) {
      window.scrollTo({ top, behavior: "instant" });
      await nextFrame();
    }
    await nextFrame();
    const initial = node.getBoundingClientRect().top;
    let residual = 0;
    for (let frame = 0; frame < 8; frame += 1) {
      await nextFrame();
      residual = Math.max(residual, Math.abs(node.getBoundingClientRect().top - initial));
    }
    return residual;
  });
  expect(residual).toBeLessThan(1);
});

test("keeps collage speed consistent all the way to the top", async ({ page }) => {
  await page.setViewportSize({ width: 1702, height: 950 });
  await page.addInitScript(() => { Math.random = () => 0.1; });
  await page.goto("./");
  const frame = page.locator(".me-stage .panel").first();
  await expect(frame).toBeVisible();

  const steps = await frame.evaluate(async (node) => {
    const nextFrame = async (): Promise<void> => new Promise((resolve) => {
      requestAnimationFrame(() => { resolve(); });
    });
    const layers = document.getElementById("panels");
    const samples: { shift: number; top: number }[] = [];
    for (const top of [240, 220, 200, 180, 160, 140, 120, 100, 80, 60, 40, 20, 0]) {
      window.scrollTo({ top, behavior: "instant" });
      await nextFrame();
      await nextFrame();
      samples.push({
        shift: Number(layers?.style.getPropertyValue("--scroll-shift") ?? 0),
        top: node.getBoundingClientRect().top,
      });
    }
    return samples;
  });

  const speeds: number[] = [];
  for (let index = 1; index < steps.length; index += 1) {
    const before = steps[index - 1];
    const after = steps[index];
    if (!before || !after) continue;
    const movement = after.shift - before.shift;
    if (Math.abs(movement) < 10) continue;
    speeds.push((after.top - before.top) / movement);
  }
  expect(speeds.length).toBeGreaterThan(3);
  expect(Math.max(...speeds) - Math.min(...speeds)).toBeLessThan(0.01);
});

test("fits every collage frame inside the stage across scroll and resize", async ({ page }) => {
  await page.setViewportSize({ width: 1702, height: 950 });
  await page.addInitScript(() => { Math.random = () => 0.999; });
  await page.goto("./");
  const stage = page.locator(".me-stage");
  const photos = stage.locator(".panel-inner img");
  await expect(photos).toHaveCount(10);
  const sources = () => photos.evaluateAll((images: HTMLImageElement[]) => images.map((image) => image.src));
  const initialSources = await sources();
  const clipped = () => stage.evaluate((node) => {
    const stage = node.getBoundingClientRect();
    return [...node.querySelectorAll(".panel-inner")].flatMap((frame, index) => {
      const box = frame.getBoundingClientRect();
      if (box.left >= stage.left && box.right <= stage.right && box.top >= stage.top && box.bottom <= stage.bottom) return [];
      return [index];
    });
  });

  await expect.poll(clipped).toEqual([]);
  await page.evaluate(() => { window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }); });
  await expect.poll(() => page.locator("#panels").evaluate((node) => Number(node.style.getPropertyValue("--scroll-shift")))).toBeGreaterThan(0);
  await expect.poll(clipped).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(clipped).toEqual([]);
  expect(await sources()).toEqual(initialSources);

  await page.goto("./");
  await expect(photos).toHaveCount(10);
  await expect.poll(clipped).toEqual([]);
  await page.evaluate(() => { window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }); });
  await expect.poll(() => page.locator("#panels").evaluate((node) => Number(node.style.getPropertyValue("--scroll-shift")))).toBeGreaterThan(0);
  await expect.poll(clipped).toEqual([]);
});

test("shows the publisher and offers usable footer navigation on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("./");
  const footer = page.getByRole("contentinfo");
  await expect(footer).toContainText(`RokokoL ${new Date().getUTCFullYear()}`);
  await expect(footer).not.toContainText(/прототип/i);
  const navigation = footer.getByRole("navigation");
  await expect(navigation.getByRole("link", { name: "Обо мне" })).toHaveAttribute("href", "#me");
  await expect(navigation.getByRole("link", { name: "Проекты" })).toHaveAttribute("href", "#projects");
  await expect(footer.getByRole("link", { name: "Репозиторий сайта" })).toHaveAttribute("href", "https://github.com/rokokol/rokokol");
  expect(await footer.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await navigation.getByRole("link", { name: "Галерея" }).click();
  await expect(page.locator("#albums").getByRole("button").first()).toBeVisible();
});

test("keeps changing the home text through successive corpus cycles", async ({ page }) => {
  const start = Date.UTC(2026, 0, 1);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 100);
  await page.goto("./");
  await expect(page.locator("#panels img").first()).toBeVisible();
  const firstLine = page.locator("#flow span:not([hidden])").first();
  await expect(firstLine).not.toBeEmpty();

  const collectCycle = async (): Promise<(string | null)[]> => {
    const lines: (string | null)[] = [];
    for (let frame = 0; frame < corpus.length; frame += 1) {
      lines.push(await firstLine.textContent());
      await page.clock.fastForward(1000);
    }
    return lines;
  };
  const firstCycle = await collectCycle();
  const secondCycle = await collectCycle();
  expect(new Set(secondCycle).size).toBeGreaterThan(1);
  expect(secondCycle).toEqual(firstCycle);
});
