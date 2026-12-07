//! The bootsplash: a small window shown at once while the app starts (its logo and name, an M3 linear progress
//! indicator, a status line), handing over to the app's window when that's ready. The page is
//! `splash.html` (written by `pnpm gen:splash` from the npm package's `src/splashHtml.ts`, the same page
//! `@m3ui-vue/electron` shows), served from the `m3ui-splash` protocol with its `{{slots}}` filled here.

use std::{
    collections::{HashMap, HashSet},
    sync::Mutex,
    time::{Duration, Instant},
};

use serde::Deserialize;
use tauri::{
    webview::PageLoadEvent, AppHandle, Manager, Runtime, Theme, Url, WebviewUrl, WebviewWindowBuilder,
};

const TEMPLATE: &str = include_str!("splash.html");
/// The splash window's label
pub const SPLASH_LABEL: &str = "m3ui-splash";
pub(crate) const SCHEME: &str = "m3ui-splash";
const COLORS_FILE: &str = "m3-splash.json";

/// The M3 tokens the page's colors stand for, in the template's order (`--<key>` custom properties)
const KEYS: [&str; 8] = ["surface", "onSurface", "onSurfaceVariant", "primary", "onPrimary", "secondaryContainer", "primaryContainer", "onPrimaryContainer"];
const LIGHT: [&str; 8] = ["#f7f2fa", "#1d1b20", "#49454f", "#6750a4", "#ffffff", "#e8def8", "#eaddff", "#4f378b"];
const DARK: [&str; 8] = ["#1d1b20", "#e6e0e9", "#cac4d0", "#d0bcff", "#381e72", "#4a4458", "#4f378b", "#eaddff"];

/// The layout (each with its own window and logo size; `size` and `logo_size` change them)
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SplashPreset {
    /// Logo, name, the bar and the status on the surface (300 × 340)
    Classic,
    /// Landscape on the primary container: the logo beside a large name and the status, the bar along the bottom (520 × 280)
    Banner,
    /// Just the logo and a short bar (240 × 240; the name stays as the accessible label)
    Minimal,
    /// The whole window in the primary color (360 × 420)
    Immersive,
    /// The logo under a soft glow of the primary that breathes, the bar along the bottom edge (320 × 360)
    Spotlight,
    /// Landscape: a primary pane with the logo and its circles beside the name, status and bar (560 × 300)
    Split,
    /// The logo on an M3 Expressive shape (a 9-sided cookie) turning slowly, a softer one around it (320 × 380)
    Expressive,
    /// Blurred color fields drifting behind a large name set to the start, editorial style (440 × 300)
    Aurora,
}

impl SplashPreset {
    fn name(self) -> &'static str {
        match self {
            Self::Classic => "classic",
            Self::Banner => "banner",
            Self::Minimal => "minimal",
            Self::Immersive => "immersive",
            Self::Spotlight => "spotlight",
            Self::Split => "split",
            Self::Expressive => "expressive",
            Self::Aurora => "aurora",
        }
    }
    fn size(self) -> (f64, f64) {
        match self {
            Self::Classic => (300.0, 340.0),
            Self::Banner => (520.0, 280.0),
            Self::Minimal => (240.0, 240.0),
            Self::Immersive => (360.0, 420.0),
            Self::Spotlight => (320.0, 360.0),
            Self::Split => (560.0, 300.0),
            Self::Expressive => (320.0, 380.0),
            Self::Aurora => (440.0, 300.0),
        }
    }
    fn logo_size(self) -> u32 {
        match self {
            Self::Classic => 96,
            Self::Banner => 72,
            Self::Minimal | Self::Immersive => 112,
            Self::Spotlight => 88,
            Self::Split => 96,
            Self::Expressive => 80,
            Self::Aurora => 48,
        }
    }
}

/// The progress indicator: M3 Expressive's wavy one (default), or the flat line
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SplashIndicator {
    Wavy,
    Linear,
}

/// Light or dark
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SplashTheme {
    Light,
    Dark,
    /// The system's (default)
    System,
}

