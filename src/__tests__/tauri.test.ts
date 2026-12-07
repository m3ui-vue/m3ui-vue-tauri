import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'

// A fake current window, standing in for @tauri-apps/api: every method resolves, events are captured
const handlers: Record<string, (e: { payload: unknown }) => void> = {}
const fake = {
  isMaximized: vi.fn(async () => false),
  isFullscreen: vi.fn(async () => false),
  isFocused: vi.fn(async () => true),
  onResized: vi.fn(async (h: (e: { payload: unknown }) => void) => { handlers.resized = h; return () => delete handlers.resized }),
  onFocusChanged: vi.fn(async (h: (e: { payload: unknown }) => void) => { handlers.focus = h; return () => delete handlers.focus }),
  minimize: vi.fn(async () => {}),
  toggleMaximize: vi.fn(async () => {}),
  close: vi.fn(async () => {}),
  startDragging: vi.fn(async () => {}),
  setDecorations: vi.fn(async () => {}),
  setTitleBarStyle: vi.fn(async () => {}),
  setTheme: vi.fn(async () => {}),
  setProgressBar: vi.fn(async () => {}),
  setBadgeCount: vi.fn(async () => {}),
  requestUserAttention: vi.fn(async () => {}),
}
let inTauri = true
// The plugin's answer: a layout string, or a rejection when the app didn't register it
let layout: string | null | Error = new Error('plugin m3ui not found')
const invoke = vi.fn(async (_cmd: string, _args?: unknown) => { if (layout instanceof Error) throw layout; return layout })
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => inTauri, invoke }))
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async (_name: string, h: (e: { payload: unknown }) => void) => { handlers.layout = h; return () => delete handlers.layout }),
}))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => fake,
  ProgressBarStatus: { None: 'none', Normal: 'normal', Indeterminate: 'indeterminate' },
  UserAttentionType: { Critical: 1, Informational: 2 },
}))

// Native menus: what was built and where it was set
const menuCalls: { kind: string; opts?: { items?: unknown[] } }[] = []
vi.mock('@tauri-apps/api/menu', () => {
  const make = (opts?: { items?: unknown[] }) => ({
    setAsWindowMenu: vi.fn(async () => { menuCalls.push({ kind: 'window', opts }) }),
    setAsAppMenu: vi.fn(async () => { menuCalls.push({ kind: 'app', opts }) }),
  })
  return { Menu: { new: vi.fn(async (opts?: { items?: unknown[] }) => make(opts)), default: vi.fn(async () => make({ items: ['default'] })) } }
})

const { useTauriWindow, _resetTauriWindow, parseButtonLayout } = await import('../useTauriWindow')
const { acceleratorOf, nativeMenuOptions, _nativeMenuIdle } = await import('../_nativeMenu')
const { default: MTitleBar } = await import('../MTitleBar.vue')

const UA = navigator.userAgent
function setUA(ua: string) { Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true }) }

beforeEach(() => { inTauri = true; layout = new Error('plugin m3ui not found'); setUA('Mozilla/5.0 (X11; Linux x86_64)') })
afterEach(async () => {
  await flushPromises()
  await _nativeMenuIdle()
  _resetTauriWindow()
  Object.values(fake).forEach((f) => f.mockClear())
  invoke.mockClear()
  menuCalls.length = 0
  setUA(UA)
})
// Registered after the cleanup above, so it runs before it (hooks run in reverse): unmounting queues menu changes
enableAutoUnmount(afterEach)

