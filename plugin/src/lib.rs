//! The Rust side of `@m3ui-vue/tauri`. One thing a page can't read on its own: which window buttons the desktop
//! shows, and on which side (GNOME's default is a close button alone at the end; elementary puts it at the start).
//! MTitleBar asks for it and lays its buttons out the same way, and follows it when the setting changes.
//!
//! ```no_run
//! tauri::Builder::default()
//!     .plugin(tauri_plugin_m3ui::init())
//!     .run(tauri::generate_context!())
//!     .unwrap();
//! ```
//! Then add `"m3ui:default"` to the window's capability.
//!
//! It also has the bootsplash ([`Splash`]): a small window with the app's logo, a loading bar and a status line while
//! the app starts, handing over to the app's window when that's ready.

use std::collections::HashMap;

use tauri::{plugin::{Builder, TauriPlugin}, webview::PageLoadEvent, Manager, Runtime};

mod splash;
pub use splash::{Splash, SplashHandle, SplashIndicator, SplashPreset, SplashTheme, SPLASH_LABEL};

/// The event the plugin emits with the new layout when the desktop's setting changes
pub const LAYOUT_CHANGED: &str = "m3ui://button-layout";

/// The button layout in GTK's `gtk-decoration-layout` form: the start side's buttons, a colon, the end side's
/// (`"appmenu:close"`, `"close,minimize,maximize:"`). `None` where the desktop has no such setting (Windows, macOS):
/// MTitleBar keeps its own layout there.
#[tauri::command]
async fn button_layout<R: Runtime>(app: tauri::AppHandle<R>) -> Option<String> {
    read_layout(&app).await
}

/// Turns the window's decorations on or off. Tauri's own `setDecorations` can't turn them back on under Wayland for a
/// window created without them: tao gives such a window an empty 1px title bar widget, which GTK keeps drawing in place
/// of the real one (X11 doesn't notice, its window manager draws the frame). This drops that widget first.
#[tauri::command]
async fn set_decorations<R: Runtime>(window: tauri::WebviewWindow<R>, decorations: bool) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        let w = window.clone();
        let (tx, rx) = std::sync::mpsc::channel();
        window
            .run_on_main_thread(move || {
                let _ = tx.send(w.gtk_window().map(|gtk_window| linux::set_decorations(&gtk_window, decorations)).map_err(|e| e.to_string()));
            })
            .map_err(|e| e.to_string())?;
        return rx.recv().map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "linux"))]
    window.set_decorations(decorations).map_err(|e| e.to_string())
}

/// Takes the window's native menu bar away (MTitleBar shows its menus there in `native` mode, and back in the bar in
/// `custom`); Tauri's JavaScript API can set a window menu but not remove one.
#[tauri::command]
fn remove_menu<R: Runtime>(window: tauri::WebviewWindow<R>) -> Result<(), String> {
    window.remove_menu().map(|_| ()).map_err(|e| e.to_string())
}

/// The bootsplash's bar and status line, from a page (`useTauriWindow().splashProgress()`)
#[tauri::command]
fn splash_progress<R: Runtime>(app: tauri::AppHandle<R>, update: splash::Update) {
    splash::update(&app, update.has_progress.then_some(update.progress), update.status);
}

/// A page says it's ready (`useTauriWindow().splashDone()`): the splash hands over to it if it's waiting for it
#[tauri::command]
fn splash_done<R: Runtime>(app: tauri::AppHandle<R>, window: tauri::WebviewWindow<R>) {
    splash::done_from(&app, window.label());
}

/// The page's theme colors, kept for the next launch's splash
#[tauri::command]
fn splash_colors<R: Runtime>(app: tauri::AppHandle<R>, scheme: String, colors: HashMap<String, String>) {
    splash::remember(&app, &scheme, colors);
}

#[cfg(target_os = "linux")]
async fn read_layout<R: Runtime>(app: &tauri::AppHandle<R>) -> Option<String> {
    // GTK settings live on the main thread
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(linux::layout());
    })
    .ok()?;
    rx.recv().ok().flatten()
}

#[cfg(not(target_os = "linux"))]
async fn read_layout<R: Runtime>(_app: &tauri::AppHandle<R>) -> Option<String> {
    None
}

#[cfg(target_os = "linux")]
mod linux {
    use gtk::prelude::*;
    use tauri::{Emitter, Runtime};

    pub fn set_decorations(window: &gtk::ApplicationWindow, decorations: bool) {
        if decorations && window.titlebar().is_some_and(|t| t.is::<gtk::EventBox>()) {
            // tao's placeholder title bar (an empty event box) stands where GTK's own would be, and GTK only builds its
            // own when the window is created: put a header bar there, the system's title bar with the system's buttons
            let bar = gtk::HeaderBar::new();
            bar.set_show_close_button(true);
            bar.set_title(window.title().as_deref());
            // GTK only keeps its own title bar's title in step with the window's
            let follow = bar.clone();
            window.connect_title_notify(move |w| follow.set_title(w.title().as_deref()));
            bar.show();
            window.set_titlebar(Some(&bar));
        }
        window.set_decorated(decorations);
    }

    pub fn layout() -> Option<String> {
        gtk::Settings::default()?.gtk_decoration_layout().map(|s| s.to_string())
    }

    /// Emits the layout again whenever the desktop changes it (GNOME Tweaks, KDE's settings…)
    pub fn watch<R: Runtime>(app: tauri::AppHandle<R>) {
        let main = app.clone();
        let _ = main.run_on_main_thread(move || {
            if let Some(settings) = gtk::Settings::default() {
                settings.connect_gtk_decoration_layout_notify(move |s| {
                    let _ = app.emit(super::LAYOUT_CHANGED, s.gtk_decoration_layout().map(|v| v.to_string()));
                });
            }
        });
    }
}

/// The plugin: register it with `.plugin(tauri_plugin_m3ui::init())`
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("m3ui")
        .invoke_handler(tauri::generate_handler![button_layout, set_decorations, remove_menu, splash_progress, splash_done, splash_colors])
        // The bootsplash's page (see `Splash`)
        .register_uri_scheme_protocol(splash::SCHEME, |ctx, _request| {
            tauri::http::Response::builder()
                .header("Content-Type", "text/html; charset=utf-8")
                .body(splash::page(ctx.app_handle()))
                .unwrap()
        })
        .on_page_load(|webview, payload| {
            if payload.event() == PageLoadEvent::Finished && webview.label() != SPLASH_LABEL {
                splash::page_loaded(webview.app_handle(), webview.label());
            }
        })
        .setup(|app, _api| {
            app.manage(splash::SplashState::default());
            #[cfg(target_os = "linux")]
            linux::watch(app.clone());
            Ok(())
        })
        .build()
}
