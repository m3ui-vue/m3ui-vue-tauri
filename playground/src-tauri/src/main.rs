// No console window on Windows in release builds
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{thread, time::Duration};

// @m3ui-vue/tauri runs in the page, through the window API; its plugin tells it the system's button layout, and
// shows the bootsplash while the app starts (M3_SPLASH=0 skips it)
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_m3ui::init())
        .setup(|app| {
            let main = tauri::Manager::get_webview_window(app, "main");
            if std::env::var("M3_SPLASH").as_deref() == Ok("0") {
                if let Some(main) = main {
                    main.show()?;
                }
                return Ok(());
            }
            // M3_SPLASH_PRESET=banner|minimal|immersive|spotlight|split|expressive|aurora, M3_SPLASH_INDICATOR=linear
            let preset = match std::env::var("M3_SPLASH_PRESET").as_deref() {
                Ok("banner") => tauri_plugin_m3ui::SplashPreset::Banner,
                Ok("minimal") => tauri_plugin_m3ui::SplashPreset::Minimal,
                Ok("immersive") => tauri_plugin_m3ui::SplashPreset::Immersive,
                Ok("spotlight") => tauri_plugin_m3ui::SplashPreset::Spotlight,
                Ok("split") => tauri_plugin_m3ui::SplashPreset::Split,
                Ok("expressive") => tauri_plugin_m3ui::SplashPreset::Expressive,
                Ok("aurora") => tauri_plugin_m3ui::SplashPreset::Aurora,
                _ => tauri_plugin_m3ui::SplashPreset::Classic,
            };
            let indicator = match std::env::var("M3_SPLASH_INDICATOR").as_deref() {
                Ok("linear") => tauri_plugin_m3ui::SplashIndicator::Linear,
                _ => tauri_plugin_m3ui::SplashIndicator::Wavy,
            };
            // M3_SPLASH_DURATION=4000 (ms): a set time, the bar fills by itself
            let duration = std::env::var("M3_SPLASH_DURATION").ok().and_then(|v| v.parse::<u64>().ok());
            let splash = tauri_plugin_m3ui::Splash::new()
                .duration(Duration::from_millis(duration.unwrap_or(0)))
                .preset(preset)
                .indicator(indicator)
                .title("m3ui-vue playground")
                .status("Starting…")
                .footer(format!("Tauri {}", tauri::VERSION))
                // A pretend start: the app's window shows after these steps
                .wait_for_renderer(true)
                .show(app.handle())?;
            thread::spawn(move || {
                for (value, status) in [(0.15, "Reading settings…"), (0.4, "Loading your workspace…"), (0.75, "Syncing projects…"), (1.0, "Ready")] {
                    thread::sleep(Duration::from_millis(duration.map_or(450, |d| d / 4)));
                    if duration.is_some() {
                        splash.status(status);
                    } else {
                        splash.progress(Some(value), Some(status));
                    }
                }
                splash.handoff();
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running the playground");
}
