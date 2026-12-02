import { allProjects, fullOf, thumbOf, viewOf } from "./catalog.ts";
import type { Album, Projects } from "./catalog.ts";

export function referencedAssets(projects: Projects, albums: Album[]): string[] {
  const paths = allProjects(projects).flatMap(({ thumb, video, tape }) =>
    [thumb, video, tape].filter((path) => path !== undefined),
  );
  for (const album of albums) {
    for (const photo of album.photos) {
      paths.push(decodeURIComponent(fullOf(album, photo.file)), thumbOf(album, photo.file), viewOf(album, photo.file));
    }
    for (const text of album.texts) paths.push(decodeURIComponent(fullOf(album, text.file)));
  }
  return [...new Set(paths)];
}
