<div align="center">

<img src="docs/images/readme/banner-en.webp" alt="cc-haha-skin: dress up cc-haha. Mock previews of the Astral Study, Sakura Atelier and Night Harbour themes" width="100%">

# cc-haha-skin

A whole look for [cc-haha](https://github.com/NanmiCoder/cc-haha) in one theme pack: a painting, 61 colours, things that move, ornamental borders and an interface style.
It never changes cc-haha's files and opens no network port, and every palette is checked rule by rule for readability.

**[Theme library](https://cc-haha-skin.com/?lang=en) · [Theme studio](https://cc-haha-skin.com/studio/?lang=en) · [Install (Windows / Unix)](#install) · [AI & MCP Guide](#install--craft-themes-with-ai--mcp) · [中文](README.md)**

![MIT / AGPL-3.0 licence](https://img.shields.io/badge/license-MIT%20%2F%20AGPL--3.0-2E6F45?style=flat-square)
![cc-haha 0.7.3–0.7.5 · 0.7.8–0.9.3](https://img.shields.io/badge/cc--haha-0.7.3%E2%80%930.7.5%20%C2%B7%200.7.8%E2%80%930.9.3-20233A?style=flat-square)
![Windows v0.1.16 verified](https://img.shields.io/badge/Windows-v0.1.16%20verified-2E6F45?style=flat-square)
![Local MCP 11 tools](https://img.shields.io/badge/MCP-11%20local%20tools-A07B3E?style=flat-square)
![35 official themes (30 CC0 · 5 personal)](https://img.shields.io/badge/official%20themes-35%20(30%20CC0%20%C2%B7%205%20personal)-7A5A26?style=flat-square)

</div>

> [!NOTE]
> A community project, not made by the cc-haha team. The manager **never changes** cc-haha's files; your usual cc-haha icon still opens the original.

## 30-second quick start

| What you want to do | Fast path |
| --- | --- |
| **Install ready-made themes** | Download the per-user manager from the [site download page](https://cc-haha-skin.com/help/?lang=en#install) (no admin rights, untouched cc-haha) → launch **"cc-haha (themes)"** → press `Alt+Shift+T` or click **"Install in cc-haha"** on any theme page |
| **Make your own in the browser** | Open the [Theme studio](https://cc-haha-skin.com/studio/?lang=en) → pick a template, drop your picture, or generate a pattern → tune colours, motion & borders → pass all 54 readability checks and export `.zip` (images stay local) |
| **Craft & hot-swap by chatting with AI** | The manager bundles a **zero-Node local MCP server (11 tools)** for `cc-haha, Claude Code, Codex, Cursor, Antigravity & OpenCode` — build, audit and **live hot-apply** themes without restarting ([MCP guide below](#install--craft-themes-with-ai--mcp)) |

## What it looks like

<table>
<tr>
<td width="50%"><img src="apps/web/assets/gallery/vermilion.jpg" alt="Vermilion Pavilion · Warm Atelier: warm parchment & terracotta vermilion palette, Origami lattice borders, custom maple leaf particles and paper crane sticker" width="100%"></td>
<td width="50%"><img src="apps/web/assets/gallery/hakimi.jpg" alt="Gemini Neko · Twin-Star Sanctuary: heterochromia cat-eared astronomer, celestial brass frame and starlight" width="100%"></td>
</tr>
<tr>
<td align="center"><b>Vermilion Pavilion · Warm Atelier</b> · light · flagship Hero (CC0)</td>
<td align="center"><b>Gemini Neko · Twin-Star Sanctuary</b> · dark · celestial brass and starlight</td>
</tr>
</table>

Thirty-five official themes ship with the project: thirty under `CC0 1.0` — including seven **picture-free, motion-free classic coder palettes** (**Tokyo Midnight**, **Mocha Pastel**, **Warm Gruv**, **Nordic Frost**, **Obsidian Terminal**, **Letterpress**, **Slate Focus**), fourteen **character-free scenery, cozy desk, space, zen & industrial wallpapers** (**Rainy Desk**, **Meadow Breeze**, **Orbital Blue**, **Misty Bamboo**, **Obsidian Forge**, **Rainy Lantern Alley**, **Alpine Hearth**, Dawn Hills, Night Harbour, Paper & Ink, Moss, Aurora, Stardust, Sunset Sea), and nine original static illustrations whose figures stay to the right so the conversation stays clear (not Live2D — see [Astral Study and Sakura Atelier](docs/artwork-2026-10-27.md), [the other seven new backgrounds](docs/artwork-2026-11-10.md), [the five new ACG themes](docs/artwork-2026-11-25.md), and [Vermilion Pavilion & Cloud Sea Skyport](docs/artwork-2026-11-27.md)) — along with five personal-use (`personal`, no remixing or commercial redistribution) AI mascot and cat themes (**Claude Muse · Ginkgo Cloister**, **GPT Dragon · Wisteria Cloud Stairs**, **DeepSeek Whale · Abyssal Cabin**, **Gemini Neko · Twin-Star Sanctuary**, **Desk Cats Café** — see [ASSETS-LICENSE.md](ASSETS-LICENSE.md) and [docs/ai-mascot-prompts.md](docs/ai-mascot-prompts.md)). These are website mock previews, not real conversations.

<img src="docs/images/official-themes-2026-11.webp" alt="Nine official themes in the new-session mock preview, each using its default light or dark variant" width="100%">

<details open>
<summary><b>Real Windows screenshots</b> (official cc-haha v0.9.3 / v0.9.0 / v0.8.0 on Windows 11, opened through the manager)</summary>

| Vermilion Pavilion · Warm Atelier (light · home) | Claude Muse · Ginkgo Cloister (light · home) |
| --- | --- |
| <img src="docs/images/manager-vermilion-home-win-zh.webp" alt="Official cc-haha v0.9.0 on Windows 11 wearing Vermilion Pavilion · Warm Atelier" width="480"> | <img src="docs/images/manager-claudette-home-win-zh.webp" alt="Official cc-haha v0.8.0 on Windows 11 wearing Claude Muse · Ginkgo Cloister" width="480"> |

| Vermilion Pavilion · conversation (light) | Gemini Neko · Twin-Star Sanctuary (dark · conversation) |
| --- | --- |
| <img src="docs/images/manager-vermilion-chat-win-zh.webp" alt="A conversation in Vermilion Pavilion on official cc-haha v0.9.0 on Windows 11" width="480"> | <img src="docs/images/manager-hakimi-chat-win-zh.webp" alt="A conversation in Gemini Neko · Twin-Star Sanctuary on official cc-haha v0.9.0 on Windows 11" width="480"> |

| DeepSeek Whale · Abyssal Cabin (dark · conversation) | Upgraded Themes panel |
| --- | --- |
| <img src="docs/images/manager-whale-chat-win-zh.webp" alt="A conversation in DeepSeek Whale · Abyssal Cabin on official cc-haha v0.8.0 on Windows 11" width="480"> | <img src="docs/images/manager-panel-win-en.webp" alt="The upgraded Themes panel inside official cc-haha v0.9.0 on Windows 11 with Website and GitHub links" width="480"> |

<p align="center">
  <img src="docs/images/readme/switch.webp" alt="Switching between Astral Study, Sakura Atelier and Night Harbour inside the Themes panel" width="720">
</p>

Captured on **Windows 11** running the unmodified **official cc-haha v0.9.0 / v0.8.0** (switching clip captured on v0.7.9) through the manager with a sample conversation; see [docs/windows-test-2026-11.md](docs/windows-test-2026-11.md) and [docs/screenshots.md](docs/screenshots.md).

</details>

## More than a wallpaper

| What you care about | How it is done here |
| --- | --- |
| The whole interface changes, not just what is behind it | One theme sets cc-haha's 61 colour variables (a light and a dark set), bubbles and composer, code and terminal colours, ornamental borders, type and density; drop in a picture and get three palettes from it |
| Text stays readable in any skin | 14–27 readability rules per palette, each checked; with a picture, contrast is measured on the picture's own pixels behind the text, and anything that fails is fixed in one click; approval dialogs and high-risk prompts stay clear in every theme |
| The picture is alive without getting in the way | 21 ambient effects share one wind and each keeps its own time (plus custom particle sprites and two-layer stacking); they stop when cc-haha is in the background, hold a single frame under “reduce motion”, and can stay on the new-session page only |
| Safe to put on, easy to take off | cc-haha's files are never changed; the manager talks over a pipe and opens no network port; everything in a pack is validated, with no scripts and no arbitrary CSS; the original is one click away |
| Make your own | A studio in the browser with four ways to start (your picture, an official theme, an AI image prompt, a pattern background); drafts are kept on your machine, and an exported `.zip` opens again for more editing |

## 21 ambient effects

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/readme/effects-grid.webp">
  <img src="docs/images/readme/effects.webp" alt="Six animated effects in sequence: petals, butterflies, rain, meteor shower, fireflies and sky lanterns" width="100%">
</picture>

<details>
<summary>View all 21 effects (static)</summary>

<img src="docs/images/readme/effects-grid.webp" alt="All twenty-one ambient effects in a static seven-column, three-row grid" width="100%">

</details>

Snow, petals, leaves, rain, feathers, stars, meteor shower, aurora, sunbeams, bokeh, sparkles, fireflies, mist, cloud shadows, ripples, sky lanterns, bubbles, embers, dandelion, butterflies and paper cranes — plus your own PNG/WebP particle sprites and two-layer stacking.

They move the way the real things do, not each on a sine wave of its own: the whole window shares one wind, and petals lean together when a gust crosses it; a petal rocks from side to side as it falls, slowest at each end of the swing; a firefly is dark for seconds, flashes once, and sets its neighbours off; an ember leaves the fire fast, slows in the air that carries it, and cools from white through orange to dull red; meteors all fly from one radiant. Everything is drawn in depth, and the nearest petals, leaves and butterflies fall slightly out of focus.

Motion is optional: a theme can have none at all. Where there is one, its amount, speed, size, strength and colour are adjustable and it can stay on the new-session page only; whoever uses the theme can turn it down or off in the manager. Effects stop when the system asks for less motion and pause while cc-haha is in the background.

## 6 families · 12 styles

<img src="docs/images/readme/styles.webp" alt="Six style families: minimal, contemporary, classic, organic, expressive, digital" width="100%">

Family → design → theme → personal tweaks. Materials, edges, bubbles, composer and motion change together, independently of the picture and light/dark. See [styles and DIY](docs/interface-styles.md).

## Ornamental borders and pattern backgrounds

<img src="docs/images/readme/ornaments.webp" alt="16 ornament sets on the same composer: filigree, baroque, lace, botanical, art nouveau, waves, star chart, geometric, circuit, print, fretwork, ruyi clouds, ice crack, vine, pixel border and origami lattice" width="100%">

16 ornament sets live in a thin band along each component's edge and never cover text (plus custom PNG/WebP 9-slice composer border frames). Without a suitable picture, choose from 12 pattern backgrounds drawn in your colours (with scale and reseed controls).

<img src="docs/images/readme/patterns.webp" alt="12 pattern backgrounds: glow, damask, seigaiha waves, ice-crack lattice, deco fans, floral sprigs, clouds, star chart, mesh aura, contour lines, washi paper and terrazzo" width="100%">

## Make one in the browser

<img src="docs/images/readme/studio.webp" alt="Theme studio: a clear background picture, three palette candidates and a live preview" width="100%">

Start from **your own picture**, **an official theme**, **AI prompts / MCP** or **a pattern**. The redesigned three-column editorial studio features a six-phase left rail, a darkroom-matted live canvas (click-to-recolour, hold-original, side-by-side light/dark dual view, safe-zone guides and focus preview), a tabbed background switcher (`Templates / My image / Pattern`), and a persistent top-bar **AI / MCP** drawer combining 5-asset art prompts with copy-ready local MCP crafting commands (see the [background composition guide (Chinese)](docs/background-art-guide.md)).

A default-OFF server-side AI generation adapter and Studio UI are now implemented and verified with mocked providers (supporting Alibaba Bailian async, Volcano Ark, OpenAI, and generic OpenAI-compatible gateways, with atomic daily caps, idempotency deduplication and private per-user storage). **Live provider keys and budgets are not configured in production yet, so direct in-site generation remains disabled by default.** Keys stay strictly in server Secrets, and generated images still flow through the studio's palette, readability and effect tools; see the [API research (Chinese)](docs/research/2026-10-31-ai-theme-apis.md) and [shared AI gateway guide (Chinese)](docs/ai-gateway-bridge.md).

A picture gets three palettes, a pixel-level readability check with one-click fixes, and exports as a `.zip` you can reopen and keep editing. In “Tune”, a ten-role palette, shared in-page colour picker and click-to-recolour preview let you pick any hex verbatim while follower tokens follow automatically. Pictures are processed in your browser and never uploaded.

## Install

Manager `v0.1.17` includes desktop window compatibility fixes, MCP asset licence checks and 30 CC0 Studio templates. This release passed 17 desktop checks in an isolated Windows environment running cc-haha 0.9.3. Installation and upgrade checks in a daily-use environment are pending.

The library and the studio work in the browser right away, and finished themes export as `.zip` packs. Putting themes into desktop cc-haha uses the manager (`v0.1.16` verified end-to-end on Windows 11 with official cc-haha v0.8.0, v0.9.0 and v0.9.3 — setup, theme switching, clean coexistence with v0.9.3's built-in DIY Theme Workshop, `cc-haha-skin://` one-click install, bundled 11-tool local MCP live hot-swap with render verification/rollback and restore — plus Linux core flow; native macOS testing is still pending).

Install **official cc-haha** first (checked: 0.7.3–0.7.5, 0.7.8, 0.7.9, 0.8.0, 0.9.0, 0.9.3).

1. Download the latest package for your platform and copy its SHA-256 checksum from the **[site download page](https://cc-haha-skin.com/help/?lang=en#install)**.
   - Windows: `cc-haha-skin-Setup-v*.exe` (recommended) or the portable `cc-haha-skin-windows-v*.zip` (extract and double-click `cc-haha-skin-setup.cmd`)
   - macOS / Linux: `cc-haha-skin-unix-v*.zip` (per-user `install.sh`)
2. Quit cc-haha completely (including its tray icon), then run the installer and follow the prompts. It installs into your own user folder, without administrator rights or a network connection during setup.
3. Open **"cc-haha (themes)"** from the desktop and pick a theme under **Themes** at the bottom left (or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd>), or click **"Install into cc-haha"** on any theme page on the website for an explicit confirmation prompt.

> [!TIP]
> The Windows installer does not carry a commercial code-signing certificate yet, so SmartScreen may say "Windows protected your PC". Verify the SHA-256 against the site or Release, then choose **More info → Run anyway** (or inspect and run the portable `.zip`).

- **Import a theme ZIP**: under Themes, choose "Import theme pack…" and select a `.zip` from the library or studio.
- **Return to the original**: choose "Original cc-haha" or use your usual cc-haha icon.
- **Uninstall**: Start menu → cc-haha-skin → Uninstall manager (choose whether to keep imported themes or remove everything).

macOS and Linux include a per-user setup script (`apps/manager/unix/install.sh`, no `sudo`, zero changes to cc-haha) as well as direct command-line launch. Core manager flow has been tested with official cc-haha on Linux; native macOS testing is still pending. Commands and log locations are in the [manager's README](apps/manager/#macos-和-linux) (in Chinese).

> [!TIP]
> Prefer not to download and wire things manually? You can ask **cc-haha, Claude Code, OpenAI Codex, Cursor, or Antigravity** to install the manager and register the local MCP server for you — see the guide below.

## Install & Craft Themes with AI / MCP

The desktop manager bundles a **spec-compliant JSON-RPC 2.0 local `stdio` MCP server** (protocols `2025-06-18 / 2025-03-26 / 2024-11-05`; **11 executable Tools, 5 read-only Resources, 3 native Prompts**). Powered by cc-haha’s own Electron runtime, it runs **without Node.js, 100% locally, with zero API key uploads**, and adds deep cc-haha-specific hooks: an atomic live hot-reload bridge with `renderVerified` DOM verification and automatic rollback, 61-token / 54-rule readability auditing & repair, and native cc-haha pet installation.

### 1. Connect the local stdio MCP server (no Node.js required)

Installing the `v0.1.14+` manager generates a zero-Node.js stdio launcher automatically (Windows: `%LOCALAPPDATA%\cc-haha-skin\cc-haha-skin-mcp.cmd`; macOS / Linux: `~/.local/bin/cc-haha-skin-mcp`), plus a safe Windows registration script `register-cchaha-mcp.ps1` (never edits `~/.claude.json` silently; supports `-DryRun` preview, lossless `.bak` backup and `-Unregister`):

```powershell
# Windows PowerShell recommended: safe one-line registration for cc-haha / Claude Code (-DryRun to preview, -Unregister to remove)
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\cc-haha-skin\register-cchaha-mcp.ps1"

# Claude Code / cc-haha CLI (on macOS/Linux use "$HOME/.local/bin/cc-haha-skin-mcp")
claude mcp add cc-haha-skin -- "$env:LOCALAPPDATA\cc-haha-skin\cc-haha-skin-mcp.cmd"

# OpenAI Codex CLI (or add [mcp_servers.cc-haha-skin] in ~/.codex/config.toml)
codex mcp add cc-haha-skin -- "$env:LOCALAPPDATA\cc-haha-skin\cc-haha-skin-mcp.cmd"
```

In desktop cc-haha you can also add the same launcher under **Skills & Connectors** in the sidebar; for Cursor, Antigravity, OpenCode and other generic `mcpServers` JSON clients, see [apps/mcp/README.md](apps/mcp/README.md) or the [online MCP guide](https://cc-haha-skin.com/help/?lang=en#mcp).

### 2. Everything you can customize via MCP at a glance

| Customization area | What AI can craft or tune for you | Tool / parameter |
| --- | --- | --- |
| **Wallpaper or pure palette** | Build pure-colour coder palettes or generate 16:10 layout-safe wallpapers with automatic cropping, EXIF stripping and full light/dark 61-token OKLCH extraction | `get_asset_prompt("background")` → `build_theme_pack(backgroundPath)` |
| **Bespoke border frames** | Pick from 16 built-in ornament families (metallic/glow/flat + tint) OR **generate your own unique 1:1 9-slice border frame** with automatic 70% center white cutout | `get_asset_prompt("frame")` → `build_theme_pack(frameImagePath, frameSlice)` |
| **Custom animated particles** | Choose from 21 built-in effects (or stack two layers) OR **generate a unique 1:1 particle sprite** (petals, runes, stars, pawprints) with auto-cutout and `fall` / `rise` / `float` physics | `get_asset_prompt("particle")` → `build_theme_pack(particleImagePath, particleHabit, secondParticles)` |
| **Profile, material, font & incremental remix** | 12 UI profiles, 5 materials (plain/parchment/linen/brushed/glass), 4 font families, 5 bubble styles, composer glow, corner radius, exact `#RRGGBB` overrides for any `--cc-*` token, plus incremental edits on top of any existing theme via `remixFrom` | `list_design_options` + `build_theme_pack(remixFrom, profile, material, font, bubble, glow, radius, overrides)` |
| **Stickers & native cc-haha pets** | Up to 4 custom AI stickers (composer/corner/sidebar, auto white-backdrop cutout) plus a custom desktop pet installed safely into cc-haha’s native pet directory | `get_asset_prompt("sticker" / "pet")` → `build_theme_pack(stickerPaths, petImagePath)` → `install_theme_pet` |
| **Readability audit & auto-repair** | Offline validation of up to 54 light/dark UI & syntax-contrast rules, with automatic contrast solver repair and SHA-256 verified repacking | `audit_theme_pack` → `repair_theme_pack` |
| **Zero-restart hot-swap & live tweaks** | Hot-apply into running "cc-haha (themes)" with `renderVerified` receipts & automatic rollback; chat-tweak translucency, glass, effect strength, 60fps smooth mode, day/night scheduling, or reset to `null` | `install_theme_pack(activate: true)` / `apply_live_theme` / `tweak_cchaha_theme` |

> [!NOTE]
> All 11 tools (including `bubble`, `glow`, `radius`, `overrides`, `remixFrom` incremental editing, and custom border/particle/sticker/pet auto-cutouts) ship inside the `v0.1.16` desktop bundle. Homepage `N°06`, the Studio `AI / MCP` drawer, and `/help/#mcp` also include an interactive **fill-in-the-blank MCP prompt builder** so you can tick what you want customized and copy one ready-to-run prompt. Automatic white-backdrop cutout uses local Python Pillow (`get_cchaha_status` reports availability); without Pillow, supply transparent PNGs or use the browser studio’s zero-dependency Canvas cutout.

### 3. Connected usage examples (plus optional AI-assisted setup)

- **Craft a bespoke full-custom theme & hot-apply live** (once MCP is connected):

```text
Use the cc-haha-skin local MCP to craft a custom “Rainy Cyber Study” theme: check readiness with get_cchaha_status, call get_asset_prompt for a 16:10 background, a bespoke 9-slice frame, a custom animated particle sprite (fall/rise/float) and a pet (or pick built-ins via list_design_options / pure-colour), pass local image paths to build_theme_pack (backgroundPath, frameImagePath, particleImagePath, petImagePath with autoCutout), run all 54 checks with audit_theme_pack (auto-fix with repair_theme_pack if needed), and hot-apply live in cc-haha via install_theme_pack (activate: true).
```

- **Haven’t installed the manager yet?** Ask any terminal-capable AI assistant (cc-haha, Claude Code, Codex, Cursor, Antigravity) to install & connect it for you:

```text
Please install the latest cc-haha-skin desktop manager for my OS from https://cc-haha-skin.com/help/?lang=en#install (per-user install only; do not modify unmodified cc-haha), register its bundled local MCP server (cc-haha-skin-mcp) in this client, and verify with get_cchaha_status and list_local_themes.
```

For all **11 tools**, 5 read-only resources, 3 native prompts, Codex `config.toml` / generic JSON configs and prompt recipes, see the **[full MCP tutorial (apps/mcp/README.md)](apps/mcp/README.md)** and **[online MCP guide](https://cc-haha-skin.com/help/?lang=en#mcp)**.

## What you can do

- **Appearance**: cc-haha's 61 colour variables (light and dark), a full-window picture with frosted glass, five bubble styles, composer glow, code and terminal colours, fonts and sizes, ornamental borders, effects, up to four stickers and a desktop pet.
- **Readability**: 14 base rules per light/dark variant, plus 4 pixel checks when a background picture is present and 9 code checks when syntax colours are enabled. With both enabled, that is 27 per variant, 54 in total; the count follows your settings. One-click fixes are available.
- **Making**: a bilingual studio with a ten-role palette, shared colour picker and click-to-recolour preview (independent light/dark variants with live contrast flags), several drafts saved on your device, theme codes and share links, "Create from this" with credit to the original author.
- **Component customisation**: validated component CSS with restricted components, properties and values, applied before export with the pack; arbitrary CSS is not supported.
- **Community**: submissions, automatic checks, human review, likes, favourites, view and download statistics, daily/weekly/monthly/all-time rankings, comments, follows and collections. Email/password, Google, GitHub and X sign-in are implemented; each needs its own configuration, and enabled methods appear in the sign-in dialog. Email users must verify their address before submitting work or interacting.

The account menu supports switching accounts; cancelling or a failed sign-in keeps the current session. Administrators can confirm bans, unbans, sign-out on all devices and site-account deletion in two steps, and toggle between human review and direct auto-checked publishing in `/review/` (the live site currently publishes automatically after passing all automated checks; switching affects new submissions only).

<details>
<summary><b>Everything, with status</b></summary>

| Feature | Status |
| --- | --- |
| The manager: opens your unmodified cc-haha; the Themes button switches themes, imports theme packs, handles confirmed one-click website installs, bundles the 11-tool local MCP server (with live hot-swap & render verification/rollback) and goes back to the original look; no cc-haha file is changed | Available (v0.1.17). This release passed isolated desktop checks with cc-haha 0.9.3 on Windows. Earlier releases were tested on Windows 11 and Linux. Native macOS testing is pending. |
| Thirty-five official themes: thirty under `CC0 1.0` (7 picture-free coder palettes: Tokyo Midnight, Mocha Pastel, Warm Gruv, Nordic Frost, Obsidian Terminal, Letterpress, Slate Focus; 14 character-free scenery/cozy/space/industrial wallpapers: Rainy Desk, Meadow Breeze, Orbital Blue, Misty Bamboo, Obsidian Forge, Rainy Lantern Alley, Alpine Hearth, Dawn Hills, Night Harbour, Paper & Ink, Moss, Aurora, Stardust, Sunset Sea; 9 original illustrations: Vermilion Pavilion · Warm Atelier, Cloud Sea Skyport, Astral Study, Sakura Atelier, Tactical Ops, Celadon Pavilion, Neon Arcade, Skyline Rooftop, Azure Flowerfield) and five `personal`-use AI mascot/cat themes (Claude Muse · Ginkgo Cloister, GPT Dragon · Wisteria Cloud Stairs, DeepSeek Whale · Abyssal Cabin, Gemini Neko · Twin-Star Sanctuary, Desk Cats Café). Vermilion Pavilion, Night Harbour, Paper & Ink and Stardust carry stickers, Vermilion Pavilion and Paper & Ink include desktop pets, and Vermilion Pavilion bundles a bespoke maple leaf particle sprite | Sources and licence terms: [ASSETS-LICENSE.md](ASSETS-LICENSE.md) |
| Effects: 21 kinds (snow, petals, leaves, drizzle, feathers, starlight, meteor shower, aurora, sunbeams, bokeh, sparkles, fireflies, mist, cloud shadows, ripples, sky lanterns, bubbles, embers, dandelion, butterflies and paper cranes), plus custom particle sprites and two-layer stacking, sharing one wind and each keeping its own time, drawn in depth with soft glows, with amount, speed, size, colour and wind controls, optionally on the new-session page only; the picture drifting slowly and leaning with the pointer. They stand still with “reduce motion” and pause while cc-haha is in the background | Works |
| Pattern backgrounds: without a picture of your own, the studio draws one in the theme's colours: glow, damask, seigaiha waves, ice-crack lattice, deco fans, floral sprigs, clouds, star chart, mesh aura, contour lines, washi paper or terrazzo (with scale and reseed controls) | Works |
| Interface details: five message-bubble styles, a glowing composer, the selected conversation in the accent colour, code and terminal colours that follow the theme (each one checked for readability), tinted scrollbars and selection, corner radius | Works |
| Component appearance: 16 ornament families (filigree, baroque, lace, botanical, art nouveau, waves and clouds, star chart, geometric, circuit, print, fretwork, ruyi clouds, ice crack, vine, pixel border and origami lattice), plus custom PNG/WebP 9-slice composer border frames, with materials, type, prose/code sizes, line spacing, density and conversation background modes | Edit in the studio, then import on desktop |
| Coordinated compositions: distinct placements for crests, woven hems, branches and print marks, with matching sidebar, nameplates and reading surfaces; compare twelve designs on the same image, zoom into components and continue in the studio | See [component appearance](docs/desktop-presentation.md) and [design evidence](docs/visual-design.md) |
| Component CSS: style the sidebar, composer, messages and code separately, validate before applying, and target light/dark modes; no scripts, external URLs or hidden controls | Studio editing, preview, drafts, export and reimport; see [component appearance](docs/desktop-presentation.md) |
| Stickers: up to 4, above the title, on the composer, in a corner or at the foot of the sidebar, never over buttons or text; upload them in the studio, plain white backdrops removed in one click | Works |
| Desktop pet: a theme can bring a pet in cc-haha's own format; installing the theme asks whether to add it to cc-haha | Works (cc-haha 0.7 and later) |
| Themes panel: Themes/Appearance/Settings tabs, search, favourites, recent use, hover preview, personal adjustments and time switching | Works; Alt+Shift+T remains available |
| Theme studio: four ways to start (your picture, an official theme, an AI picture prompt, a pattern); a phase rail and live canvas, with the tools beside the canvas on wide screens and beneath it on narrow ones, and a “Next” step in each phase; six categories, twelve design languages and DIY; focus preview | Online and local |
| Site and studio in Chinese and English, picked from the browser's language, switchable at the top | Works |
| Readability: 14 base rules per variant, plus 4 pixel checks for a background picture and 9 code checks for syntax colours; one-click repair | Count depends on enabled features; 54 in total with both enabled |
| Export a theme pack (`.zip`) and reopen it to keep editing; export → reopen → export gives the same pack | Works |
| Several drafts, saved in your browser; opening another theme never overwrites the one you are editing | Works |
| Theme library: sidebar filters for category, design language, light/dark, colour and background; previews on the cc-haha UI | Online; official themes and demo data are labelled separately |
| Theme pages: licence in plain words, remix lineage, download, start a remix | Online |
| Theme codes and share links: share a colour scheme as a short string | Works |
| Submissions, review, likes, favourites, comments, collections, period rankings, reports, take-downs, account deletion | Implemented; use an enabled sign-in method online, and verify email accounts first |
| Email/password, Google, GitHub and X sign-in | Implemented and tested; configure each method separately. The online sign-in dialog shows enabled methods |
| Deploying to Cloudflare or your own server | Cloudflare Workers + D1 + R2 live in production; includes `npm run deploy:safe` drift-safe deploy, `npm run backup:prod` full cold backup, and `deploy-cloudflare.cmd`. Self-hosting steps: [apps/api](apps/api/) |
| Export the same colours to VS Code, Windows Terminal and Ghostty | Experimental |
| Native custom themes in cc-haha | A proposal to cc-haha (prototype patch), not merged; developers can build a test copy on Windows with `try-cc-haha.cmd`, see [integrations/cc-haha](integrations/cc-haha/) |

Choose ornaments, materials and reading settings in the studio's Components tab. CSS edits require Apply CSS; pending or invalid edits block export and submission with a clear message. Drafts preserve unapplied text, while packs contain checked, applied settings. Desktop and website favourites are separate; website favourites belong to the signed-in account.

</details>

## What a theme can and cannot change

**Deliberate limits:**

- **Keep the existing layout and controls.** Themes change the appearance; compatibility needs to be checked when cc-haha updates.
- **No making approval prompts or high-risk warnings hard to see.** They stay clear under every theme.
- **No arbitrary CSS, scripts or external links.** Values in a pack are checked against fixed formats. Restricted component CSS is implemented and must pass validation before application; it cannot hide controls or load external content. The manager talks to cc-haha over a pipe, without a network port.

The pack format is described in [docs/theme-format.md](docs/theme-format.md).

**Not implemented yet:** Live2D, a new layout runtime, or character outfit switching (one-click `cc-haha-skin://` installation from the website is live with the Windows installer). Zipping an arbitrary project folder does not make it runnable; you can use your own picture, ten-role palette and restricted component settings without starting from a preset. See [component appearance](docs/desktop-presentation.md#自定义作品规划未实现) and the [roadmap](ROADMAP.md).

## FAQ

<details>
<summary>Can I import a pack directly into official cc-haha?</summary>

Currently, import the theme ZIP through the manager. Native theme importing is still a [prototype proposal](integrations/cc-haha/) and has not been merged; you do not need to modify cc-haha yourself to use this project.

</details>

<details>
<summary>Why is the Themes button missing?</summary>

Quit cc-haha completely, including the tray icon, then open "cc-haha (themes)". The manager cannot connect to an already running cc-haha process. If that does not help, follow the [manager troubleshooting steps](apps/manager/#出了问题), check the logs and include your cc-haha version in the report.

</details>

<details>
<summary>What if text is hard to read after changing the picture or colours?</summary>

Run the studio's readability checks and repair, then adjust the picture position and reading surfaces. Light and dark are checked separately; a background picture and syntax colours add checks. One preview alone does not establish readability for both variants.

</details>

<details>
<summary>What happens when official cc-haha updates?</summary>

The manager **never modifies** cc-haha's own files, so official updates install normally and your imported themes stay safe in your user folder (`%LOCALAPPDATA%\cc-haha-skin`). After cc-haha finishes updating, quit its tray icon completely and launch **"cc-haha (themes)"** again. If a future cc-haha release changes internal UI tokens, you can keep using the original cc-haha icon anytime and report the new version in an issue.

</details>

<details>
<summary>Why can't I export or submit?</summary>

After editing component CSS, choose "Apply CSS" and fix any errors. Drafts preserve unapplied text, but packs do not include it. Online submissions require sign-in, and email accounts must be verified first; local editing and export need no sign-in.

</details>

## Local development

Requires Node.js 22.18 or later. There is nothing to install.

```bash
git clone https://github.com/yfcyy889-ops/cc-haha-skin.git
cd cc-haha-skin
npm run dev         # site + backend on http://127.0.0.1:5175 (development login; the name admin is a reviewer)
npm run site        # pages only, no backend
npm run mcp         # local stdio MCP server (zero API key upload; let Claude Code / cc-haha craft & install themes, see apps/mcp/README.md)
npm test            # engine, official theme, backend, MCP and manager tests
```

```
packages/engine      Theme engine: palettes, readability rules, theme pack reading and checks, the styles used in cc-haha. No dependencies.
apps/manager         The manager: opens an unmodified cc-haha in a theme; Windows installer
apps/mcp             Local stdio MCP server: 5-asset prompts, local palette/cutout/pack builder, 54-rule audit & repair, safe import
apps/web             Website: home, theme library, theme pages
apps/studio          Theme studio
apps/api             Community backend: login, submissions, review, favourites, reports (runs on Node or Cloudflare)
themes/              Official themes, one folder each, with licence
scripts/art          Historical procedural backgrounds and decoration tools; current artwork: docs/artwork-2026-10-27.md and docs/artwork-2026-11-10.md
integrations/cc-haha A proposal to cc-haha: prototype patch adding native custom themes
docs/                Theme pack format, architecture, install, privacy
```

## Contributing

Issues and pull requests are welcome; please read [CONTRIBUTING.md](CONTRIBUTING.md). Report security issues privately as described in [SECURITY.md](SECURITY.md).

## Licence

- Code uses layered open-source licensing (see [LICENSE](LICENSE)): `packages/engine/`, `apps/manager/`, `apps/mcp/`, and `scripts/` are [MIT](LICENSE-MIT); the website (`apps/web/`), online studio (`apps/studio/`), and community backend (`apps/api/`) are [GNU AGPL-3.0-or-later](LICENSE-AGPL-3.0) (hosted copies must offer complete Corresponding Source to network users).
- Brand name, canonical domain `cc-haha-skin.com`, and copyright takedown channels are covered in [TRADEMARK.md](TRADEMARK.md).
- Pictures and other assets carry their own licences: 30 official themes are CC0 1.0 (7 classic coder palettes, 14 character-free scenery/lifestyle/space/industrial themes, and 9 original illustrations), and 5 AI mascot/cat official themes are personal use only (no commercial use or redistribution). See [ASSETS-LICENSE.md](ASSETS-LICENSE.md).
- The manager starts the cc-haha you installed yourself; it contains, changes and distributes no cc-haha files.
- cc-haha uses Community Source License 1.0. Our code in the [prototype patch](integrations/cc-haha/) is MIT; a patched cc-haha remains subject to its own licence. This repository distributes no modified builds, and the trial script builds only on your computer.