/// The bootsplash, configured with its builder methods and opened with [`Splash::show`]:
///
/// ```ignore
/// # fn main() {
/// tauri::Builder::default()
///     .plugin(tauri_plugin_m3ui::init())
///     .setup(|app| {
///         tauri_plugin_m3ui::Splash::new()
///             .title("Acme")
///             .logo(include_bytes!("../icons/128x128.png").to_vec(), "image/png")
///             .footer(format!("v{}", app.package_info().version))
///             .show(app.handle())?;
///         Ok(())
///     })
///     .run(tauri::generate_context!())
///     .unwrap();
/// # }
/// ```
///
/// Give the app's window `"visible": false` in tauri.conf.json: the splash shows it when it's ready.
#[derive(Clone, Debug)]
pub struct Splash {
    preset: SplashPreset,
    indicator: SplashIndicator,
    title: Option<String>,
    logo: Option<String>,
    logo_size: Option<u32>,
    status: String,
    progress: Option<f64>,
    footer: String,
    theme: SplashTheme,
    light: HashMap<String, String>,
    dark: HashMap<String, String>,
    remember: bool,
    size: Option<(f64, f64)>,
    rounded: bool,
    font_family: String,
    min_duration: Duration,
    duration: Duration,
    handoff_to: String,
    wait_for_renderer: bool,
    timeout: Duration,
}

impl Default for Splash {
    fn default() -> Self {
        Self::new()
    }
}

impl Splash {
    pub fn new() -> Self {
        Self {
            preset: SplashPreset::Classic,
            indicator: SplashIndicator::Wavy,
            title: None,
            logo: None,
            logo_size: None,
            status: String::new(),
            progress: None,
            footer: String::new(),
            theme: SplashTheme::System,
            light: HashMap::new(),
            dark: HashMap::new(),
            remember: true,
            size: None,
            // Transparent corners: Windows. macOS needs tauri's `macos-private-api`, and a Linux window manager without
            // a compositor paints them black
            rounded: cfg!(windows),
            font_family: "system-ui, sans-serif".into(),
            min_duration: Duration::from_millis(700),
            duration: Duration::ZERO,
            handoff_to: "main".into(),
            wait_for_renderer: false,
            timeout: Duration::from_secs(20),
        }
    }
    /// The layout (default [`SplashPreset::Classic`])
    pub fn preset(mut self, preset: SplashPreset) -> Self {
        self.preset = preset;
        self
    }
    /// The progress indicator (default [`SplashIndicator::Wavy`])
    pub fn indicator(mut self, indicator: SplashIndicator) -> Self {
        self.indicator = indicator;
        self
    }
    /// The app's name, under the logo (default: the product name)
    pub fn title(mut self, title: impl Into<String>) -> Self {
        self.title = Some(title.into());
        self
    }
    /// The logo's bytes and their MIME type (`include_bytes!` an icon). Without one, the title's initial in a circle
    pub fn logo(mut self, bytes: Vec<u8>, mime: &str) -> Self {
        self.logo = Some(format!("data:{};base64,{}", mime, base64(&bytes)));
        self
    }
    /// The logo as a URL (`data:` or `https:`)
    pub fn logo_url(mut self, url: impl Into<String>) -> Self {
        self.logo = Some(url.into());
        self
    }
    /// The logo's size in px (default per preset: 96 classic, 72 banner, 112 minimal and immersive, 88 spotlight, 96
    /// split, 80 expressive, 48 aurora)
    pub fn logo_size(mut self, px: u32) -> Self {
        self.logo_size = Some(px.max(16));
        self
    }
    /// The first status line
    pub fn status(mut self, status: impl Into<String>) -> Self {
        self.status = status.into();
        self
    }
    /// The first progress, 0–1; `None` (default) for an indeterminate bar
    pub fn progress(mut self, progress: Option<f64>) -> Self {
        self.progress = progress;
        self
    }
    /// A line at the bottom, e.g. the version
    pub fn footer(mut self, footer: impl Into<String>) -> Self {
        self.footer = footer.into();
        self
    }
    pub fn theme(mut self, theme: SplashTheme) -> Self {
        self.theme = theme;
        self
    }
    /// A first-launch color, for one scheme (`"primary"`, `"surface"`… as `M3SplashColors`; any CSS color). Later
    /// launches use the theme and palette the app last showed (see [`Splash::remember`])
    pub fn color(mut self, theme: SplashTheme, key: &str, value: impl Into<String>) -> Self {
        let value = value.into();
        if theme != SplashTheme::Dark {
            self.light.insert(key.into(), value.clone());
        }
        if theme != SplashTheme::Light {
            self.dark.insert(key.into(), value);
        }
        self
    }
    /// Paint later launches with the colors the app last showed (`useTauriWindow` keeps them in the app data
    /// folder). Default true
    pub fn remember(mut self, remember: bool) -> Self {
        self.remember = remember;
        self
    }
    /// Window size (default per preset: classic 300 × 340, banner 520 × 280, minimal 240 × 240, immersive 360 × 420,
    /// spotlight 320 × 360, split 560 × 300, expressive 320 × 380, aurora 440 × 300)
    pub fn size(mut self, width: f64, height: f64) -> Self {
        self.size = Some((width, height));
        self
    }
    /// Rounded corners on a transparent window (default on Windows only; ignored on macOS)
    pub fn rounded(mut self, rounded: bool) -> Self {
        self.rounded = rounded;
        self
    }
    /// Default `system-ui, sans-serif`: the app's fonts aren't loaded in the splash
    pub fn font_family(mut self, font: impl Into<String>) -> Self {
        self.font_family = font.into();
        self
    }
    /// It stays at least this long once shown, so a fast start doesn't flash it (default 700 ms)
    pub fn min_duration(mut self, d: Duration) -> Self {
        self.min_duration = d;
        self
    }
    /// A set time: the bar fills by itself over it and the splash stays that long, or until the app is ready if that
    /// takes longer. Leave it out to go as soon as the app is ready, driving the bar with
    /// [`SplashHandle::progress`] (or leaving it indeterminate)
    pub fn duration(mut self, d: Duration) -> Self {
        self.duration = d;
        self
    }
    /// The window it hands over to (default `"main"`)
    pub fn handoff_to(mut self, label: impl Into<String>) -> Self {
        self.handoff_to = label.into();
        self
    }
    /// Hand over when the page calls `useTauriWindow().splashDone()` rather than when it has loaded
    pub fn wait_for_renderer(mut self, wait: bool) -> Self {
        self.wait_for_renderer = wait;
        self
    }
    /// Show the app's window anyway after this long (default 20 s)
    pub fn timeout(mut self, d: Duration) -> Self {
        self.timeout = d;
        self
    }

