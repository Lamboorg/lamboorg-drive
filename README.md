# Lamboorg Drive

A fast, themeable **Proton Drive client for Linux**, because the official one is still "in development".

Built with Electron + React + TypeScript. It doesn't reverse-engineer anything: it drives Proton's own
**official `proton-drive` CLI** (built on the Proton Drive SDK), so encryption, sign-in and the API stay
Proton's code. Lamboorg Drive is the UI on top.

| Dark (OLED) | Light |
| --- | --- |
| ![Dark](docs/screenshots/dark.png) | ![Light](docs/screenshots/light.png) |

![Browser-style tabs](docs/screenshots/tabs.png)

## Features

- **Browser-style tabs** that blend into the page. New tab, close, reorder by dragging, middle-click a
  folder to open it in a new tab, per-tab back/forward, reopen closed tab, tabs restored on restart
- **Icon-only sidebar**. Labels show up in a box after you hover for a moment (delay is adjustable)
- **Light theme**: pure white page, gray chrome, OLED-black glossy controls.
  **Dark theme**: true black, gray surfaces, silver controls. Symbiote-style motion throughout
- **My files / folders**: folder cards + file table or grid, sort, search (Ctrl+K), multi-select,
  drag files onto folders or breadcrumbs to move them
- **Upload** files or folders (button, Ctrl+U, or drop them from your file manager, even onto a specific folder)
- **Open** files with your default app, **download**, **rename**, **move to trash** (with Undo), **copy share link**
- **Available offline**: keeps a local copy in `~/Lamboorg Drive/…`, shown in the Availability column
- **Shared** (with me / by me), **Recent** (files you opened or downloaded), **Trash** (restore, delete forever, empty)
- **Account menu**: storage, client settings, and Proton's own **account/Drive settings wrapped inside the
  app as a tab** (sandboxed webview), or open them in your browser
- Transfers indicator with cancel, toasts, keyboard shortcuts everywhere
- **Demo mode** with fake data, handy for UI work without touching your account

## Quick start (CachyOS / Arch, fish-friendly)

```fish
git clone https://github.com/Lamboorg/lamboorg-drive.git
cd lamboorg-drive
bash scripts/setup.sh      # system deps + proton-drive CLI + npm install
npm run dev                # launches the app with hot reload
```

On first launch click **Sign in with browser**. Proton's sign-in page opens, and the session is saved in
your keyring (GNOME Keyring / KWallet). Your password never passes through Lamboorg Drive.

<details>
<summary>Manual setup instead of the script</summary>

```fish
# 1. dependencies (skip nodejs/npm if you already have nodejs-lts)
sudo pacman -S --needed nodejs npm git libsecret gnome-keyring

# 2. Proton's official CLI → ~/.local/bin (check the SHA-512 on Proton's download page)
mkdir -p ~/.local/bin
curl -fL -o ~/.local/bin/proton-drive https://proton.me/download/drive/cli/0.9.0/linux-x64/proton-drive
chmod +x ~/.local/bin/proton-drive
sha512sum ~/.local/bin/proton-drive
~/.local/bin/proton-drive version

# 3. app
npm install
npm run dev
```

Newer CLI release? See <https://proton.me/download/drive/cli/index.html>. Lamboorg Drive also shows an
update notice in Settings when the CLI reports one.
</details>

## Install it as a real app

```fish
npm run dist:pacman
sudo pacman -U dist/lamboorg-drive-*-x64.pacman      # menu entry + icon, launches as "Lamboorg Drive"
```

Or build a portable AppImage with `npm run dist:appimage` (needs `fuse2`).

## How it works

```
┌────────────── Electron renderer (React) ──────────────┐
│  TitleBar+Tabs · Sidebar · Views · Menus · Themes      │
│            src/renderer/src/api.ts (typed)             │
└───────────────▲───────────────────────────────────────┘
                │ allowlisted IPC (src/preload)
┌───────────────┴──────── main process ─────────────────┐
│  ipc.ts → DriveService (transfers, offline, recent)    │
│             │                                          │
│      DriveProvider interface                           │
│       ├─ ProtonProvider → spawns `proton-drive … --json`
│       └─ DemoProvider   → in-memory fake drive         │
└────────────────────────────────────────────────────────┘
```

- Every CLI call is spawned with an argument array (no shell) and user values go after `--`.
- Items are addressed as `/my-files/<node-uid>`, which the CLI resolves directly (fast and rename-proof).
- Sign-in runs `proton-drive auth login --json`. The app picks up the sign-in URL and opens it in your
  browser, or in a small app window if you enable that in Settings.
