# Lamboorg Drive

A fast, themeable **Proton Drive client for Linux** with **two-way sync**, because the official one is still "in development".

Built with Electron + React + TypeScript. It doesn't reverse-engineer anything: it drives Proton's own
**official `proton-drive` CLI** (built on the Proton Drive SDK), so encryption, sign-in and the API stay
Proton's code. Lamboorg Drive is the UI on top.

| Dark (OLED) | Light |
| --- | --- |
| ![Dark](docs/screenshots/dark.png) | ![Light](docs/screenshots/light.png) |

![Browser-style tabs](docs/screenshots/tabs.png)

## Install (AppImage, any distro)

1. Install Proton's official CLI once (the app talks to Proton through it):
   ```bash
   mkdir -p ~/.local/bin
   curl -fL -o ~/.local/bin/proton-drive https://proton.me/download/drive/cli/0.9.0/linux-x64/proton-drive
   chmod +x ~/.local/bin/proton-drive
   ```
   (check the SHA-512 on <https://proton.me/download/drive/cli/index.html>)
2. Download **`Lamboorg-Drive-x.y.z-x86_64.AppImage`** from
   [Releases](https://github.com/Lamboorg/lamboorg-drive/releases/latest), then:
   ```bash
   chmod +x Lamboorg-Drive-*.AppImage
   ./Lamboorg-Drive-*.AppImage
   ```
   If it doesn't start, install FUSE 2 (`fuse2` on Arch, `libfuse2` on Debian/Ubuntu).
3. Click **Sign in with browser**. The app **updates itself** from GitHub Releases after that.

Arch/CachyOS users can also grab the `.pacman` package from the same release: `sudo pacman -U lamboorg-drive-*.pacman`.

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
- **New document / spreadsheet** (New menu, right-click on empty space, Ctrl+Alt+D / Ctrl+Alt+S): makes a blank
  Proton Doc or Sheet in the folder you're in and opens it in a tab. Existing Docs and Sheets open straight in a tab too
- **Available offline**: keeps a local copy in `~/Lamboorg Drive/…`, shown in the Availability column
- **Shared** (with me / by me), **Recent** (files you opened or downloaded), **Trash** (restore, delete forever, empty)
- **Account menu**: storage, client settings, and Proton's own **account/Drive settings wrapped inside the
  app as a tab** (sandboxed webview), or open them in your browser
- Transfers indicator with cancel, toasts, keyboard shortcuts everywhere
- **Two-way sync** of a folder on your PC with your whole drive (or one folder). Reacts to changes as they
  happen, built safety-first (see below)
- **Tray icon**: closing the window keeps sync running; optional start on login (hidden in the tray)
- **Auto-updates** from GitHub Releases (AppImage + pacman package)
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

## Two-way sync: how it stays safe

Turn it on in **Settings → Two-way sync** (or right-click a folder → *Sync this folder to this PC*). By default
`~/Proton Drive` ↔ *My files*.

- **It knows which side changed.** After every round it stores a snapshot of both sides. A file only counts as
  "deleted" if it was seen in sync before. A missing file without history is just new on the other side.
- **First sync only merges.** Files on one side are copied to the other, identical files are matched by
  SHA-1, nothing is deleted.
- **Newest edit wins, nothing is lost.** If a file changed on both sides, the more recent edit keeps the
  name and the other version is saved next to it as `name (conflict 2026-12-05 1403 local).ext`.
- **Delete vs. edit → the edit wins.** Deleted here but edited on Proton (or the reverse)? The file is kept.
- **Deletions are recoverable.** Proton-side deletes go to Proton's trash, local deletes go to your system
  trash. Uploads create new revisions, so Proton's version history keeps older versions.
- **Mass deletions pause.** If one round would delete more than 25 files (adjustable) or most of your files,
  sync stops and asks: *Delete (to trash)* or *Restore them*.
- **Errors never look like deletions.** A failed Proton listing or a missing/unmounted sync folder aborts the
  round instead of deleting anything.
- **No half files.** Downloads land in a hidden staging folder and are moved into place atomically, after
  re-checking that you didn't edit the file meanwhile. Files still being written are left until they settle.
  Temp/lock files (`.part`, `.~lock.*`, `~$*`, …) are ignored.
- **Renames are renames.** Moving/renaming a file or folder on either side is replayed as a move, not
  re-uploaded/re-downloaded.

![Sync panel](docs/screenshots/sync.png)

These rules are covered by automated tests (`npm test`, see `test/sync.test.ts`), which also run before
every release.

How it reacts: local changes are picked up instantly through a file watcher, and Proton is checked every
2 minutes (adjustable; the CLI has no push notifications yet).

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
    sync/
      planner.ts              pure decision table (what to do for each path) + rename detection
      engine.ts               runs one sync round safely (transfers, conflicts, trash)
      manager.ts              watcher, interval, status → UI
      scan.ts, ignore.ts      local/remote scanning, ignored temp files
    tray.ts, updater.ts       tray icon, auto-updates (electron-updater + GitHub Releases)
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
| New Proton document · spreadsheet | `Ctrl+Alt+D` · `Ctrl+Alt+S` |
| Rename · Trash · Open in new tab | `F2` · `Delete` · middle-click |
| Settings · DevTools · Quit | `Ctrl+,` · `Ctrl+Shift+I` · `Ctrl+Q` |

## Releasing

Bump `version` in `package.json` and push to `main` (pushing a `vX.Y.Z` tag works too):

```fish
npm version patch --no-git-tag-version; and git commit -am "Release"; and git push
```

The *Release* GitHub Action runs the tests, builds the AppImage + pacman package and publishes them as a
GitHub Release (tag `vX.Y.Z`) with `latest-linux.yml`. Installed apps pick the update up on their own.
Versions that are already released are skipped.

## Current limits (CLI-side) & roadmap

- **Proton changes are polled**, not pushed (the CLI has no live events). Local changes sync instantly.
- **Sync talks to Proton one CLI process per call**, so the first sync of a huge drive takes a while.
- **Storage total**: the CLI only reports used space, not your plan quota. Manage storage opens Proton's page.
- **Transfer progress** shows running/done, not a percentage (the CLI's JSON mode doesn't stream progress).
- **Recent** is local history (files opened/downloaded here). Proton doesn't expose a recents list.
- Trashed folders can't be browsed into (CLI limit). Restore them first.
- Ideas: in-app CLI installer, thumbnails, Photos/Albums tab, share management (invite people),
  persistent CLI session via the interactive shell for faster calls, selective sync.

## Troubleshooting

- **`Electron failed to install correctly`**: run `node node_modules/electron/install.js`.
- **Stuck on sign-in / "You need to login first"**: make sure your keyring is unlocked. Try
  `proton-drive auth login` in a terminal once, then click *Re-check* in Settings.
- **`Illegal instruction` from proton-drive**: use the `linux/x64-baseline` build from Proton's download page.
- **Blank window or flicker on NVIDIA + Wayland**: run it through XWayland with `LAMBOORG_X11=1 npm run dev`
  (or `LAMBOORG_X11=1 lamboorg-drive` for the installed app).
- **No tray icon on GNOME**: enable the *AppIndicator and KStatusNotifierItem Support* extension
  (`gnome-shell-extension-appindicator`). Without it, closing the window still keeps sync running. Launch the
  app again to bring the window back, or turn off *Keep running in the tray* in Settings.
- **Where's my data?** Settings and sync state: `~/.config/Lamboorg Drive/`. Sync folder: `~/Proton Drive/`.
  Offline copies: `~/Lamboorg Drive/`.
  Open-file cache: `~/.cache/lamboorg-drive/`. CLI session: your keyring (`ch.proton.drive/drive-sdk-cli`).

## License

MIT. Unofficial project, not affiliated with or endorsed by Proton AG. Proton Drive is a trademark of Proton AG.
