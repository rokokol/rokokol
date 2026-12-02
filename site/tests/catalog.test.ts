import assert from "node:assert/strict";
import { test } from "node:test";
import { fullOf, parseAlbums, parseProjects, textFormat, thumbOf, viewOf } from "../src/catalog.ts";

const photo = { file: "Print 1.JPG", w: 600, h: 400 };
const album = { id: "folder", title: "Folder", dir: "assets/gallery/folder", photos: [photo] };
const card = { name: "Example", url: "https://example.com/", desc: "Example card", tags: [] };
const projects = { myaos: [card], big: [], familyRepos: [], ddlc: [], obsidian: [], skills: [card], myaosTools: [], small: [] };

await test("places text after photos and keeps the original file name", () => {
  const [parsed] = parseAlbums({ albums: [{ ...album, texts: [{ file: "note.MD" }] }] });
  assert.ok(parsed);
  assert.deepEqual(parsed.entries.map((entry) => entry.file), [photo.file, "note.MD"]);
  assert.equal(thumbOf(parsed, photo.file), "assets/gallery/folder/thumb/Print 1.jpg");
  assert.equal(viewOf(parsed, photo.file), "assets/gallery/folder/view/Print 1.jpg");
  assert.equal(fullOf(parsed, photo.file), "assets/gallery/folder/full/Print%201.JPG");
  assert.equal(textFormat("note.MD"), "md");
});

await test("rejects ambiguous identifiers and paths outside an album", () => {
  assert.throws(() => parseAlbums({ albums: [album, album] }));
  assert.throws(() => parseAlbums({ albums: [{ ...album, dir: "assets/gallery/../../private" }] }));
  assert.throws(() => parseAlbums({ albums: [{ ...album, texts: [{ file: "../note.md" }] }] }));
  assert.throws(() => parseAlbums({ albums: [{ ...album, photos: [photo, { ...photo, file: "Print 1.png" }] }] }));
});

await test("rejects fields that a catalog editor mistypes", () => {
  assert.throws(() => parseAlbums({ albums: [{ ...album, photso: [] }] }));
  assert.throws(() => parseAlbums({ note: "Removed field", albums: [album] }));
  assert.throws(() => parseAlbums({ albums: [{ ...album, photos: [{ ...photo, w: 0 }] }] }));
  assert.throws(() => parseProjects({ ...projects, small: [{ ...card, vedio: "assets/clip.webm" }] }));
});

await test("requires HTTP links and rejects family references without cards", () => {
  assert.deepEqual(parseProjects(projects).myaos, [card]);
  assert.throws(() => parseProjects({ ...projects, big: [{ ...card, url: "javascript:alert(1)" }] }));
  assert.throws(() => parseProjects({ ...projects, familyRepos: ["missing"] }));
});
