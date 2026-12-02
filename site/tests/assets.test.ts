import assert from "node:assert/strict";
import { test } from "node:test";
import { referencedAssets } from "../src/assets.ts";
import { parseAlbums, parseProjects } from "../src/catalog.ts";

const projects = parseProjects({
  myaos: [], big: [], familyRepos: [], ddlc: [], obsidian: [], myaosTools: [], small: [],
  skills: [{ name: "Clip", url: "https://example.com", desc: "", tags: [], video: "assets/clip.webm" }],
});

await test("lists originals and derivatives for photos, but only originals for texts", () => {
  const albums = parseAlbums({ albums: [{
    id: "sample", title: "Sample", dir: "assets/gallery/sample",
    photos: [{ file: "Print 1.JPG", w: 600, h: 400 }],
    texts: [{ file: "note.md" }],
  }] });
  const paths = referencedAssets(projects, albums);
  assert.deepEqual(new Set(paths), new Set([
    "assets/clip.webm",
    "assets/gallery/sample/full/Print 1.JPG",
    "assets/gallery/sample/thumb/Print 1.jpg",
    "assets/gallery/sample/view/Print 1.jpg",
    "assets/gallery/sample/full/note.md",
  ]));
});