describe('useTauriWindow', () => {
  it('outside Tauri: not ready, actions do nothing', () => {
    inTauri = false
    const w = useTauriWindow()
    expect(w.isTauri).toBe(false)
    expect(() => { w.close(); w.setProgress(0.5) }).not.toThrow()
    expect(fake.close).not.toHaveBeenCalled()
  })

  it('reads the state once and follows it while anyone uses it', async () => {
    const Probe = defineComponent({ setup: () => { const w = useTauriWindow(); return () => h('i', `${w.ready.value}|${w.maximized.value}|${w.focused.value}`) } })
    const a = mount(Probe)
    const b = mount(Probe)
    await flushPromises()
    expect(fake.onResized).toHaveBeenCalledTimes(1)
    expect(a.text()).toBe('true|false|true')
    fake.isMaximized.mockResolvedValueOnce(true)
    handlers.resized!({ payload: {} })
    handlers.focus!({ payload: false })
    await flushPromises()
    expect(b.text()).toBe('true|true|false')
    a.unmount()
    expect(handlers.resized).toBeDefined()
    b.unmount()
    expect(handlers.resized).toBeUndefined()
  })

  it('maps progress, badge and attention to the Tauri calls', () => {
    const w = useTauriWindow()
    w.setProgress(0.42)
    w.setProgress('indeterminate')
    w.setProgress(null)
    expect(fake.setProgressBar.mock.calls.map((c) => c[0])).toEqual([{ status: 'normal', progress: 42 }, { status: 'indeterminate' }, { status: 'none' }])
    w.setBadge(3)
    w.setBadge(0)
    expect(fake.setBadgeCount.mock.calls.map((c) => c[0])).toEqual([3, undefined])
    w.requestAttention()
    expect(fake.requestUserAttention).toHaveBeenCalledWith(1)
  })

  it('a rejected call (a missing permission) is logged, not thrown', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    fake.minimize.mockRejectedValueOnce('window.minimize not allowed')
    useTauriWindow().minimize()
    await flushPromises()
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('button layout', () => {
  it('parses GTK\'s decoration layout, keeping the buttons we draw', () => {
    expect(parseButtonLayout('appmenu:close')).toEqual({ start: [], end: ['close'] })
    expect(parseButtonLayout('close,minimize,maximize:')).toEqual({ start: ['close', 'minimize', 'maximize'], end: [] })
    expect(parseButtonLayout('icon:minimize,spacer,maximize,close')).toEqual({ start: [], end: ['minimize', 'maximize', 'close'] })
    expect(parseButtonLayout(null)).toBeNull()
  })

  it('custom buttons follow the system\'s, live, unless the props pick them', async () => {
    layout = 'appmenu:close'
    const w = mount(MTitleBar)
    await flushPromises()
    const labels = () => w.findAll('.m3-title-bar-btn').map((b) => b.attributes('aria-label'))
    expect(labels()).toEqual(['Close'])
    expect(w.find('.m3-title-bar-controls-start').exists()).toBe(false)
    handlers.layout!({ payload: 'close,minimize,maximize:' })
    await flushPromises()
    expect(labels()).toEqual(['Close', 'Minimize', 'Maximize'])
    expect(w.find('.m3-title-bar-controls-start').exists()).toBe(true)
    await w.setProps({ buttons: ['minimize', 'close'] })
    expect(labels()).toEqual(['Close', 'Minimize'])
  })

  it('with the plugin, decorations are switched through it (Wayland); without it, through Tauri', async () => {
    layout = 'appmenu:close'
    useTauriWindow().setControls('native')
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('plugin:m3ui|set_decorations', { decorations: true })
    expect(fake.setDecorations).not.toHaveBeenCalled()
    layout = new Error('plugin m3ui not found')
    useTauriWindow().setControls('custom')
    await flushPromises()
    expect(fake.setDecorations).toHaveBeenCalledWith(false)
  })

  it('without the plugin: all three at the end', async () => {
    const w = mount(MTitleBar)
    await flushPromises()
    expect(w.findAll('.m3-title-bar-btn').map((b) => b.attributes('aria-label'))).toEqual(['Minimize', 'Maximize', 'Close'])
  })
})

describe('native menus', () => {
  const menus = [
    { label: 'File', items: [{ label: 'New', shortcut: 'Ctrl+N', onSelect: vi.fn() }, { divider: true }, { label: 'Recent', children: [{ label: 'a.md' }] }] },
    { label: 'View', items: [{ label: 'Wrap', checked: true }, { label: 'Dark', selected: false, disabled: true }] },
  ]

  it('turns shortcut hints into accelerators', () => {
    expect(acceleratorOf('Ctrl+Shift+Z')).toBe('CmdOrCtrl+Shift+Z')
    expect(acceleratorOf('⌘S')).toBe('CmdOrCtrl+S')
    expect(acceleratorOf('F11')).toBe('F11')
    expect(acceleratorOf(undefined)).toBeUndefined()
  })

  it('maps MMenuBar menus to Tauri menu options; macOS gets its app and Edit menus first', () => {
    const pick = vi.fn()
    const [file, view] = nativeMenuOptions(menus, false, pick) as any[]
    expect(file.text).toBe('File')
    expect(file.items[0]).toMatchObject({ text: 'New', accelerator: 'CmdOrCtrl+N', enabled: true })
    expect(file.items[1]).toEqual({ item: 'Separator' })
    expect(file.items[2].items[0].text).toBe('a.md')
    expect(view.items[0]).toMatchObject({ text: 'Wrap', checked: true })
    expect(view.items[1]).toMatchObject({ checked: false, enabled: false })
    file.items[0].action()
    expect(pick).toHaveBeenCalledWith(menus[0]!.items[0], 0)
    const mac = nativeMenuOptions(menus, true, pick) as any[]
    expect(mac.map((m) => m.text)).toEqual(['App', 'Edit', 'File', 'View'])
    expect(nativeMenuOptions([{ label: 'Editar', items: [] }], true, pick).map((m) => m.text)).toEqual(['App', 'Editar'])
  })

  it('native mode on Linux: no bar, the menus become the window menu and run their items; custom takes it away', async () => {
    const w = mount(MTitleBar, { props: { controls: 'native', menus } })
    await flushPromises()
    expect(w.find('header').exists()).toBe(false)
    expect(menuCalls.map((c) => c.kind)).toEqual(['window'])
    const file = (menuCalls[0]!.opts!.items as any[])[0]
    file.items[0].action()
    expect(menus[0]!.items[0]!.onSelect).toHaveBeenCalled()
    expect(w.emitted('menu-select')![0]).toEqual([menus[0]!.items[0], 0])
    await w.setProps({ controls: 'custom' })
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('plugin:m3ui|remove_menu')
    expect(w.find('.m3-menu-bar').exists()).toBe(true)
  })

  it('native on macOS: the bar stays (traffic lights) without its MMenuBar, menus in the app menu', async () => {
    setUA('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')
    const w = mount(MTitleBar, { props: { menus } })
    await flushPromises()
    expect(w.find('header').exists()).toBe(true)
    expect(w.find('.m3-menu-bar').exists()).toBe(false)
    expect(menuCalls.map((c) => c.kind)).toEqual(['app'])
  })
})

describe('MTitleBar', () => {
  it('auto controls: custom off macOS, with M3 buttons that act on the window', async () => {
    const w = mount(MTitleBar, { props: { title: 'App' } })
    await flushPromises()
    expect(fake.setDecorations).toHaveBeenCalledWith(false)
    expect(w.attributes('data-controls')).toBe('custom')
    const buttons = w.findAll('.m3-title-bar-btn')
    expect(buttons.map((b) => b.attributes('aria-label'))).toEqual(['Minimize', 'Maximize', 'Close'])
    await buttons[2]!.trigger('click')
    expect(fake.close).toHaveBeenCalled()
  })

  it('auto controls on macOS: native, traffic lights over the bar, page under the title bar', async () => {
    setUA('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')
    const w = mount(MTitleBar)
    await flushPromises()
    expect(fake.setDecorations).toHaveBeenCalledWith(true)
    expect(fake.setTitleBarStyle).toHaveBeenCalledWith('overlay')
    expect(w.classes()).toContain('m3-title-bar-lights-over')
    expect(w.find('.m3-title-bar-btn').exists()).toBe(false)
  })

  it('pressing the bar drags the window, a double press maximizes, content is left alone', async () => {
    const w = mount(MTitleBar, { props: { title: 'App' }, slots: { end: '<button class="mine">x</button>' } })
    await flushPromises()
    await w.find('.m3-title-bar-title').trigger('mousedown', { button: 0, detail: 1 })
    expect(fake.startDragging).toHaveBeenCalledTimes(1)
    await w.find('.m3-title-bar-title').trigger('mousedown', { button: 0, detail: 2 })
    expect(fake.toggleMaximize).toHaveBeenCalledTimes(1)
    await w.find('.mine').trigger('mousedown', { button: 0, detail: 1 })
    expect(fake.startDragging).toHaveBeenCalledTimes(1)
  })

  it('native on Linux: the system title bar stays and this one isn\'t shown (it would repeat it)', async () => {
    const w = mount(MTitleBar, { props: { controls: 'native', title: 'App' } })
    await flushPromises()
    expect(fake.setDecorations).toHaveBeenCalledWith(true)
    expect(fake.setTitleBarStyle).not.toHaveBeenCalled()
    expect(w.find('header').exists()).toBe(false)
  })

  it('outside Tauri: a plain bar', () => {
    inTauri = false
    const w = mount(MTitleBar, { props: { title: 'App' } })
    expect(w.find('.m3-title-bar-btn').exists()).toBe(false)
    expect(w.attributes('data-controls')).toBeUndefined()
    expect(fake.setDecorations).not.toHaveBeenCalled()
  })

  it('keeps the native theme on useTheme()', async () => {
    mount(MTitleBar)
    await flushPromises()
    expect(fake.setTheme).toHaveBeenCalled()
  })
})

describe('bootsplash', () => {
  it('drives the plugin from the page and remembers the theme colors once they settle', async () => {
    vi.useFakeTimers()
    document.documentElement.style.setProperty('--color-primary', '#123456')
    const Comp = defineComponent({ setup() { return { w: useTauriWindow() } }, render: () => h('div') })
    const m = mount(Comp)
    m.vm.w.splashProgress(0.5, 'Loading')
    m.vm.w.splashProgress(null)
    m.vm.w.splashDone()
    expect(invoke).toHaveBeenCalledWith('plugin:m3ui|splash_progress', { update: { hasProgress: true, progress: 0.5, status: 'Loading' } })
    expect(invoke).toHaveBeenCalledWith('plugin:m3ui|splash_progress', { update: { hasProgress: true, progress: null, status: null } })
    expect(invoke).toHaveBeenCalledWith('plugin:m3ui|splash_done')
    await vi.advanceTimersByTimeAsync(900)
    expect(invoke).toHaveBeenCalledWith('plugin:m3ui|splash_colors', { scheme: 'light', colors: expect.objectContaining({ primary: '#123456' }) })
    // A change right before the window closes: sent as the page goes, not lost with the timer
    document.documentElement.style.setProperty('--color-primary', '#abcdef')
    await vi.advanceTimersByTimeAsync(100)
    window.dispatchEvent(new Event('pagehide'))
    expect(invoke).toHaveBeenLastCalledWith('plugin:m3ui|splash_colors', { scheme: 'light', colors: expect.objectContaining({ primary: '#abcdef' }) })
    document.documentElement.removeAttribute('style')
    vi.useRealTimers()
  })

  it("the Rust plugin's page template is the one splashHtml fills (pnpm gen:splash)", async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const { SPLASH_TEMPLATE } = await import('../splashHtml')
    // happy-dom's import.meta.url isn't a file URL: from the package root vitest runs in
    expect(readFileSync(resolve(process.cwd(), 'plugin/src/splash.html'), 'utf8')).toBe(SPLASH_TEMPLATE)
  })
})
