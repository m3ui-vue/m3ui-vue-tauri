import { computed, onScopeDispose, readonly, ref, getCurrentScope, type ComputedRef, type Ref } from 'vue'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { SPLASH_TOKENS } from './splashHtml'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow, ProgressBarStatus, UserAttentionType, type Window } from '@tauri-apps/api/window'

/**
 * Who draws the window buttons.
 * - `native`: the system does. On macOS the traffic lights stay over the bar (`titleBarStyle: 'overlay'`); on
 *   Windows and Linux the system title bar stays above the app and MTitleBar is an app bar under it.
 * - `custom`: a window without decorations (`decorations: false`) and MTitleBar draws M3 buttons (or traffic lights).
 */
export type TauriControls = 'native' | 'custom'

/** The OS the app runs on, from the webview's user agent (`''` outside Tauri) */
export type TauriPlatform = 'macos' | 'windows' | 'linux' | ''

export type TauriNativeTheme = 'light' | 'dark' | 'system'

export type TauriWindowButton = 'minimize' | 'maximize' | 'close'

/** The desktop's window buttons, in order, on each side of the title bar (GNOME's default: only `close`, at the end) */
export interface TauriButtonLayout {
  start: TauriWindowButton[]
  end: TauriWindowButton[]
}

/**
 * The window the page is in: its state (reactive) and its buttons. Outside Tauri (the same app in a browser)
 * `isTauri` is false, nothing is ever `ready` and the actions do nothing.
 *
 * Each action needs its permission in the app's capabilities (`src-tauri/capabilities/*.json`), see the docs.
 */
export interface TauriWindow {
  isTauri: boolean
  /** The window's state has been read (from here on `maximized`, `fullscreen` and `focused` are real) */
  ready: Readonly<Ref<boolean>>
  /** The controls mode MTitleBar applied (`native` until one does) */
  controls: Readonly<Ref<TauriControls>>
  platform: Readonly<Ref<TauriPlatform>>
  isMac: ComputedRef<boolean>
  maximized: Readonly<Ref<boolean>>
  fullscreen: Readonly<Ref<boolean>>
  focused: Readonly<Ref<boolean>>
  /**
   * The system's window buttons and their side, live (Linux, with the `tauri-plugin-m3ui` plugin); `null` without
   * the plugin or on Windows and macOS. MTitleBar's custom buttons follow it unless `buttons` or `side` are set
   */
  buttonLayout: Readonly<Ref<TauriButtonLayout | null>>
  minimize(): void
  toggleMaximize(): void
  close(): void
  /** Moves the window with the pointer that is down (call it from a `mousedown`) */
  startDragging(): void
  /**
   * Applies a controls mode to the window: `custom` removes the decorations, `native` puts them back (and on macOS
   * extends the page under the title bar, keeping the traffic lights). MTitleBar does it from its `controls` prop
   */
  setControls(mode: TauriControls): void
  /** Native UI theme (the frame, dialogs, menus); MTitleBar keeps it in step with `useTheme()` */
  setTheme(theme: TauriNativeTheme): void
  /** Taskbar / dock progress, 0–1; `null` removes it, `'indeterminate'` for an unknown amount (Windows) */
  setProgress(value: number | 'indeterminate' | null): void
  /** Badge count on the dock / launcher icon (macOS, some Linux launchers); 0 removes it */
  setBadge(count: number): void
  /** Flashes the taskbar button / bounces the dock icon until the window gets focus */
  requestAttention(): void
  /**
   * Updates the bootsplash (`tauri_plugin_m3ui::Splash` in Rust) while the app loads: its bar (0–1, null for
   * indeterminate) and status line
   */
  splashProgress(value: number | null, status?: string): void
  /** Tells the bootsplash this window is ready to show (with `.wait_for_renderer(true)`) */
  splashDone(): void
  /**
   * Keeps the page's theme colors for the next launch's bootsplash. Done on its own whenever the theme or the palette
   * changes; call it after changing the tokens some other way
   */
  rememberSplashColors(): void
}

function detectPlatform(): TauriPlatform {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent
  if (/Mac OS X|Macintosh/.test(ua)) return 'macos'
  if (/Windows/.test(ua)) return 'windows'
  return 'linux'
}

// A rejected call (a permission missing from the capabilities, an API the platform lacks) must not break the page;
// it's logged, since a missing permission is the usual cause
function quiet(p: Promise<unknown> | undefined) {
  p?.catch((e) => console.warn('[@m3ui-vue/tauri]', e))
}

const BUTTONS: TauriWindowButton[] = ['minimize', 'maximize', 'close']

/** GTK's `gtk-decoration-layout` (`"appmenu:close"`, `"close,minimize,maximize:"`): the buttons we draw, per side */
export function parseButtonLayout(layout: string | null | undefined): TauriButtonLayout | null {
  if (layout == null) return null
  const [start = '', end = ''] = layout.split(':')
  const side = (s: string) => s.split(',').map((b) => b.trim()).filter((b): b is TauriWindowButton => BUTTONS.includes(b as TauriWindowButton))
  return { start: side(start), end: side(end) }
}

// One window per page: the state is shared by every caller, read once, and followed while anyone uses it
const ready = ref(false)
const controls = ref<TauriControls>('native')
const platform = ref<TauriPlatform>('')
const maximized = ref(false)
const fullscreen = ref(false)
const focused = ref(true)
const buttonLayout = ref<TauriButtonLayout | null>(null)
let users = 0
let unlisten: (() => void)[] = []
let started = false
let current: Window | null = null
let stopColors: (() => void) | null = null