    /// Opens the splash now (call it in `setup`), and hands over when the app's window is ready. The handle moves the
    /// bar from Rust while the app loads
    pub fn show<R: Runtime>(self, app: &AppHandle<R>) -> tauri::Result<SplashHandle<R>> {
        let state = app.state::<SplashState>();
        let (width, height) = self.size.unwrap_or_else(|| self.preset.size());
        let rounded = self.rounded && !cfg!(target_os = "macos");
        let title = self.title.clone().unwrap_or_else(|| app.package_info().name.clone());
        let url = if cfg!(any(windows, target_os = "android")) {
            format!("http://{SCHEME}.localhost/")
        } else {
            format!("{SCHEME}://localhost/")
        };
        let timeout = self.timeout;
        // The scheme now (setup runs on the main thread), from the app's window: the protocol's handler can't ask a
        // window from there
        let dark = match self.theme {
            SplashTheme::Dark => true,
            SplashTheme::Light => false,
            SplashTheme::System => app.get_webview_window(&self.handoff_to).and_then(|w| w.theme().ok()) == Some(Theme::Dark),
        };
        *state.inner.lock().unwrap() = Some(Inner {
            dark,
            splash: Splash { rounded, title: Some(title.clone()), ..self.clone() },
            shown_at: None,
            done: false,
            page_ready: false,
        });

        let builder = WebviewWindowBuilder::new(app, SPLASH_LABEL, WebviewUrl::CustomProtocol(Url::parse(&url).expect("splash url")))
            .title(title)
            .inner_size(width, height)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .decorations(false)
            .center()
            .visible(false)
            .on_page_load(|window, payload| {
                if payload.event() != PageLoadEvent::Finished {
                    return;
                }
                let app = window.app_handle().clone();
                let state = app.state::<SplashState>();
                {
                    let mut guard = state.inner.lock().unwrap();
                    let Some(inner) = guard.as_mut() else { return };
                    inner.page_ready = true;
                    inner.shown_at.get_or_insert_with(Instant::now);
                    // What changed while it loaded
                    let _ = window.eval(set_script(inner.splash.progress, Some(&inner.splash.status)));
                }
                let _ = window.show();
                // The app's window may have been ready before the splash was
                if !state.wait_for_renderer() && state.loaded.lock().unwrap().contains(&state.target()) {
                    handoff(&app);
                }
            });
        #[cfg(not(target_os = "macos"))]
        let builder = builder.transparent(rounded);
        builder.build()?;

        // Never stuck: if the page never says it's ready, show the app's window anyway
        let later = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(timeout);
            handoff(&later);
        });
        Ok(SplashHandle { app: app.clone() })
    }
}

