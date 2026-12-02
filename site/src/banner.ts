import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

// The banner is a picture of the site's own palette and fonts, rendered once; run it
// again whenever the tagline, the mark or the prints change
const site = join(import.meta.dirname, "..");
const banner = pathToFileURL(join(site, "tools", "banner.html")).href;
const output = join(site, "public", "assets", "banner.png");

const browser = await chromium.launch(
  process.env["PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH"]
    ? { executablePath: process.env["PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH"] }
    : {},
);
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.goto(banner, { waitUntil: "load" });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
  });
  // Nothing in the picture may cross its own edge, or a messenger crops the frame
  const overflow = await page.evaluate(() => {
    const inside = (element: Element): boolean => {
      const box = element.getBoundingClientRect();
      return box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
    };
    return [...document.querySelectorAll(".frame, .print, h1, .brand")].filter((element) => !inside(element)).length;
  });
  if (overflow > 0) throw new Error(`${String(overflow)} elements leave the banner`);
  await page.screenshot({ path: output });
  console.log(`Wrote ${output}`);
} finally {
  await browser.close();
}
