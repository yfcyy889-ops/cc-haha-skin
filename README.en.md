<div align="center">

<img src="docs/images/readme/banner-en.webp" alt="cc-haha-skin: dress up cc-haha. Mock previews of the Astral Study, Sakura Atelier and Night Harbour themes" width="100%">

# cc-haha-skin

Themes for [cc-haha](https://github.com/NanmiCoder/cc-haha): painting, palette, ambient effects and ornamental borders in one pack.<br>
Pick a ready-made theme, or make your own from a picture in the browser, then install it in the desktop app.

**[Theme library](https://cc-haha-skin.cc-haha-skin.workers.dev/?lang=en) · [Theme studio](https://cc-haha-skin.cc-haha-skin.workers.dev/studio/?lang=en) · [Download the installer](https://github.com/yfcyy889-ops/cc-haha-skin/releases) · [中文](README.md)**

![MIT licence](https://img.shields.io/badge/license-MIT-2E6F45?style=flat-square)
![cc-haha 0.7.3–0.7.5](https://img.shields.io/badge/cc--haha-0.7.3%E2%80%930.7.5-20233A?style=flat-square)
![Windows beta](https://img.shields.io/badge/Windows-beta-A07B3E?style=flat-square)
![Official themes CC0](https://img.shields.io/badge/official%20themes-CC0-7A5A26?style=flat-square)

</div>

> [!NOTE]
> A community project, not made by the cc-haha team. The manager **never changes** cc-haha's files; your usual cc-haha icon still opens the original.

## Install in three steps (Windows)

1. Download **`cc-haha-skin-Setup-v<version>.exe`** from [Releases](https://github.com/yfcyy889-ops/cc-haha-skin/releases).
2. Quit cc-haha completely (including its tray icon), then run the installer. It installs into your own user folder: no administrator rights, no download.
3. Open **"cc-haha (themes)"** from the desktop and pick a theme under **Themes** at the bottom left (or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd>).

> [!TIP]
> The installer isn't code-signed yet, so Windows may say "Windows protected your PC": choose **More info → Run anyway**. If you'd rather not, the same page has `cc-haha-skin-windows-v<version>.zip`: unzip it and double-click `cc-haha-skin-setup.cmd`, with the same result. To go back, choose "Original cc-haha" under Themes or open cc-haha with its usual icon; uninstall from the cc-haha-skin folder in the Start menu. More in the [manager's README](apps/manager/) (in Chinese).

## What it looks like

<table>
<tr>
<td width="50%"><img src="apps/web/assets/gallery/astral.jpg" alt="Astral Study: a moonlit observatory, navy and brass crests, a glass composer"></td>
<td width="50%"><img src="apps/web/assets/gallery/sakura.jpg" alt="Sakura Atelier: warm paper, vermilion marks and a woven edge"></td>
</tr>
<tr>
<td align="center"><b>Astral Study</b> · dark · navy, brass and glass</td>
<td align="center"><b>Sakura Atelier</b> · light · warm paper and woven edge</td>
</tr>
</table>

Both illustrated themes use original, static AI illustrations, with the character kept to the right so the conversation stays clear; not Live2D. See [artwork provenance](docs/artwork-2026-10-27.md). These are website mock previews, not real conversations.

### 15 ambient effects

<img src="docs/images/readme/effects.webp" alt="Effects: aurora, cherry petals, sky lanterns" width="100%">

Snow, petals, leaves, rain, stars, meteor shower, aurora, sunbeams, bokeh, sparkles, fireflies, sky lanterns, bubbles, embers and butterflies, drawn in depth: the nearest petals, leaves and butterflies fall slightly out of focus. Amount, speed, size and colour are adjustable, and an effect can stay on the new-session page only. They stop when the system asks for less motion and pause while cc-haha is in the background.

### 12 interface styles

<img src="docs/images/readme/styles.webp" alt="Six style families: minimal, contemporary, classic, organic, expressive, digital" width="100%">

Family → design → theme → personal tweaks. Materials, edges, bubbles, composer and motion change together, independently of the picture and light/dark. See [styles and DIY](docs/interface-styles.md).

### Ornamental borders and pattern backgrounds

<img src="docs/images/readme/craft.webp" alt="Ten ornament sets and eight pattern backgrounds drawn from the theme's colours" width="100%">

Ten ornament sets live in a thin band along each component's edge and never cover text. Without a suitable picture, the studio draws a pattern background from your colours.

### Make one in the browser

<img src="docs/images/readme/studio.webp" alt="Theme studio: phase rail on the left, live canvas in the middle, tools on the right" width="100%">

Start from **your own picture**, **an official theme**, **an AI picture** (the studio writes a prompt with cc-haha's layout built in, for the AI image tool you use) or **a pattern**. A picture gets three palettes, a pixel-level readability check with one-click fixes, and exports as a `.zip` you can reopen and keep editing. Pictures are processed in your browser and never uploaded.

<details>
<summary><b>Real screenshots</b> (official cc-haha v0.7.4, opened through the manager)</summary>

| Stardust, dark | Sunset Sea, light |
| --- | --- |
| ![cc-haha wearing Stardust](docs/images/manager-stardust-home-en.webp) | ![cc-haha wearing Sunset Sea](docs/images/manager-sunset-home-en.webp) |

![A conversation in Dawn Hills](docs/images/manager-dawn-chat-en.webp)

The **official cc-haha v0.7.4**, unmodified, opened through the manager with the theme picked in its own Themes panel, taken by [apps/manager/test/screenshots.ts](apps/manager/test/screenshots.ts); the conversation is a test sample and the ornaments are not the latest. How each picture was made: [docs/screenshots.md](docs/screenshots.md).

</details>

## What you can do

- **Appearance**: cc-haha's 61 colour variables (light and dark), a full-window picture with frosted glass, five bubble styles, composer glow, code and terminal colours, fonts and sizes, ornamental borders, effects, up to four stickers and a desktop pet.
- **Readability**: 14 contrast rules for each of light and dark; text over the picture is measured against its real pixels, with one-click fixes.
- **Making**: a bilingual studio, several drafts saved on your device, theme codes and share links, "Create from this" with credit to the original author.
- **Safety**: packs hold only checked values and pictures, no arbitrary CSS, scripts or external links; the manager talks to cc-haha over a pipe, with no network port.
- **Community**: submissions, automatic checks, human review, favourites and reports (the backend is online; it opens once GitHub sign-in is configured).

<details>
<summary><b>Everything, with status</b></summary>

| Feature | Status |
| --- | --- |
| The manager: opens your unmodified cc-haha; the Themes button switches themes, imports theme packs and goes back to the original look; no cc-haha file is changed | Beta: every step tested on Linux; the Windows installer (`Setup.exe`, built automatically for each release) and `cc-haha-skin-setup.cmd` await a real-machine run; macOS untested |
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
| Theme studio: four ways to start (your picture, an official theme, an AI picture prompt, a pattern); a phase rail and live canvas, with the tools beside the canvas on wide screens and beneath it on narrow ones, and a “Next” step in each phase; six categories, twelve design languages and DIY; focus preview | Online and local |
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

</details>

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
