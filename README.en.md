# cc-haha-skin

English · [中文](README.md)

Themes for [cc-haha](https://github.com/NanmiCoder/cc-haha). Pick one to use, or adjust the background, colours, materials, ornaments and type in your browser, then import it into the desktop theme manager.

**[Theme library](https://cc-haha-skin.cc-haha-skin.workers.dev) · [Make a theme](https://cc-haha-skin.cc-haha-skin.workers.dev/studio/) · [Windows installation](#install-in-cc-haha-windows)**

![Astral Study: a moonlit observatory, brass ornaments and a glass composer; interface preview](apps/web/assets/gallery/astral.jpg)

*Astral Study, an interface preview with an original AI-generated static background. The figure stays on the right; it is not Live2D.*

> **Work in progress.** The source includes the **manager** (beta; tested on the official cc-haha 0.7.3, 0.7.4 and 0.7.5; the Windows installer still waits for a run on a real machine), nine official themes, the website and theme engine. The [live site](https://cc-haha-skin.cc-haha-skin.workers.dev) is deployed on Cloudflare for browsing, creating and downloading themes; source changes need deployment or an installed update before use. GitHub login still needs configuration before online submissions, review and favourites can be used. Without the backend, everything in the library apart from the official themes is clearly labelled demo data.
>
> This is a community project, not an official cc-haha project.

## What works today

| Feature | Status |
| --- | --- |
| The manager: opens your unmodified cc-haha; the Themes button switches themes, imports theme packs and goes back to the original look; no cc-haha file is changed | Beta: every step tested on Linux; one-click Windows install (`cc-haha-skin-setup.cmd`) awaiting a real-machine run; macOS untested |
| Nine official themes: Dawn Hills, Night Harbour, Paper & Ink, Moss, Aurora, Stardust, Sunset Sea, Astral Study and Sakura Atelier, each with a background, palette and effects; the last two use original AI illustrations. Night Harbour, Paper & Ink and Stardust carry stickers, Paper & Ink a desktop pet | Sources and CC0 terms: [ASSETS-LICENSE.md](ASSETS-LICENSE.md) |
| Effects: snow, petals, leaves, drizzle, starlight, a meteor shower, an aurora, sunbeams, bokeh, sparkles, fireflies, sky lanterns, bubbles, embers and butterflies, drawn in depth with soft glows, with amount, speed, size and colour, optionally on the new-session page only; the picture drifting slowly and leaning with the pointer. They stand still with “reduce motion” and pause while cc-haha is in the background | Works |
| Pattern backgrounds: without a picture of your own, the studio draws one in the theme's colours: glow, damask, seigaiha waves, ice-crack lattice, deco fans, floral sprigs, clouds or a star chart | Works |
| Interface details: five message-bubble styles, a glowing composer, the selected conversation in the accent colour, code and terminal colours that follow the theme (each one checked for readability), tinted scrollbars and selection, corner radius | Works |
| Component appearance: ten ornament families (filigree, baroque, lace, botanical, art nouveau, waves and clouds, star chart, geometric, circuit and print), each a composed set of composer crest and corners, sidebar edge border, header fleuron and greeting divider, with materials, type, prose/code sizes, line spacing, density and conversation background modes | Edit in the studio, then import on desktop |
| Coordinated compositions: distinct placements for crests, woven hems, branches and print marks, with matching sidebar, nameplates and reading surfaces; compare twelve designs on the same image, zoom into components and continue in the studio | See [component appearance](docs/desktop-presentation.md) and [design evidence](docs/visual-design.md) |
| Component CSS: style the sidebar, composer, messages and code separately, validate before applying, and target light/dark modes; no scripts, external URLs or hidden controls | Studio editing, preview, drafts, export and reimport; see [component appearance](docs/desktop-presentation.md) |
| Stickers: up to 4, above the title, on the composer, in a corner or at the foot of the sidebar, never over buttons or text; upload them in the studio, plain white backdrops removed in one click | Works |
| Desktop pet: a theme can bring a pet in cc-haha's own format; installing the theme asks whether to add it to cc-haha | Works (cc-haha 0.7 and later) |
| Themes panel: Themes/Appearance/Settings tabs, search, favourites, recent use, hover preview, personal adjustments and time switching | Works; Alt+Shift+T remains available |
| Theme studio: six categories, twelve design languages and DIY; a phase rail, live canvas, bottom tool dock and focus preview; existing framing, palettes, decor, drafts and export remain available | Online and local |
| Site and studio in Chinese and English, picked from the browser's language, switchable at the top | Works |
| Readability check: 14 contrast rules per variant, one-click repair | Works |
| Text readability over the background, measured on the picture's actual pixels | Works |
| Export a theme pack (`.zip`) and reopen it to keep editing; export → reopen → export gives the same pack | Works |
| Several drafts, saved in your browser; opening another theme never overwrites the one you are editing | Works |
| Theme library: sidebar filters for category, design language, light/dark, colour and background; previews on the cc-haha UI | Online; official themes and demo data are labelled separately |
| Theme pages: licence in plain words, remix lineage, download, start a remix | Online |
| Theme codes and share links: share a colour scheme as a short string | Works |
| Submissions, automatic checks, human review, new versions, favourites, reports, take-downs, account deletion | Works locally (`npm run dev`); online use requires GitHub login configuration |
| GitHub login | Implemented and tested; production app credentials are not configured yet |
| Deploying to Cloudflare or your own server | Cloudflare Workers + D1 + R2 deployed and basic checks passed; update using `deploy-cloudflare.cmd`. Self-hosting steps: [apps/api](apps/api/) |
| Export the same colours to VS Code, Windows Terminal and Ghostty | Experimental |
| Native custom themes in cc-haha | A proposal to cc-haha (prototype patch), not merged; developers can build a test copy on Windows with `try-cc-haha.cmd`, see [integrations/cc-haha](integrations/cc-haha/) |

Choose ornaments, materials and reading settings in the studio's Components tab. CSS edits require Apply CSS; pending or invalid edits block export and submission with a clear message. Drafts preserve unapplied text, while packs contain checked, applied settings. Desktop and website favourites are separate; website account features still require GitHub login configuration.

## What it looks like

![Sakura Atelier: warm paper, vermilion accents and a woven edge; interface preview](apps/web/assets/gallery/sakura.jpg)

Sakura Atelier pairs a bright garden illustration with warm paper surfaces; Astral Study uses navy, brass and glass. Both characters are painted into static backgrounds, with no outfit switching or independent character animation. See [artwork provenance](docs/artwork-2026-10-27.md). These are website previews, not a user's conversations.

Existing themes also have distinct details: print marks for Dawn Hills, geometric joints for Night Harbour and local branches for Moss. The homepage offers nine themes, light/dark appearance and three scenes. Split comparison keeps the image, colours, content and scale aligned; zoom into the sidebar, composer or reading area to inspect the selected design.

![Homepage: the first screen borrows Astral Study's painting and colours, with a mock cc-haha window wearing the theme](docs/images/site-home-2026-10-28-en.webp)

The first screen of the homepage is a showroom: the backdrop is the painting of the theme on show, and the title and buttons take that theme's ground and accent colours. Pick another thumbnail below and the whole screen changes with it. Static images, links and retry remain available when interactive loading fails. Taken on 2026-10-28 in an isolated browser, with synthetic cc-haha content.

| Stardust, dark | Sunset Sea, light |
| --- | --- |
| ![cc-haha wearing Stardust](docs/images/manager-stardust-home-en.webp) | ![cc-haha wearing Sunset Sea](docs/images/manager-sunset-home-en.webp) |

![A conversation in Dawn Hills](docs/images/manager-dawn-chat-en.webp)

These earlier desktop examples show the **official cc-haha v0.7.4**, unmodified, opened through the manager with the theme picked in its own Themes panel, taken by [apps/manager/test/screenshots.ts](apps/manager/test/screenshots.ts); the conversation is a test sample. They do not show the latest ornaments. How each picture was made: [docs/screenshots.md](docs/screenshots.md).

![Theme studio: phase rail, palette candidates above a live canvas, tools below](docs/images/site-studio-2026-10-28-en.webp)

The studio on 2026-10-28, running in an isolated browser. The cc-haha canvas is a mock preview, not a user's conversation. Drag the dock's top edge to resize it, or focus the separator and use Up/Down; Home resets its height. Focus preview enlarges the canvas; Esc returns to editing.

## Install in cc-haha (Windows)

1. Download this project (on GitHub, **Code → Download ZIP**) and unzip it.
2. Double-click `cc-haha-skin-setup.cmd`. It finds your cc-haha and puts **"cc-haha (themes)"** on the desktop and in the Start menu. No network, no administrator rights.
3. Quit cc-haha completely (including its tray icon), open "cc-haha (themes)", and pick a theme from **Themes** in the bottom-left corner.

To go back: choose "Original cc-haha" under Themes, or open cc-haha with its usual icon. Uninstalling, troubleshooting, macOS and Linux, and how it works without changing cc-haha: see the [manager's README](apps/manager/) (in Chinese).

## Make themes, run the site

Requires Node.js 22.18 or later. There is nothing to install.

```bash
git clone https://github.com/yfcyy889-ops/cc-haha-skin.git
cd cc-haha-skin
npm run dev         # site + backend on http://127.0.0.1:5175 (development login; the name admin is a reviewer)
npm run site        # pages only, no backend
npm test            # engine, official theme, backend and manager tests
```

Pictures are processed in your browser and never uploaded.

## Layout

```
packages/engine      Theme engine: palettes, readability rules, theme pack reading and checks, the styles used in cc-haha. No dependencies.
apps/manager         The manager: opens an unmodified cc-haha in a theme; Windows installer
apps/web             Website: home, theme library, theme pages (local preview)
apps/studio          Theme studio
apps/api             Community backend: login, submissions, review, favourites, reports (runs on Node or Cloudflare)
themes/              Official themes, one folder each, with licence
scripts/art          Original seven theme backgrounds (generated by code, CC0); new illustrations: docs/artwork-2026-10-27.md
integrations/cc-haha A proposal to cc-haha: prototype patch adding native custom themes
docs/                Theme pack format, architecture, install, privacy
```

## What a theme can and cannot change

A theme changes appearance only: cc-haha's 61 colour variables (one set each for light and dark), a picture across the whole window and how much of it shows through, details such as message bubbles and the composer, code and terminal colours, an effect in the air, stickers in a few fixed places, and an optional desktop pet. Wherever there is text, a backing stays underneath it so it reads clearly against the picture's actual pixels; effects are sparse enough to read through and can stay on the new-session page while you read a conversation. None of this needs a change to cc-haha's source or the cc-haha authors' approval. What comes next: see the [roadmap](ROADMAP.md).

Three things are left out on purpose:

- **Keep the existing layout and controls.** Themes change the appearance; compatibility needs to be checked when cc-haha updates.
- **No making approval prompts or high-risk warnings hard to see.** They stay clear under every theme.
- **No arbitrary CSS, scripts or external links.** Every value in a pack is checked against a fixed pattern: an effect is one of fifteen, a sticker's place one of five, so installing a stranger's theme is safe.

The pack format is described in [docs/theme-format.md](docs/theme-format.md).

You can make a pack from your own picture, colours and component settings without starting from a preset. Arbitrary scripts, new layout runtimes, Live2D and outfit switching are not implemented; zipping an arbitrary project folder does not make it runnable. See the limits in [component appearance](docs/desktop-presentation.md).

## Contributing

Issues and pull requests are welcome; please read [CONTRIBUTING.md](CONTRIBUTING.md). Report security issues privately as described in [SECURITY.md](SECURITY.md).

## Licence

Code is [MIT](LICENSE). Pictures and other assets in themes carry their own licences; the official themes are CC0 1.0. See [ASSETS-LICENSE.md](ASSETS-LICENSE.md).

This is a community project, not made by the cc-haha team. The manager contains, changes and distributes no cc-haha files; it starts the cc-haha you installed yourself. Since 2026-10-15 cc-haha is under the cc-haha Community Source License 1.0; the code we wrote in the [integrations/cc-haha](integrations/cc-haha/) patch is offered under MIT, but what you build with the patch applied is a modified cc-haha and falls under cc-haha's licence (see the licence section there). This repository does not distribute modified cc-haha builds; the trial script builds one on your own computer only.
