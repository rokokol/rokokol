import { createHash } from "node:crypto";
import { copyFile, cp, mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, parse } from "node:path";
import { build } from "esbuild";
import { z } from "zod";
import albumsData from "../albums.json" with { type: "json" };
import brandData from "../brand.json" with { type: "json" };
import lock from "../package-lock.json" with { type: "json" };
import projectsData from "../projects.json" with { type: "json" };
import resumesData from "../resumes.json" with { type: "json" };
import { referencedAssets } from "./assets.ts";
import { bannerPath, parseBrand, renderSocialMeta } from "./brand.ts";
import { parseAlbums, parseProjects } from "./catalog.ts";
import { parseResumes, renderResumes, resumePath } from "./resumes.ts";

// Pages serves every file with max-age=600, so a browser keeps an old bundle for ten
// minutes after a deploy: a name that carries the content hash makes the new page ask
// for the new file instead
async function fingerprint(stagingDir: string, file: string): Promise<string> {
  const bytes = await readFile(join(stagingDir, file));
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 8);
  const { name, ext } = parse(file);
  const hashed = `${name}.${hash}${ext}`;
  await rename(join(stagingDir, file), join(stagingDir, hashed));
  return hashed;
}

const site = join(import.meta.dirname, "..");
const output = join(site, "dist");
const staging = join(site, ".build-staging");
const publicDir = join(site, "public");
const resumes = parseResumes(resumesData);
const resumeFiles = resumes.map(resumePath);
const files = [...referencedAssets(parseProjects(projectsData), parseAlbums(albumsData)), ...resumeFiles];
const missing = await Promise.all(files.map(async (path) => {
  const info = await stat(join(publicDir, path)).catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  });
  return info?.isFile() ? undefined : path;
}));
const absent = missing.filter((path) => path !== undefined);
if (absent.length) throw new Error(`Missing catalog assets:\n${absent.join("\n")}`);
for (const path of resumeFiles) {
  await using file = await open(join(publicDir, path), "r");
  const header = Buffer.alloc(5);
  await file.read(header);
  if (header.toString() !== "%PDF-") throw new Error(`Not a PDF: ${path}`);
}
const brand = parseBrand(brandData);
const banner = await readFile(join(publicDir, bannerPath())).catch(() => {
  throw new Error(`Missing ${bannerPath()}: run npm run banner`);
});
const [bannerWidth, bannerHeight] = [16, 20].map((offset) => banner.readUInt32BE(offset));
if (bannerWidth !== 1200 || bannerHeight !== 630) {
  throw new Error(`${bannerPath()} is ${String(bannerWidth)}×${String(bannerHeight)}, not 1200×630`);
}
const template = await readFile(join(site, "index.html"), "utf8");
const marker = "<!-- resume-list -->";
if (template.split(marker).length !== 2) throw new Error("Expected one resume list marker");
if (template.split("<!-- social-meta -->").length !== 2) throw new Error("Expected one social meta marker");
let page = template
  .replace(marker, () => renderResumes(resumes))
  .replace("<!-- social-meta -->", () => renderSocialMeta(brand))
  .replace("<!-- build-year -->", String(new Date().getUTCFullYear()));

async function copyLicenses(): Promise<void> {
  const packages = z.record(z.string(), z.object({ dev: z.boolean().optional() })).parse(lock.packages);
  for (const [path, metadata] of Object.entries(packages)) {
    if (!path || metadata.dev) continue;
    const source = join(site, path);
    const names = (await readdir(source)).filter((name) => /^(license|copying|notice)([.-]|$)/i.test(name));
    if (!names.length) throw new Error(`No license file in ${path}`);
    const destination = join(staging, "licenses", path.replace(/^node_modules\//, ""));
    await mkdir(destination, { recursive: true });
    for (const name of names) await copyFile(join(source, name), join(destination, name));
  }
}

await rm(staging, { recursive: true, force: true });
await mkdir(staging);
try {
  await cp(publicDir, staging, { recursive: true });
  await copyLicenses();
  await copyFile(join(site, "site.css"), join(staging, "site.css"));
  await copyFile(join(site, "albums.json"), join(staging, "albums.json"));
  for (const [name, format] of [["site", "esm"], ["theme-init", "iife"]] as const) {
    await build({
      entryPoints: [join(site, "src", `${name}.ts`)],
      outfile: join(staging, `${name}.js`),
      bundle: true,
      minify: true,
      format,
      target: "es2022",
      legalComments: "linked",
    });
  }
  for (const [file, reference] of [["site.css", 'href="site.css"'], ["theme-init.js", 'src="theme-init.js"'], ["site.js", 'src="site.js"']] as const) {
    const hashed = await fingerprint(staging, file);
    page = page.replace(reference, reference.replace(file, hashed));
  }
  await writeFile(join(staging, "index.html"), page);
  await rm(output, { recursive: true, force: true });
  await rename(staging, output);
} finally {
  await rm(staging, { recursive: true, force: true });
}
