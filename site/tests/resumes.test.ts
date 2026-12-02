import assert from "node:assert/strict";
import { test } from "node:test";
import { parseResumes, renderResumes } from "../src/resumes.ts";

await test("keeps the catalog order and renders labels as text", () => {
  const resumes = parseResumes([
    { title: "Platform <DevOps> & SRE", file: "platform.pdf" },
    { title: "Backend", file: "backend.pdf" },
  ]);
  const html = renderResumes(resumes);
  assert.match(html, /href="assets\/resumes\/platform\.pdf">[^<]*<span[^>]*>Platform &lt;DevOps&gt; &amp; SRE<\/span>/);
  assert.match(html, /href="assets\/resumes\/backend\.pdf">[^<]*<span[^>]*>Backend<\/span>/);
  assert.ok(html.indexOf("platform.pdf") < html.indexOf("backend.pdf"));
  assert.equal(renderResumes([]), "");
});

await test("rejects duplicate files, non-PDF files and paths outside the resume folder", () => {
  const resume = { title: "DevOps", file: "devops.pdf" };
  assert.throws(() => parseResumes([resume, { ...resume, title: "SRE" }]));
  for (const file of ["../devops.pdf", "https://example.com/devops.pdf", "devops.html"]) {
    assert.throws(() => parseResumes([{ ...resume, file }]));
  }
});
