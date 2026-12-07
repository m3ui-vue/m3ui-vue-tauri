# @m3ui-vue/tauri

<p>
  <a href="https://www.npmjs.com/package/@m3ui-vue/tauri"><img src="https://img.shields.io/npm/v/@m3ui-vue/tauri?color=blue" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/@m3ui-vue/tauri"><img src="https://img.shields.io/npm/l/@m3ui-vue/tauri" alt="license"></a>
</p>

Tauri 2 integration for [m3ui-vue](https://m3ui.dev), the Material Design 3 component library for Vue 3 + Tailwind
CSS v4: a Material 3 title bar for your window (app icon, menus, M3 window buttons or macOS's traffic lights, themed
from the M3 tokens), plus the app's theme in the native frame, taskbar progress, badges and attention requests.

Everything runs in the page through `@tauri-apps/api`, plus a small optional Rust plugin that tells the bar which
window buttons your desktop shows (GNOME: only close).

**Full guide: [m3ui.dev/integrations/tauri](https://m3ui.dev/integrations/tauri).**

> **0.x.** The API may still change between minor versions.

## Install

```bash
pnpm add @m3ui-vue/tauri @m3ui-vue/m3ui-vue @tauri-apps/api
```

### 1. The plugin (optional, Linux)

A page can't read the desktop's button layout, so without the plugin the custom buttons are always minimize,
maximize and close at the end. With it they follow the system's, live: GNOME's default is close alone, elementary puts
it at the start. It also takes the native menu bar away when you switch back to `custom` (without it an empty one stays), and lets
`controls` switch to `native` on a running window under Wayland, which Tauri alone
can't do for a window opened without decorations (the system title bar wouldn't come back). It does nothing on
Windows and macOS.

```bash
cd src-tauri && cargo add tauri-plugin-m3ui
```

```rust
tauri::Builder::default()
    .plugin(tauri_plugin_m3ui::init())
```

### 2. The window (`src-tauri/tauri.conf.json`)

Open the window the way the bar will want it, so it doesn't flash the system title bar first. Without decorations on
Windows and Linux:

```json
{ "app": { "windows": [{ "label": "main", "title": "My app", "decorations": false }] } }
```

And on macOS, a platform file that keeps the traffic lights over the page (`src-tauri/tauri.macos.conf.json`, merged
over the other on macOS):

```json
{
  "app": {
    "windows": [{
      "label": "main", "title": "My app", "decorations": true,
      "titleBarStyle": "Overlay", "hiddenTitle": true, "trafficLightPosition": { "x": 16, "y": 20 }
    }]
  }
}
```

### 3. Permissions (`src-tauri/capabilities/default.json`)

Tauri 2 lets the page call only what the capabilities allow. A call without its permission is logged in the console
and does nothing.

```json
{
  "identifier": "default",
  "windows": ["main"],
  "permissions": [
    "core:default",
    "m3ui:default",
    "core:window:allow-minimize",
    "core:window:allow-toggle-maximize",
    "core:window:allow-close",
    "core:window:allow-start-dragging",
    "core:window:allow-set-decorations",
    "core:window:allow-set-title-bar-style",
    "core:window:allow-set-theme",
    "core:window:allow-set-progress-bar",
    "core:window:allow-set-badge-count",
    "core:window:allow-request-user-attention"
  ]
}
```

`m3ui:default` only with the plugin; the last three only if you use progress, badges or attention.

### 4. The page

```ts
// main.css, after the library's own imports
@import '@m3ui-vue/tauri/styles';
```

```vue
<script setup lang="ts">
import { MTitleBar } from '@m3ui-vue/tauri'
</script>

<template>
  <div class="flex h-screen flex-col">
    <MTitleBar title="My app" :icon="icon" :menus="menus" color="surface-container" @menu-select="onMenu">
      <template #end><MIconButton icon="search" size="xs" /></template>
    </MTitleBar>
    <main class="min-h-0 flex-1 overflow-auto"><!-- … --></main>
  </div>
</template>
```

The bar drags the window, and double-clicking it maximizes. Buttons, links, fields and menus inside it stay
clickable; mark anything else that should be with `data-no-drag`.

| Prop | Default | |
|---|---|---|
| `controls` | `'auto'` | `'custom'`: no decorations; the bar draws the buttons and the menus (an `MMenuBar`). `'native'`: the system's title bar and menus: on macOS the traffic lights over the bar and the menus in the menu bar at the top of the screen; on Windows and Linux the system title bar with the menus as the window's native menu bar, and this bar isn't shown (it would repeat the title). `'auto'`: native on macOS, custom elsewhere. Applied to the window live |
| `height` | `40` | Height of the bar in px |
| `title` | | Window title (or the default slot) |
| `icon` | | App icon: an image (path, import, URL, data: URL; shown at 20px) or a Material Symbol name |
| `menus` | | `MenuBarMenu[]` (File, Edit…): the library's `MMenuBar` in `custom` mode (icons, shortcut hints, checks, dividers, submenus), the system's menus in `native` mode. Each item's `onSelect` runs, and `menu-select` gets every chosen item. Native menus have no icons, show `selected` as a check, and **bind** the shortcuts (`Ctrl+N` becomes `CmdOrCtrl+N`): don't bind those keys yourself in that mode. On macOS the app menu (About, Hide, Quit) comes first, and a standard Edit menu (what makes ⌘C/⌘V work) unless yours is called Edit |
| `menusPosition` | `'inline'` | `custom` only: `'inline'`, menus in the bar after the icon; `'below'`, a row of their own under it (classic) |
| `menusVisibility` | `'visible'` | `custom` only: `'visible'`, `'compact'` (one ☰ button), `'toggle'` (shown by Alt), `'hidden'` |
| `syncNativeTheme` | `true` | Keep the native frame, dialogs and menus on the app's `useTheme()` choice |
| `color` | `'surface'` | An M3 role or any CSS color |
| `titleAlign` | `'start'` | `'start'` or `'center'` |
| `buttons` | the system's, or all three | `custom` only: which of `'minimize'`, `'maximize'`, `'close'`. By default the desktop's, in its order (Linux, with the plugin), all three elsewhere |
| `side` | `'auto'` | `custom` only: `'start'`, `'end'`, or `'auto'` (the desktop's side with the plugin, the start on macOS, the end elsewhere) |
| `look` | `'auto'` | `custom` only: `'m3'` icon buttons, `'traffic-lights'`, or `'auto'` (by platform) |

Slots: `default` (title), `icon`, `start` (after the icon and menus), `end`, and `controls` to draw the buttons yourself
(`{ minimize, toggleMaximize, close, maximized, focused }`). The room left for macOS's traffic lights is the CSS
variable `--m3-title-bar-lights-room` (80px).

Outside Tauri the bar renders without buttons, so the same app also runs in a browser.

**Windows:** a window without decorations has no Windows 11 snap layouts on the maximize button (Tauri can't draw
the system's buttons over the page, as Electron can). Use `controls="native"` there if you need them.

### `useTauriWindow()`

The window's state, reactive, and its actions, for anything besides the bar:

```ts
const win = useTauriWindow()
// refs: isTauri, ready, controls, platform, isMac, maximized, fullscreen, focused, buttonLayout (with the plugin)
win.minimize(); win.toggleMaximize(); win.close(); win.startDragging()
win.setControls('custom')         // what MTitleBar does from its `controls` prop
win.setProgress(0.4)              // taskbar / dock progress, 0–1; 'indeterminate'; null removes it
win.setBadge(3)                   // dock / launcher badge; 0 clears it
win.requestAttention()            // flash the taskbar / bounce the dock while unfocused
win.setTheme('dark')              // the native theme by hand (MTitleBar already follows useTheme())
```

### Bootsplash

A small window shown the moment the app starts, with a loading bar and a status line (Discord's launcher is the
idea), that hands over to your window once it's ready. The plugin opens it from Rust before any page has loaded and
serves it from its own protocol; it's the same page as `@m3ui-vue/electron`'s, drawn from M3 parts, in eight presets
(`Classic`, `Banner`, `Minimal`, `Immersive`, `Spotlight`, `Split`, `Expressive`, `Aurora`) with the wavy or flat progress indicator.

```rust
// src-tauri/src/main.rs (the app's window has "visible": false in tauri.conf.json)
.setup(|app| {
    let splash = tauri_plugin_m3ui::Splash::new()
        .title("Acme")
        .logo(include_bytes!("../icons/128x128.png").to_vec(), "image/png")
        .preset(tauri_plugin_m3ui::SplashPreset::Classic)
        .show(app.handle())?;
    splash.progress(Some(0.3), Some("Loading your workspace…")); // None: indeterminate
    Ok(())
})
```

It goes when the app's window has loaded its page, after `min_duration` (700 ms). `.wait_for_renderer(true)` waits
for the page instead (`useTauriWindow().splashDone()`, which can also move the bar with `splashProgress()`), and
`.duration(d)` sets a time: the bar fills by itself over it, and it still waits for the app if that's slower. `.size()`,
`.logo_size()`, `.indicator()`, `.color()`, `.theme()`, `.rounded()`, `.font_family()`, `.footer()`, `.handoff_to()`
and `.timeout()` (20 s) tune the rest. From the second launch on it's painted with the theme and palette the app last
showed (kept in the app data folder as `m3-splash.json`; `.remember(false)` turns it off).

### Remembered size, links in the browser

Tauri's official plugins already do these: [`window-state`](https://v2.tauri.app/plugin/window-state/) reopens the
window with its last size, position and maximized state, and [`opener`](https://v2.tauri.app/plugin/opener/) opens
links in the system browser.

| Feature | Platforms |
|---|---|
| Native theme | all (app-wide on macOS and Linux) |
| Taskbar progress | Windows, macOS, Linux with libunity (e.g. GNOME with Ubuntu's dock) |
| Badge | macOS, some Linux launchers |
| Attention | all |

## Playground

Needs Rust and [Tauri's system dependencies](https://v2.tauri.app/start/prerequisites/).

```bash
pnpm install
pnpm -C playground dev    # after the bootsplash (M3_SPLASH=0 skips it; M3_SPLASH_PRESET=banner, M3_SPLASH_INDICATOR=linear,
                          # M3_SPLASH_DURATION=4000 try the options)
```

## License

MIT
