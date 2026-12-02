import projectsData from "../projects.json" with { type: "json" };
import { familyProjects, parseProjects } from "./catalog.ts";
import type { Project } from "./catalog.ts";
import { element, escapeHtml } from "./dom.ts";
import { mountDokis } from "./web-kit.ts";

const projects = parseProjects(projectsData);

function tagsMarkup(tags: string[]): string {
  return `<ul class="tags">${tags.map((tag) => `<li>${escapeHtml(tag)}</li>`).join("")}</ul>`;
}

function bigCard(item: Project, { lead = false } = {}): string {
  const visual = item.thumb
    ? `<span class="thumb"><img src="${escapeHtml(item.thumb)}" alt="" loading="lazy"></span>`
    : `<span class="thumb thumb-mono" data-label="${escapeHtml(item.label)}" ${item.tone ? `data-kind="${escapeHtml(item.tone)}"` : ""}>${escapeHtml(item.mono)}</span>`;
  const note = item.note ? `<p class="card-note">${escapeHtml(item.note)}</p>` : "";
  const tape = item.tape ? `<span class="tape"><img src="${escapeHtml(item.tape)}" alt=""></span>` : "";
  return `<a class="big-card${lead ? " lead" : ""}" href="${escapeHtml(item.url)}" target="_blank" rel="noopener">${visual}${tape}
    <div class="card-body">
      <h3>${escapeHtml(item.name)}</h3>
      <p>${escapeHtml(item.desc)}</p>
      ${note}
      ${tagsMarkup(item.tags)}
    </div>
  </a>`;
}

function smallCard(item: Project): string {
  const visual = item.video
    ? `<span class="thumb"><video src="${escapeHtml(item.video)}" ${item.thumb ? `poster="${escapeHtml(item.thumb)}"` : ""} autoplay loop muted playsinline></video></span>`
    : item.thumb
      ? `<span class="thumb"><img src="${escapeHtml(item.thumb)}" alt="" loading="lazy"></span>`
      : "";
  return `<a class="small-card" href="${escapeHtml(item.url)}" target="_blank" rel="noopener">
    ${visual}
    <h3>${escapeHtml(item.name)}</h3>
    <p>${escapeHtml(item.desc)}</p>
    ${tagsMarkup(item.tags)}
  </a>`;
}

const dokis = '<div class="dokis" data-ddlc-dokis aria-hidden="true"></div>';
element("big-grid", HTMLElement).innerHTML = projects.big.map((item) => bigCard(item)).join("");
element("myaos-wrap", HTMLElement).innerHTML =
  projects.myaos.map((item) => bigCard(item, { lead: true })).join("") + familyProjects(projects).map(smallCard).join("");
const ddlcGrid = element("ddlc-grid", HTMLElement);
ddlcGrid.innerHTML = projects.ddlc.map(smallCard).join("") + dokis;
const strip = ddlcGrid.querySelector(".dokis");
if (strip) mountDokis(strip);
element("obsidian-grid", HTMLElement).innerHTML = projects.obsidian.map(smallCard).join("");
element("skills-wrap", HTMLElement).innerHTML = bigCard(projects.skills[0]) + projects.skills.slice(1).map(smallCard).join("");
element("small-grid", HTMLElement).innerHTML = projects.small.map(smallCard).join("");

const wallGap = 16;
const wallCards = [...document.querySelectorAll<HTMLElement>(".wall > *")];

function spanOf(card: HTMLElement): void {
  card.style.gridRowEnd = `span ${card.offsetHeight + wallGap}`;
}

export function spanWall(): void {
  for (const card of wallCards) spanOf(card);
}

const wallWatcher = new ResizeObserver((entries) => {
  for (const { target } of entries) if (target instanceof HTMLElement) spanOf(target);
});
for (const card of wallCards) wallWatcher.observe(card);
