import assert from "node:assert/strict";
import { test } from "node:test";
import { shuffled } from "../src/shuffle.ts";

await test("shuffles entries without dropping or duplicating them", () => {
  const entries = [{ file: "one.jpg" }, { file: "two.jpg" }, { file: "three.jpg" }];
  const original = [...entries];
  const result = shuffled(entries, () => 0.5);

  assert.equal(result.length, entries.length);
  assert.notDeepEqual(result, original);
  const byFile = (a: (typeof entries)[number], b: (typeof entries)[number]): number =>
    a.file.localeCompare(b.file);
  assert.deepEqual([...result].sort(byFile), [...original].sort(byFile));
  assert.deepEqual(entries, original);
});
