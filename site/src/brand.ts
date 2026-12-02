import { z } from "zod";
import { escapeHtml } from "./html.ts";

const brandSchema = z.strictObject({
  url: z.url({ protocol: /^https$/ }),
  name: z.string().min(1),
  tagline: z.string().min(1),
  description: z.string().min(1),
});
export type Brand = z.infer<typeof brandSchema>;

export function parseBrand(input: unknown): Brand {
  return brandSchema.parse(input);
}

export function bannerPath(): string {
  return "assets/banner.png";
}

// The title, the snippet a search engine and a messenger show, and the banner they
// put beside them all come from here, so the phrase lives in one place
export function renderSocialMeta(brand: Brand): string {
  const title = `${brand.name} — ${brand.tagline}`;
  const image = new URL(bannerPath(), brand.url).href;
  const tags: [string, string][] = [
    ["og:type", "website"],
    ["og:site_name", brand.name],
    ["og:title", title],
    ["og:description", brand.description],
    ["og:url", brand.url],
    ["og:image", image],
    ["og:image:width", "1200"],
    ["og:image:height", "630"],
    ["og:image:alt", `${brand.name} — ${brand.tagline}`],
    ["og:locale", "ru_RU"],
  ];
  return [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(brand.description)}" />`,
    `<link rel="canonical" href="${escapeHtml(brand.url)}" />`,
    ...tags.map(([property, content]) => `<meta property="${property}" content="${escapeHtml(content)}" />`),
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${escapeHtml(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(brand.description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(image)}" />`,
  ].map((tag) => `    ${tag}`).join("\n");
}