/// A running splash, from Rust (clone it into the threads that load the app)
#[derive(Clone)]
pub struct SplashHandle<R: Runtime> {
    app: AppHandle<R>,
}

impl<R: Runtime> SplashHandle<R> {
    /// Sets the bar (0–1; `None` for indeterminate) and, if given, the status line
    pub fn progress(&self, value: Option<f64>, status: Option<&str>) {
        update(&self.app, Some(value), status.map(str::to_string));
    }
    /// Sets the status line
    pub fn status(&self, text: &str) {
        update(&self.app, None, Some(text.to_string()));
    }
    /// Hands over now (after `min_duration`), whether the app's window has loaded or not
    pub fn handoff(&self) {
        handoff(&self.app);
    }
}

/// What a running splash keeps
struct Inner {
    splash: Splash,
    dark: bool,
    shown_at: Option<Instant>,
    done: bool,
    page_ready: bool,
}

#[derive(Default)]
pub(crate) struct SplashState {
    inner: Mutex<Option<Inner>>,
    /// The windows whose page has finished loading (the handoff target may finish before the splash opens)
    loaded: Mutex<HashSet<String>>,
}

impl SplashState {
    fn target(&self) -> String {
        self.inner.lock().unwrap().as_ref().map(|i| i.splash.handoff_to.clone()).unwrap_or_default()
    }
    fn wait_for_renderer(&self) -> bool {
        self.inner.lock().unwrap().as_ref().is_some_and(|i| i.splash.wait_for_renderer)
    }
}

/// The plugin's page-load hook: the handoff target finished loading
pub(crate) fn page_loaded<R: Runtime>(app: &AppHandle<R>, label: &str) {
    let state = app.state::<SplashState>();
    state.loaded.lock().unwrap().insert(label.to_string());
    let ready = state.inner.lock().unwrap().as_ref().is_some_and(|i| i.page_ready && !i.splash.wait_for_renderer && i.splash.handoff_to == label);
    if ready {
        handoff(app);
    }
}

/// `splashDone()` from a page: hand over to that window if it's the target
pub(crate) fn done_from<R: Runtime>(app: &AppHandle<R>, label: &str) {
    let state = app.state::<SplashState>();
    if state.target() == label {
        handoff(app);
    }
}

