# tauri-plugin-m3ui

The Rust side of [`@m3ui-vue/tauri`](https://www.npmjs.com/package/@m3ui-vue/tauri): tells its `MTitleBar` which
window buttons the desktop shows and on which side (`gtk-decoration-layout` on Linux: GNOME's default is close alone),
and again whenever the setting changes. It also turns the system title bar back on in a running window under
Wayland, which Tauri alone can't do for a window opened without decorations. Does nothing on Windows and macOS.

```rust
tauri::Builder::default()
    .plugin(tauri_plugin_m3ui::init())
```

Add `"m3ui:default"` to the window's capability. Full guide: [m3ui.dev/integrations/tauri](https://m3ui.dev/integrations/tauri).

MIT
