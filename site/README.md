# rokokol.art

[![assets](https://img.shields.io/badge/docs-assets-555?style=flat)](ASSETS.md)

A personal site with project cards and a gallery of photos and text

## Preview

Use the Node.js version in [`.node-version`](.node-version). From this directory, run:

```sh
npm ci
npm run build
npm run preview
```

Open the URL from the terminal. The preview serves only the output in `dist/`

## Edit the catalogs

- [`projects.json`](projects.json): Edit cards in their section arrays. Use `familyRepos` to set the order of the GitHub cards in the MyaOS section
- [`albums.json`](albums.json): Edit album titles, photo details and text entries. The file names and paths refer to files in `public/`
- [`resumes.json`](resumes.json): Add one entry per PDF from `public/assets/resumes/`. Use lower-case letters, digits or hyphens in the file name. The list follows the entry order

- [`brand.json`](brand.json): Set the address, the name, the tagline and the description. The title, the snippet in a link preview and the banner all come from this file

Run `npm run build` after you edit a catalog. The build rejects invalid fields and missing catalog files

Run `npm run banner` after you change the tagline, the name or the prints in [`tools/banner.html`](tools/banner.html). It renders `public/assets/banner.png` at 1200×630 and fails if anything leaves the frame

## Verify

```sh
npm run check
npm test
npm run build
npm exec --offline -- playwright install chromium
npm run test:browser
```

If the Playwright browser cannot start on your system, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to the path of a local Chromium executable

The [Pages workflow](../.github/workflows/pages.yml) publishes the verified build. Set the Pages source to GitHub Actions before the first deployment