function sendSplashColors() {
  if (typeof document === 'undefined') return
  const cs = getComputedStyle(document.documentElement)
  const colors: Record<string, string> = {}
  for (const [key, token] of Object.entries(SPLASH_TOKENS)) {
    const v = cs.getPropertyValue(token).trim()
    if (v) colors[key] = v
  }
  if (!Object.keys(colors).length) return
  const scheme = document.documentElement.classList.contains('dark') ? 'dark' : 'light'
  // Without the plugin (or an older one) the invoke fails: nothing to remember then
  invoke('plugin:m3ui|splash_colors', { scheme, colors }).catch(() => {})
}

// Follows theme and palette changes (the class and data-palette on <html>, the system scheme), once they've settled:
// the tokens animate for a moment when they change
function watchColors() {
  if (stopColors || typeof MutationObserver === 'undefined') return
  let timer: ReturnType<typeof setTimeout> | undefined
  const later = () => { clearTimeout(timer); timer = setTimeout(() => { timer = undefined; sendSplashColors() }, 800) }
  // Closing the window right after a change (pick a palette, quit) would drop it: send what's pending as the page goes
  const flush = () => { if (timer) { clearTimeout(timer); timer = undefined; sendSplashColors() } }
  const observer = new MutationObserver(later)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-palette', 'data-theme', 'data-contrast'] })
  const media = window.matchMedia?.('(prefers-color-scheme: dark)')
  media?.addEventListener?.('change', later)
  window.addEventListener('pagehide', flush)
  later()
  stopColors = () => {
    clearTimeout(timer)
    observer.disconnect()
    media?.removeEventListener?.('change', later)
    window.removeEventListener('pagehide', flush)
  }
}

function win(): Window | null {
  if (current) return current
  if (typeof window === 'undefined' || !isTauri()) return null
  current = getCurrentWindow()
  return current
}

async function refresh(w: Window) {
  const [max, full] = await Promise.all([w.isMaximized(), w.isFullscreen()])
  maximized.value = max
  fullscreen.value = full
}

function start(w: Window) {
  if (started) return
  started = true
  platform.value = detectPlatform()
  const keep = (p: Promise<() => void>) => p.then((off) => (started ? unlisten.push(off) : off())).catch(() => {})
  keep(w.onResized(() => void refresh(w).catch(() => {})))
  keep(w.onFocusChanged(({ payload }) => { focused.value = payload }))
  // The plugin's part: without it the invoke fails and the bar keeps its own layout
  invoke<string | null>('plugin:m3ui|button_layout')
    .then((layout) => {
      buttonLayout.value = parseButtonLayout(layout)
      return keep(listen<string | null>('m3ui://button-layout', ({ payload }) => { buttonLayout.value = parseButtonLayout(payload) }))
    })
    .catch(() => {})
  watchColors()
  Promise.all([refresh(w), w.isFocused().then((f) => { focused.value = f })])
    .then(() => { ready.value = true })
    .catch(() => { ready.value = true })
}

function stop() {
  started = false
  unlisten.forEach((off) => off())
  unlisten = []
  stopColors?.()
  stopColors = null
}

export function useTauriWindow(): TauriWindow {
  const w = win()
  if (w) {
    users++
    start(w)
    if (getCurrentScope()) onScopeDispose(() => { if (--users === 0) stop() })
  }
  return {
    isTauri: !!w,
    ready: readonly(ready),
    controls: readonly(controls),
    platform: readonly(platform),
    isMac: computed(() => platform.value === 'macos'),
    maximized: readonly(maximized),
    fullscreen: readonly(fullscreen),
    focused: readonly(focused),
    buttonLayout: readonly(buttonLayout) as Readonly<Ref<TauriButtonLayout | null>>,
    minimize: () => quiet(w?.minimize()),
    toggleMaximize: () => quiet(w?.toggleMaximize()),
    close: () => quiet(w?.close()),
    startDragging: () => quiet(w?.startDragging()),
    setControls(mode) {
      if (!w) return
      controls.value = mode
      // Through the plugin when the app has it: on Linux under Wayland Tauri can't turn decorations back on by itself
      const on = mode === 'native'
      quiet(invoke('plugin:m3ui|set_decorations', { decorations: on }).catch(() => w.setDecorations(on)))
      if (platform.value === 'macos' && mode === 'native') quiet(w.setTitleBarStyle('overlay'))
    },
    setTheme: (theme) => quiet(w?.setTheme(theme === 'system' ? null : theme)),
    setProgress(value) {
      if (!w) return
      if (value === null) quiet(w.setProgressBar({ status: ProgressBarStatus.None }))
      else if (value === 'indeterminate') quiet(w.setProgressBar({ status: ProgressBarStatus.Indeterminate }))
      else quiet(w.setProgressBar({ status: ProgressBarStatus.Normal, progress: Math.round(Math.min(1, Math.max(0, value)) * 100) }))
    },
    setBadge: (count) => quiet(w?.setBadgeCount(count > 0 ? count : undefined)),
    requestAttention: () => quiet(w?.requestUserAttention(UserAttentionType.Critical)),
    splashProgress(value, status) {
      if (!w) return
      quiet(invoke('plugin:m3ui|splash_progress', { update: { hasProgress: true, progress: value, status: status ?? null } }))
    },
    splashDone: () => { if (w) quiet(invoke('plugin:m3ui|splash_done')) },
    rememberSplashColors: () => { if (w) sendSplashColors() },
  }
}

/** For tests: forget the window and its state */
export function _resetTauriWindow() {
  stop()
  users = 0
  current = null
  ready.value = false
  controls.value = 'native'
  platform.value = ''
  maximized.value = false
  fullscreen.value = false
  focused.value = true
  buttonLayout.value = null
}