/// Shows the target once the splash has been up `min_duration`, fades the splash out and closes it (once)
fn handoff<R: Runtime>(app: &AppHandle<R>) {
    let state = app.state::<SplashState>();
    let (target, wait) = {
        let mut guard = state.inner.lock().unwrap();
        let Some(inner) = guard.as_mut() else { return };
        if inner.done {
            return;
        }
        inner.done = true;
        let left = inner.shown_at.map(|t| inner.splash.min_duration.max(inner.splash.duration).saturating_sub(t.elapsed())).unwrap_or_default();
        (inner.splash.handoff_to.clone(), left)
    };
    // The app's window takes the splash's surface color: one that hasn't painted yet (WebKit) shows that, not white
    let surface = state.inner.lock().unwrap().as_ref().and_then(|inner| surface_color(app, inner));
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(wait);
        if let Some(win) = app.get_webview_window(&target) {
            if let Some(color) = surface {
                let _ = win.set_background_color(Some(color));
            }
            let _ = win.show();
            let _ = win.set_focus();
        }
        if let Some(splash) = app.get_webview_window(SPLASH_LABEL) {
            let _ = splash.eval("window.m3splash&&window.m3splash.exit()");
            std::thread::sleep(Duration::from_millis(230));
            let _ = splash.destroy();
        }
        *app.state::<SplashState>().inner.lock().unwrap() = None;
    });
}

/// Updates the bar (and the status line, if given) of the running splash
pub(crate) fn update<R: Runtime>(app: &AppHandle<R>, progress: Option<Option<f64>>, status: Option<String>) {
    let state = app.state::<SplashState>();
    let mut guard = state.inner.lock().unwrap();
    let Some(inner) = guard.as_mut() else { return };
    if let Some(p) = progress {
        inner.splash.progress = p.filter(|v| v.is_finite()).map(|v| v.clamp(0.0, 1.0));
    }
    if let Some(s) = &status {
        inner.splash.status = s.chars().take(200).collect();
    }
    if inner.page_ready {
        if let Some(w) = app.get_webview_window(SPLASH_LABEL) {
            let _ = w.eval(update_script(progress.map(|_| inner.splash.progress), status.as_ref().map(|_| inner.splash.status.as_str())));
        }
    }
}

fn update_script(progress: Option<Option<f64>>, status: Option<&str>) -> String {
    let mut parts = Vec::new();
    if let Some(p) = progress {
        parts.push(format!("\"progress\":{}", p.map(|v| v.to_string()).unwrap_or_else(|| "null".into())));
    }
    if let Some(s) = status {
        parts.push(format!("\"status\":{}", serde_json::to_string(s).unwrap_or_else(|_| "\"\"".into())));
    }
    format!("window.m3splash&&window.m3splash.set({{{}}})", parts.join(","))
}

fn set_script(progress: Option<f64>, status: Option<&str>) -> String {
    update_script(Some(progress), status)
}

/// Keeps the page's colors for the next launch's splash (`useTauriWindow` sends them when the theme changes)
pub(crate) fn remember<R: Runtime>(app: &AppHandle<R>, scheme: &str, colors: HashMap<String, String>) {
    if scheme != "light" && scheme != "dark" {
        return;
    }
    let Ok(dir) = app.path().app_data_dir() else { return };
    let file = dir.join(COLORS_FILE);
    let mut all: HashMap<String, HashMap<String, String>> =
        std::fs::read_to_string(&file).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    let clean: HashMap<String, String> = colors.into_iter().filter(|(k, v)| KEYS.contains(&k.as_str()) && safe_color(v)).collect();
    if all.get(scheme) == Some(&clean) {
        return;
    }
    all.insert(scheme.into(), clean);
    let _ = std::fs::create_dir_all(&dir);
    let _ = std::fs::write(&file, serde_json::to_string(&all).unwrap_or_default());
}

fn remembered<R: Runtime>(app: &AppHandle<R>, scheme: &str) -> HashMap<String, String> {
    app.path()
        .app_data_dir()
        .ok()
        .and_then(|d| std::fs::read_to_string(d.join(COLORS_FILE)).ok())
        .and_then(|s| serde_json::from_str::<HashMap<String, HashMap<String, String>>>(&s).ok())
        .and_then(|mut all| all.remove(scheme))
        .unwrap_or_default()
}

/// The page, for the protocol: the template with the running splash's slots
/// A color: the one remembered from the app, else the one given, else the baseline
fn pick<'a>(saved: &'a HashMap<String, String>, given: &'a HashMap<String, String>, key: &str, fallback: &'a str) -> &'a str {
    saved.get(key).filter(|v| safe_color(v)).or_else(|| given.get(key).filter(|v| safe_color(v))).map(String::as_str).unwrap_or(fallback)
}