- Wrapped Proton pages run in a sandboxed `<webview>` limited to `https://*.proton.me`.

## Project structure

```
src/
  main/                       Electron main process
    index.ts                  app lifecycle
    ipc.ts                    every renderer → main handler
    security.ts               navigation / webview hardening
    settings.ts, store.ts     JSON settings in ~/.config/Lamboorg Drive
    windows/                  main window (frameless) + sign-in window
    drive/
      provider.ts             DriveProvider interface ← add new backends here
      service.ts              transfers, open/download, offline copies, recent
      proton/cli.ts           proton-drive runner + output parsing
      proton/provider.ts      Proton backend
      proton/mapper.ts        CLI JSON → DriveItem
      demo-provider.ts        fake data
  preload/index.ts            tiny allowlisted IPC bridge
  shared/                     types shared by all processes
  renderer/src/
    App.tsx                   layout + tab panes
    state/                    tabs, settings, backend, query cache, ui, shortcuts
    components/
      titlebar/               tabs + window buttons
      sidebar/                icon rail + profile menu
      files/                  ItemsPane (list/grid), menus, actions
      page/                   header, toolbar, breadcrumbs, status bar
      common/                 tooltip, menu, modal, toasts, icons…
    views/                    Files, Shared, Recent, Trash, Settings, WebView, sign-in screens
    styles/
      tokens.css              sizes, radii, fonts, motion
      themes/light.css        ← all light colors
      themes/dark.css         ← all dark colors
      components/*.css        one file per UI area, colors only via theme tokens
```

### Making a new theme

1. Copy `src/renderer/src/styles/themes/dark.css` to e.g. `themes/venom-red.css` and change the selector to
   `:root[data-theme='venom-red']`.
2. `@import` it in `styles/index.css`.
3. Add it to `THEMES` in `src/shared/themes.ts` and to the `ThemeName` type in `src/shared/types.ts`.

## Keyboard shortcuts

| | |
| --- | --- |
| New / close / reopen tab | `Ctrl+T` · `Ctrl+W` · `Ctrl+Shift+T` |
| Switch tabs | `Ctrl+Tab`, `Ctrl+1…9` |
| Back / forward | `Alt+←` / `Alt+→`, mouse side buttons |
| My files · Shared · Recent · Trash | `Alt+1…4` |
| Search · Refresh | `Ctrl+K` · `Ctrl+R` |
| New folder · Upload | `Ctrl+Shift+N` · `Ctrl+U` |
| Rename · Trash · Open in new tab | `F2` · `Delete` · middle-click |
| Settings · DevTools | `Ctrl+,` · `Ctrl+Shift+I` |

## Current limits (CLI-side) & roadmap

- **No background two-way sync yet.** The CLI does point-in-time operations. "Available offline" is a
  one-time copy you can refresh. Real sync (watch `~/Lamboorg Drive`, push changes) is the next big step.
- **Storage total**: the CLI only reports used space, not your plan quota. Manage storage opens Proton's page.
- **Transfer progress** shows running/done, not a percentage (the CLI's JSON mode doesn't stream progress).
- **Recent** is local history (files opened/downloaded here). Proton doesn't expose a recents list.
- Trashed folders can't be browsed into (CLI limit). Restore them first.
- Ideas: thumbnails, Photos/Albums tab, share management (invite people), tray icon, persistent CLI session
  via the interactive shell for faster calls.

## Troubleshooting

- **`Electron failed to install correctly`**: run `node node_modules/electron/install.js`.
- **Stuck on sign-in / "You need to login first"**: make sure your keyring is unlocked. Try
  `proton-drive auth login` in a terminal once, then click *Re-check* in Settings.
- **`Illegal instruction` from proton-drive**: use the `linux/x64-baseline` build from Proton's download page.
- **Blank window or flicker on NVIDIA + Wayland**: run it through XWayland with `LAMBOORG_X11=1 npm run dev`
  (or `LAMBOORG_X11=1 lamboorg-drive` for the installed app).
- **Where's my data?** Settings: `~/.config/Lamboorg Drive/`. Offline copies: `~/Lamboorg Drive/`.
  Open-file cache: `~/.cache/lamboorg-drive/`. CLI session: your keyring (`ch.proton.drive/drive-sdk-cli`).

## License

MIT. Unofficial project, not affiliated with or endorsed by Proton AG. Proton Drive is a trademark of Proton AG.
