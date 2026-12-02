import { z } from "zod";

const slug = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);
const filename = z.string().min(1).refine((value) =>
  !/[\\/#?%]/u.test(value) && value !== "." && value !== "..",
  "Use a single file name without URL delimiters",
);
const assetPath = z.string().regex(/^assets\/(?:[\w.-]+\/)*[\w.-]+$/).refine((value) =>
  value.split("/").every((part) => part !== "." && part !== ".."),
  "Use a path inside assets/",
);
const entry = {
  title: z.string().optional(),
  date: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/)]).optional(),
  desc: z.string().optional(),
  bytes: z.int().positive().optional(),
};
const photoSchema = z.strictObject({
  ...entry,
  file: filename.refine((value) => /\.(avif|gif|heic|jpe?g|png|tiff?|webp)$/i.test(value), "Use a photo file"),
  w: z.int().positive(),
  h: z.int().positive(),
  exif: z.record(z.string(), z.string()).optional(),
});
const textSchema = z.strictObject({
  ...entry,
  file: filename.refine((value) => textFormat(value) !== undefined, "Use a .txt or .md file"),
});
export type Photo = z.infer<typeof photoSchema>;
export type TextEntry = z.infer<typeof textSchema>;
export type AlbumEntry = TextEntry & { w?: number; h?: number; exif?: Record<string, string> | undefined };

export const fileBase = (file: string): string => file.replace(/\.[^.]+$/, "");
const albumSchema = z.strictObject({
  id: slug,
  title: z.string().min(1),
  description: z.string().optional(),
  dir: z.string().regex(/^assets\/gallery\/[a-z0-9][a-z0-9-]*$/),
  photos: z.array(photoSchema).default([]),
  texts: z.array(textSchema).default([]),
}).superRefine(({ photos, texts }, ctx) => {
  if (new Set(photos.map((item) => fileBase(item.file))).size !== photos.length) {
    ctx.addIssue({ code: "custom", path: ["photos"], message: "Photo base names must be unique" });
  }
  if (new Set(texts.map((item) => item.file)).size !== texts.length) {
    ctx.addIssue({ code: "custom", path: ["texts"], message: "Text file names must be unique" });
  }
});
const albumsSchema = z.strictObject({ albums: z.array(albumSchema) })
  .superRefine(({ albums }, ctx) => {
    if (new Set(albums.map((album) => album.id)).size !== albums.length) {
      ctx.addIssue({ code: "custom", path: ["albums"], message: "Album IDs must be unique" });
    }
  });
export type Album = z.infer<typeof albumSchema> & { entries: AlbumEntry[] };

export function parseAlbums(input: unknown): Album[] {
  return albumsSchema.parse(input).albums.map((album) => ({
    ...album,
    entries: [...album.photos, ...album.texts],
  }));
}

export const thumbOf = (album: Pick<Album, "dir">, file: string): string => `${album.dir}/thumb/${fileBase(file)}.jpg`;
export const viewOf = (album: Pick<Album, "dir">, file: string): string => `${album.dir}/view/${fileBase(file)}.jpg`;
export const fullOf = (album: Pick<Album, "dir">, file: string): string => `${album.dir}/full/${encodeURIComponent(file)}`;
export function textFormat(file: string): "txt" | "md" | undefined {
  if (/\.txt$/i.test(file)) return "txt";
  if (/\.md$/i.test(file)) return "md";
  return undefined;
}

const projectSchema = z.strictObject({
  name: z.string().min(1),
  url: z.url({ protocol: /^https?$/ }),
  desc: z.string(),
  tags: z.array(z.string()),
  thumb: assetPath.optional(),
  video: assetPath.optional(),
  tape: assetPath.optional(),
  label: z.string().optional(),
  mono: z.string().optional(),
  tone: z.string().optional(),
  note: z.string().optional(),
});
const repoName = z.string().regex(/^[\w.-]+$/);
const projectsSchema = z.strictObject({
  myaos: z.array(projectSchema),
  familyRepos: z.array(repoName),
  big: z.array(projectSchema),
  ddlc: z.array(projectSchema),
  obsidian: z.array(projectSchema),
  skills: z.tuple([projectSchema], projectSchema),
  myaosTools: z.array(projectSchema),
  small: z.array(projectSchema),
}).superRefine((catalog, ctx) => {
  const cards = familyCards(catalog);
  for (const [index, repo] of catalog.familyRepos.entries()) {
    if (!cards.some((card) => card.url === familyUrl(repo))) {
      ctx.addIssue({ code: "custom", path: ["familyRepos", index], message: `No project card for ${repo}` });
    }
  }
});
export type Project = z.infer<typeof projectSchema>;
export type Projects = z.infer<typeof projectsSchema>;
export function parseProjects(input: unknown): Projects {
  return projectsSchema.parse(input);
}

const familyUrl = (repo: string): string => `https://github.com/rokokol/${repo}`;
const familyCards = (catalog: Projects): Project[] => [
  ...catalog.ddlc, ...catalog.obsidian, ...catalog.skills, ...catalog.myaosTools, ...catalog.small,
];
export function familyProjects(catalog: Projects): Project[] {
  const cards = familyCards(catalog);
  return catalog.familyRepos.flatMap((repo) => cards.find((card) => card.url === familyUrl(repo)) ?? []);
}

export function allProjects(catalog: Projects): Project[] {
  return [...catalog.myaos, ...catalog.big, ...familyCards(catalog)];
}