/// The surface the splash is painted with, as a window color (a `#rrggbb` one; else none)
fn surface_color<R: Runtime>(app: &AppHandle<R>, inner: &Inner) -> Option<tauri::window::Color> {
    let s = &inner.splash;
    let (scheme, base, given) = if inner.dark { ("dark", DARK, &s.dark) } else { ("light", LIGHT, &s.light) };
    let saved = if s.remember { remembered(app, scheme) } else { HashMap::new() };
    hex_color(pick(&saved, given, "surface", base[0]))
}

fn hex_color(c: &str) -> Option<tauri::window::Color> {
    let h = c.trim().strip_prefix('#')?;
    if h.len() != 6 {
        return None;
    }
    let byte = |i: usize| u8::from_str_radix(&h[i..i + 2], 16).ok();
    Some(tauri::window::Color(byte(0)?, byte(2)?, byte(4)?, 255))
}

pub(crate) fn page<R: Runtime>(app: &AppHandle<R>) -> Vec<u8> {
    let state = app.state::<SplashState>();
    let guard = state.inner.lock().unwrap();
    let Some(inner) = guard.as_ref() else { return Vec::new() };
    let s = &inner.splash;
    let dark = inner.dark;
    let scheme = if dark { "dark" } else { "light" };
    let base = if dark { DARK } else { LIGHT };
    let given = if dark { &s.dark } else { &s.light };
    let saved = if s.remember { remembered(app, scheme) } else { HashMap::new() };
    let vars = KEYS
        .iter()
        .zip(base)
        .map(|(k, fallback)| format!("--{k}:{}", pick(&saved, given, k, fallback)))
        .collect::<Vec<_>>()
        .join(";");
    let title = s.title.clone().unwrap_or_default();
    let value = s.progress.map(|v| v.clamp(0.0, 1.0));
    let initial = esc(&title.trim().chars().next().map(|c| c.to_uppercase().collect::<String>()).unwrap_or_default());
    let logo_size = s.logo_size.unwrap_or_else(|| s.preset.logo_size());
    let logo = match &s.logo {
        Some(url) => format!("<img class=\"logo\" src=\"{}\" alt=\"\" width=\"{logo_size}\" height=\"{logo_size}\">", esc(url)),
        None => format!("<div class=\"logo initial\" aria-hidden=\"true\">{initial}</div>"),
    };
    let slots: HashMap<&str, String> = HashMap::from([
        ("vars", vars),
        ("logoSize", logo_size.to_string()),
        ("title", esc(&title)),
        ("background", if s.rounded { "transparent".into() } else { "var(--bg)".into() }),
        ("font", s.font_family.chars().filter(|c| !"<>{};".contains(*c)).collect()),
        ("radius", if s.rounded { "28px".into() } else { "0".into() }),
        ("ariaNow", value.map(|v| format!(" aria-valuenow=\"{}\"", (v * 100.0).round())).unwrap_or_default()),
        ("logo", logo),
        ("mode", match value {
            None => "indet".into(),
            Some(v) if v >= 1.0 => "det full".into(),
            Some(_) => "det".into(),
        }),
        ("preset", s.preset.name().into()),
        ("indicator", if s.indicator == SplashIndicator::Linear { "linear".into() } else { "wavy".into() }),
        ("fill", s.duration.as_millis().to_string()),
        ("v", format!("{}", ((value.unwrap_or(0.0) * 1000.0).round() / 10.0))),
        ("zero", if value == Some(0.0) { " zero".into() } else { String::new() }),
        ("status", esc(&s.status)),
        ("footer", if s.footer.is_empty() { String::new() } else { format!("<p class=\"footer\">{}</p>", esc(&s.footer)) }),
    ]);
    fill(TEMPLATE, &slots).into_bytes()
}

