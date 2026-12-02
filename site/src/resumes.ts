import { z } from "zod";
import { escapeHtml } from "./html.ts";

const resumeSchema = z.strictObject({
  title: z.string().trim().min(1),
  file: z.string().regex(/^[a-z0-9][a-z0-9-]*\.pdf$/),
});
const resumesSchema = z.array(resumeSchema).superRefine((resumes, ctx) => {
  const files = new Set<string>();
  for (const [index, { file }] of resumes.entries()) {
    if (files.has(file)) {
      ctx.addIssue({ code: "custom", path: [index, "file"], message: "Resume files must be unique" });
    }
    files.add(file);
  }
});
type Resume = z.infer<typeof resumeSchema>;

export function parseResumes(input: unknown): Resume[] {
  return resumesSchema.parse(input);
}

export function resumePath({ file }: Resume): string {
  return `assets/resumes/${file}`;
}

export function renderResumes(resumes: readonly Resume[]): string {
  if (resumes.length === 0) return "";
  const links = resumes.map((resume) =>
    `<li><a class="button primary" href="${escapeHtml(resumePath(resume))}"><span class="resume-title">${escapeHtml(resume.title)}</span><span class="resume-format" aria-hidden="true">PDF</span></a></li>`,
  ).join("\n            ");
  return `<section class="resume-section" aria-labelledby="resume-heading">
          <h2 id="resume-heading">Резюме</h2>
          <ul class="resume-list">
            ${links}
          </ul>
        </section>`;
}
