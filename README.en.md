# cc-haha-skin

English · [中文](README.md)

Themes for [cc-haha](https://github.com/NanmiCoder/cc-haha): drop in a picture, get a colour scheme and background that stay readable in both light and dark mode, export it as a theme pack, and install it in cc-haha.

> **Work in progress, not released yet.** What works today is the website running on your computer (home, theme library, theme pages, theme studio, and a backend for submissions, review and favourites), the theme engine and five official themes. The site is not online yet; without the backend, everything in the library apart from the official themes is clearly labelled demo data. Installing a theme in cc-haha needs native custom-theme support in cc-haha itself; that part is a prototype patch, see [integrations/cc-haha](integrations/cc-haha/).
>
> This is a community project, not an official cc-haha project.

## What works today

| Feature | Status |
| --- | --- |
| Theme studio: drop in a picture, get 3 colour schemes, reframe the picture, tune transparency | Runs locally |
| Site and studio in Chinese and English, picked from the browser's language, switchable at the top | Works |
| Readability check: 14 contrast rules per variant, one-click repair | Works |
| Text readability over the background, measured on the picture's actual pixels | Works |
| Export a theme pack (`.zip`) and reopen it to keep editing; export → reopen → export gives the same pack | Works |
| Several drafts, saved in your browser; opening another theme never overwrites the one you are editing | Works |
| Theme library: filter by light/dark, colour family, with or without a picture; open one to see it on the cc-haha UI | Local preview, demo works |
| Theme pages: licence in plain words, remix lineage, download, start a remix | Local preview |
| Theme codes and share links: share a colour scheme as a short string | Works (links need the site to be online to share) |
| Submissions, automatic checks, human review, new versions, favourites, reports, take-downs, account deletion | Works locally (`npm run dev`), not deployed yet |
| GitHub login | Implemented and tested; needs a GitHub OAuth app to be registered |
| Deploying to Cloudflare or your own server | Code and steps written, not yet deployed for real; see [apps/api](apps/api/) |
| Export the same colours to VS Code, Windows Terminal and Ghostty | Experimental |
| Import a theme pack in cc-haha | Prototype patch, not merged into cc-haha; on Windows, double-click `try-cc-haha.cmd` to build a test copy with it (your everyday cc-haha is left alone) |

## What it looks like

![Home page: two ways in and a live preview of the official themes](docs/images/site-home-en.webp)

![Theme studio: drop in a picture, pick a colour scheme, check readability](docs/images/site-studio-en.webp)

These two are screenshots of this repository's site running locally.

| Dawn Hills, light | Night Harbour, dark |
| --- | --- |
| ![cc-haha with Dawn Hills](docs/images/cc-haha-dawn-en.webp) | ![cc-haha with Night Harbour](docs/images/cc-haha-harbor-en.webp) |

These two show the **official cc-haha v0.7.3** with the styles the prototype patch generates for these themes, injected through the developer tools. They are not a cc-haha built from the patched source; screenshots of a real patched build will follow once the one-click Windows trial script has run on a real machine. How each picture was made: [docs/screenshots.md](docs/screenshots.md).

## Quick start

Requires Node.js 22.18 or later. There is nothing to install.

```bash
git clone https://github.com/yfcyy889-ops/cc-haha-skin.git
cd cc-haha-skin
npm run dev         # site + backend on http://127.0.0.1:5175 (development login; the name admin is a reviewer)
npm run site        # pages only, no backend
npm test            # engine, official theme and backend tests
```

Pictures are processed in your browser and never uploaded.

## Layout

```
packages/engine      Theme engine: palettes, readability rules, theme pack reading and checks. No dependencies.
apps/web             Website: home, theme library, theme pages (local preview)
apps/studio          Theme studio
apps/api             Community backend: login, submissions, review, favourites, reports (runs on Node or Cloudflare)
themes/              Official themes, one folder each, with licence
integrations/cc-haha Prototype patch adding native custom themes to cc-haha
docs/                Theme pack format, architecture, install, privacy
```

## What a theme can and cannot change

A theme changes appearance only: cc-haha's 61 colour variables and a background picture, with region styles, fonts and decorations to follow (see the [roadmap](ROADMAP.md)).

Three things are left out on purpose:

- **No moving buttons or changing layout.** cc-haha works the same under any theme, and themes keep working when cc-haha updates.
- **No making approval prompts or high-risk warnings hard to see.** They stay clear under every theme.
- **No arbitrary CSS, scripts or external links.** Every value in a pack is checked against a fixed pattern, so installing a stranger's theme is safe.

The pack format is described in [docs/theme-format.md](docs/theme-format.md).

## Contributing

Issues and pull requests are welcome; please read [CONTRIBUTING.md](CONTRIBUTING.md). Report security issues privately as described in [SECURITY.md](SECURITY.md).

## Licence

Code is [MIT](LICENSE). Pictures and other assets in themes carry their own licences; the official themes are CC0 1.0. See [ASSETS-LICENSE.md](ASSETS-LICENSE.md).

This is a community project, not made by the cc-haha team. Since 2026-10-15 cc-haha is under the cc-haha Community Source License 1.0; the code we wrote in the [integrations/cc-haha](integrations/cc-haha/) patch is offered under MIT, but what you build with the patch applied is a modified cc-haha and falls under cc-haha's licence (see the licence section there). This repository does not distribute modified cc-haha builds; the trial script builds one on your own computer only.
