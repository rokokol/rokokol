import assert from "node:assert/strict";
import { test } from "node:test";
import { bannerPath, parseBrand, renderSocialMeta } from "../src/brand.ts";

const brand = parseBrand({
  url: "https://example.com/",
  name: "example.com",
  tagline: "Гик & энтузиаст",
  description: "Личный сайт",
});

await test("renders the title, the snippet and the banner from one source", () => {
  const meta = renderSocialMeta(brand);
  assert.match(meta, /<title>example\.com — Гик &amp; энтузиаст<\/title>/);
  assert.match(meta, /<meta property="og:title" content="example\.com — Гик &amp; энтузиаст" \/>/);
  assert.match(meta, /<meta property="og:image" content="https:\/\/example\.com\/assets\/banner\.png" \/>/);
  assert.match(meta, /<meta property="og:image:width" content="1200" \/>/);
  assert.match(meta, /<meta name="twitter:card" content="summary_large_image" \/>/);
  assert.equal(meta.includes("рототип"), false);
});

await test("rejects a brand without a secure absolute address", () => {
  assert.throws(() => parseBrand({ ...brand, url: "http://example.com/" }));
  assert.throws(() => parseBrand({ ...brand, tagline: "" }));
  assert.throws(() => parseBrand({ ...brand, extra: "field" }));
  assert.equal(bannerPath(), "assets/banner.png");
});