/// Replaces each `{{name}}` with its slot (unknown names become empty), as `splashHtml()` does
fn fill(template: &str, slots: &HashMap<&str, String>) -> String {
    let mut out = String::with_capacity(template.len() + 1024);
    let mut rest = template;
    while let Some(start) = rest.find("{{") {
        let after = &rest[start + 2..];
        let name_len = after.find(|c: char| !(c.is_ascii_alphanumeric() || c == '_')).unwrap_or(after.len());
        if name_len > 0 && after[name_len..].starts_with("}}") {
            out.push_str(&rest[..start]);
            out.push_str(slots.get(&after[..name_len]).map(String::as_str).unwrap_or(""));
            rest = &after[name_len + 2..];
        } else {
            out.push_str(&rest[..start + 1]);
            rest = &rest[start + 1..];
        }
    }
    out.push_str(rest);
    out
}

fn esc(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            '&' | '<' | '>' | '"' | '\'' => format!("&#{};", c as u32),
            _ => c.to_string(),
        })
        .collect()
}

/// Only what a CSS color can contain: a color goes into a style rule
fn safe_color(c: &str) -> bool {
    let lower = c.to_ascii_lowercase();
    !c.is_empty()
        && c.len() <= 80
        && c.chars().all(|ch| ch.is_ascii_alphanumeric() || " #_(),.%/+-".contains(ch))
        && !lower.contains("url")
        && !lower.contains("expression")
}

fn base64(bytes: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

/// What `useTauriWindow().splashProgress()` sends: `hasProgress` tells "set the bar to indeterminate" from "leave it"
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Update {
    pub has_progress: bool,
    pub progress: Option<f64>,
    pub status: Option<String>,
}

/// The slots `page()` fills: every `{{name}}` in the template must be one (a test checks it)
#[cfg(test)]
const SLOTS: [&str; 16] = ["fill", "vars", "logoSize", "title", "background", "font", "radius", "ariaNow", "logo", "mode", "v", "zero", "status", "footer", "preset", "indicator"];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_window_colors() {
        assert_eq!(hex_color("#1d1b20"), Some(tauri::window::Color(0x1d, 0x1b, 0x20, 255)));
        assert_eq!(hex_color("rgb(1 2 3)"), None);
        assert_eq!(hex_color("#abc"), None);
    }

    #[test]
    fn fills_every_slot_of_the_template() {
        let mut names = HashSet::new();
        let mut rest = TEMPLATE;
        while let Some(i) = rest.find("{{") {
            let after = &rest[i + 2..];
            let n = after.find(|c: char| !(c.is_ascii_alphanumeric() || c == '_')).unwrap_or(0);
            if n > 0 && after[n..].starts_with("}}") {
                names.insert(&after[..n]);
            }
            rest = &rest[i + 1..];
        }
        let mut expected: Vec<_> = SLOTS.to_vec();
        let mut found: Vec<_> = names.into_iter().collect();
        expected.sort();
        found.sort();
        assert_eq!(found, expected);
    }

    #[test]
    fn fills_slots_like_the_ts_side() {
        let slots = HashMap::from([("a", "1".to_string())]);
        assert_eq!(fill(":root{{{a}};x{{b}}y{z}", &slots), ":root{1;xy{z}");
    }

    #[test]
    fn escapes_and_filters() {
        assert_eq!(esc("<b>\"x\"&'"), "&#60;b&#62;&#34;x&#34;&#38;&#39;");
        assert!(safe_color("rgb(1, 2, 3)"));
        assert!(safe_color("#6750a4"));
        assert!(!safe_color("red;}</style>"));
        assert!(!safe_color("url(x)"));
        assert_eq!(base64(b"Man"), "TWFu");
        assert_eq!(base64(b"Ma"), "TWE=");
        assert_eq!(base64(b"M"), "TQ==");
    }

    #[test]
    fn update_script_sends_only_what_changed() {
        assert_eq!(update_script(Some(None), None), "window.m3splash&&window.m3splash.set({\"progress\":null})");
        assert_eq!(update_script(Some(Some(0.5)), Some("a\"b")), "window.m3splash&&window.m3splash.set({\"progress\":0.5,\"status\":\"a\\\"b\"})");
        assert_eq!(update_script(None, Some("x")), "window.m3splash&&window.m3splash.set({\"status\":\"x\"})");
    }
}
