# cc-haha-skin

English · [中文](README.md)

Themes for [cc-haha](https://github.com/NanmiCoder/cc-haha): drop in a picture, get a colour scheme and background that stay readable in both light and dark mode, export it as a theme pack, and install it in cc-haha.

> **Work in progress, not released yet.** What works today is a local preview of the website (home, theme library, theme pages, theme studio) that runs on your computer, the theme engine and five official themes. The site is not online yet; apart from the official themes, everything in the library is clearly labelled demo data. Installing a theme in cc-haha needs native custom-theme support in cc-haha itself; that part is a prototype patch, see [integrations/cc-haha](integrations/cc-haha/).
>
> This is a community project, not an official cc-haha project.

## What works today

| Feature | Status |
| --- | --- |
| Theme studio: drop in a picture, get 3 colour schemes, reframe the picture, tune transparency | Runs locally |
| Readability check: 14 contrast rules per variant, one-click repair | Works |
| Text readability over the background, measured on the picture's actual pixels | Works |
| Export a theme pack (`.zip`) and reopen it to keep editing; export → reopen → export gives the same pack | Works |
| Several drafts, saved in your browser; opening another theme never overwrites the one you are editing | Works |
| Theme library: filter by light/dark, colour family, with or without a picture; open one to see it on the cc-haha UI | Local preview, demo works |
| Theme pages: licence in plain words, remix lineage, download, start a remix | Local preview |
| Theme codes and share links: share a colour scheme as a short string | Works (links need the site to be online to share) |
| Export the same colours to VS Code, Windows Terminal and Ghostty | Experimental |
| Import a theme pack in cc-haha | Prototype patch, not merged into cc-haha |

Screenshots will be added with the first public release, labelled as tested or illustrative.

## Quick start

Requires Node.js 22.18 or later. There is nothing to install.

```bash
git clone https://github.com/yfcyy889-ops/cc-haha-skin.git
cd cc-haha-skin
npm run site        # builds and opens http://127.0.0.1:5175 (studio at /studio/)
npm test            # engine and official theme tests
```

Pictures are processed in your browser and never uploaded.

## Layout

```
packages/engine      Theme engine: palettes, readability rules, theme pack reading and checks. No dependencies.
apps/web             Website: home, theme library, theme pages (local preview)
apps/studio          Theme studio
apps/api             Submissions and review backend (planned)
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
