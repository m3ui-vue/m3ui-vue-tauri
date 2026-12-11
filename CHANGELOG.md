# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.4.0] - 2026-12-11

### Changed

- Works with `@m3ui-vue/m3ui-vue` 2 (peer `^1.13.0 || ^2.0.0`); tested with 2.0.2; the playground is on 2.0.2. The crate
  `tauri-plugin-m3ui` 0.4.0 is unchanged apart from its version (npm package and crate share it)

## [0.3.0] - 2026-12-06

### Added

- Four more bootsplash presets (`SplashPreset::Spotlight`, `Split`, `Expressive`, `Aurora`, and the same names in
  `@m3ui-vue/tauri/splash-html`): the logo under a breathing glow, a landscape primary pane beside the name, the logo on
  a slowly turning M3 Expressive shape, and blurred color fields behind a large name

### Fixed

- A palette or theme picked right before closing the window is kept for the next bootsplash (it used to be lost with
  the wait before saving)

## [0.2.1] - 2026-12-06

### Fixed

- Bootsplash: the app's window no longer flashes white when the splash hands over to it. It takes the splash's
  surface color before it shows, so a window whose page hasn't painted yet (WebKit's) shows that color instead

## [0.2.0] - 2026-12-06

### Added

- Bootsplash: `tauri_plugin_m3ui::Splash` opens a small window from Rust at once (in `setup`, before any page has
  loaded), with the app's logo and name, an M3 progress indicator (wavy by default, or `SplashIndicator::Linear`) and a
  status line, in one of four presets (`Classic`, `Banner`, `Minimal`, `Immersive`, each with its own size, which
  `.size()` changes). It shows the app's window once that has loaded its page (or when the page calls
  `useTauriWindow().splashDone()`, with `.wait_for_renderer(true)`), or after a set `.duration()` over which the bar
  fills by itself, and fades out. The bar moves from Rust (`SplashHandle::progress`) or from the page
  (`splashProgress()`). It's painted with the theme and palette the app last showed (kept in the app data folder), so
  only the first launch uses the defaults. The page is the same as `@m3ui-vue/electron`'s. The app's window should
  start hidden (`"visible": false`); the page's half needs the plugin's `m3ui:default` permission

## [0.1.0] - 2026-12-05

Needs `@m3ui-vue/m3ui-vue` 1.13.0 and Tauri 2. The npm package and the Rust crate share their version.

### Added

- `MTitleBar`: a Material 3 title bar that drags the window and maximizes on double-click, with an app icon, menus
  (the library's `MMenuBar`, inline or in a row below, visible, compact, toggled by Alt or hidden), start/end slots and
  a start or centered title. `controls` applies who draws the window buttons: M3 buttons or traffic lights on a window
  without decorations (`custom`), or the system's (`native`: macOS's traffic lights over the bar, the system title
  bar on Windows and Linux, where this bar then isn't shown). In `native` mode `menus` become the system's menus
  (the window's menu bar on Windows and Linux, the screen's menu bar on macOS, with the app and Edit menus it needs);
  in `custom` mode they're an `MMenuBar` in the bar. Keeps the native theme on `useTheme()`
- `useTauriWindow()`: the window's state (maximized, fullscreen, focused, platform), its actions, taskbar / dock
  progress, badge count and attention requests. A call missing its permission is logged instead of thrown
- `tauri-plugin-m3ui` (Rust crate, optional): tells the bar the desktop's window button layout on Linux
  (`gtk-decoration-layout`), live; MTitleBar's custom buttons follow it (GNOME's default: close alone). It also switches
  the decorations, so `controls` can turn the system title bar back on in a running window under Wayland, and takes the window's
  native menu bar away when switching back to `custom`
