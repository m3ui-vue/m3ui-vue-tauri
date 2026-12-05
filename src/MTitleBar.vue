<script setup lang="ts">
/**
 * MTitleBar — the window's title bar for a Tauri app, in M3: drags the window, double-click maximizes, and holds the
 * title plus anything you put at its start or end. `controls` picks who draws the window buttons, and the bar applies
 * it to the window (decorations, macOS title bar style); set the same in `tauri.conf.json` so the window opens that way:
 * - `native`: the system's title bar and menus. On macOS the traffic lights stay, over the bar, which leaves their
 *   room free, and `menus` go to the menu bar at the top of the screen; on Windows and Linux the system title bar
 *   stays, `menus` become the window's native menu bar and this bar isn't shown at all (it would repeat the title).
 * - `custom`: a window without decorations; the bar draws M3 buttons (or traffic lights), on the side and with the
 *   buttons you choose, or your own through `#controls`, and the menus are an MMenuBar in it.
 * - `auto` (default): `native` on macOS, `custom` elsewhere.
 * Outside Tauri it renders as a plain bar without buttons, so the same app runs in a browser.
 *
 * @slot default The title (replaces `title`)
 * @slot start Content after the icon and the menus (a back button, a breadcrumb…)
 * @slot end Content before the trailing controls (a search field, account button…)
 * @slot controls Replaces the custom controls (`{ minimize, toggleMaximize, close, maximized, focused }`)
 * @slot icon Replaces the app icon
 * @event menu-select Emitted with the menu item chosen (and its menu's index), as MMenuBar's `select`
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { MIcon, MMenuBar, useLocale, useTheme, type MenuBarItem, type MenuBarMenu } from '@m3ui-vue/m3ui-vue'
import { useTauriWindow, type TauriControls, type TauriWindowButton } from './useTauriWindow'
import { clearNativeMenu, setNativeMenu } from './_nativeMenu'

type Button = TauriWindowButton
const ALL: Button[] = ['minimize', 'maximize', 'close']

const props = withDefaults(
  defineProps<{
    /** The window title */
    title?: string
    /** Who draws the window buttons: `auto` is `native` on macOS and `custom` elsewhere */
    controls?: 'auto' | TauriControls
    /** Height of the bar in px (the menus row below, if any, adds to it) */
    height?: number
    /**
     * The app icon at the start: an image URL (`'/icon.png'`, an import, a data: URL) or a Material Symbol name.
     * Clicking it does nothing (the `#icon` slot takes a button of yours)
     */
    icon?: string
    /** Menus (File, Edit…) after the icon, as an MMenuBar: items with submenus, dividers, checks, shortcut hints */
    menus?: MenuBarMenu[]
    /** `inline`: the menus sit in the title bar, after the icon. `below`: in a row of their own under it (classic) */
    menusPosition?: 'inline' | 'below'
    /**
     * Like VS Code's "menu bar visibility": `visible`; `compact`, one ☰ button in the bar holding every menu;
     * `toggle`, hidden until Alt is pressed (and hidden again after a pick, Esc or a click elsewhere); `hidden`
     */
    menusVisibility?: 'visible' | 'compact' | 'toggle' | 'hidden'
    /** Bar color: an M3 role (`'surface-container'`) or any CSS color */
    color?: string
    /** Where the title sits */
    titleAlign?: 'start' | 'center'
    /**
     * Custom controls only: which buttons, in this order on the end side (mirrored on the start side). By default the
     * system's, in its order (Linux, with the plugin: GNOME shows only close), or all three
     */
    buttons?: Button[]
    /** Custom controls only: the side they sit on; `auto` is the system's (Linux, with the plugin), the start on macOS, the end elsewhere */
    side?: 'auto' | 'start' | 'end'
    /** Custom controls only: M3 icon buttons or macOS-style traffic lights; `auto` picks by platform */
    look?: 'auto' | 'm3' | 'traffic-lights'
    /**
     * Keep the native UI's theme (dialogs, context menus, scrollbars, macOS's frame) on the app's `useTheme()`
     * choice: light, dark or system
     */
    syncNativeTheme?: boolean
  }>(),
  { controls: 'auto', height: 40, color: 'surface', titleAlign: 'start', side: 'auto', look: 'auto', syncNativeTheme: true, menusPosition: 'inline', menusVisibility: 'visible' },
)

const emit = defineEmits<{ 'menu-select': [item: MenuBarItem, menu: number] }>()

const locale = useLocale()
// ── Menus ─────────────────────────────────────────────────────────────────────────────────────────────────────
const revealed = ref(false) // toggle mode: shown by Alt
const shownMenus = computed<MenuBarMenu[]>(() => {
  const menus = props.menus ?? []
  if (native.value) return [] // the system's menu bar has them
  if (!menus.length || props.menusVisibility === 'hidden') return []
  if (props.menusVisibility === 'toggle' && !revealed.value) return []
  if (props.menusVisibility === 'compact') {
    return [{ label: locale.appMenuLabel, icon: 'menu', items: menus.map((m) => ({ label: m.label, disabled: m.disabled, children: m.items })) }]
  }
  return menus
})
// The ☰ button always sits in the bar; a row below for it alone would waste a row
const menusBelow = computed(() => props.menusPosition === 'below' && props.menusVisibility !== 'compact')

const contains = (items: MenuBarItem[], item: MenuBarItem): boolean => items.some((i) => i === item || (!!i.children && contains(i.children, item)))
function onMenuSelect(item: MenuBarItem) {
  // The index in `menus`, also from the compact button (where MMenuBar only sees one menu)
  emit('menu-select', item, Math.max(0, (props.menus ?? []).findIndex((m) => contains(m.items, item))))
  if (props.menusVisibility === 'toggle') revealed.value = false
}

// Alt pressed and released alone shows the menus and focuses the first one, as on Windows and Linux
let altAlone = false
function onKeydown(e: KeyboardEvent) {
  altAlone = e.key === 'Alt' && !e.repeat && !e.ctrlKey && !e.shiftKey && !e.metaKey
}
function onKeyup(e: KeyboardEvent) {
  if (e.key !== 'Alt' || !altAlone || props.menusVisibility !== 'toggle' || !props.menus?.length) return
  altAlone = false
  e.preventDefault()
  revealed.value = !revealed.value
  if (revealed.value) void nextTick(() => bar.value?.querySelector<HTMLElement>('.m3-menu-bar [role="menuitem"]')?.focus())
}
// Hidden again once nothing in it is open or focused (a click elsewhere, Esc on a title, Tab away)
function hideLater() {
  if (!revealed.value) return
  setTimeout(() => {
    const menubar = bar.value?.querySelector('.m3-menu-bar')
    if (!menubar) return
    if (menubar.querySelector('[aria-expanded="true"]') || menubar.contains(document.activeElement)) return
    revealed.value = false
  }, 0)
}
function onBarKeydown(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !revealed.value) return
  const t = e.target as Element
  if (t.closest('.m3-menu-bar') && t.getAttribute('aria-expanded') !== 'true') revealed.value = false
}
watch(() => props.menusVisibility, () => { revealed.value = false })
onMounted(() => {
  window.addEventListener('keydown', onKeydown, true)
  window.addEventListener('keyup', onKeyup, true)
  document.addEventListener('pointerdown', hideLater, true)
  document.addEventListener('focusin', hideLater)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown, true)
  window.removeEventListener('keyup', onKeyup, true)
  document.removeEventListener('pointerdown', hideLater, true)
  document.removeEventListener('focusin', hideLater)
})

// An image when it looks like one (a path, a URL, a file name), a Material Symbol otherwise
const iconIsImage = computed(() => !!props.icon && /[/.:]/.test(props.icon))
const win = useTauriWindow()
const { controls, maximized, focused, fullscreen, isMac } = win
const titleBarHeight = computed(() => props.height)

// The mode asked for, applied to the window; the composable's `controls` follows it
const wanted = computed<TauriControls>(() => (props.controls === 'auto' ? (isMac.value ? 'native' : 'custom') : props.controls))
watch([wanted, () => win.isTauri], () => { if (win.isTauri) win.setControls(wanted.value) }, { immediate: true })

const ROLE = /^[a-z]+(-[a-z]+)*$/
const background = computed(() => (ROLE.test(props.color) ? `var(--color-${props.color})` : props.color))
const custom = computed(() => win.isTauri && controls.value === 'custom')
const native = computed(() => win.isTauri && controls.value === 'native')
// The page is under macOS's title bar: the traffic lights sit over the bar's start (not in full screen, where they hide)
const lightsOver = computed(() => native.value && isMac.value && !fullscreen.value)
// The bar moves the window: always without decorations, and on macOS under the traffic lights
const drags = computed(() => custom.value || (native.value && isMac.value))
// Windows and Linux in native mode: the system title bar is above, this one would only repeat it
const hidden = computed(() => native.value && !isMac.value)

// ── Native menus ──────────────────────────────────────────────────────────────────────────────────────────────
// In native mode the menus are the system's: the window's menu bar (Windows, Linux) or the one at the top of the
// screen (macOS). Rebuilt when `menus` changes (a check flipped, an item disabled…), taken away in custom mode.
const osMenus = computed(() => native.value && !!props.menus?.length)
let menuSet = false
function onNativePick(item: MenuBarItem, menu: number) {
  item.onSelect?.()
  emit('menu-select', item, menu)
}
watch([osMenus, () => props.menus, isMac], () => {
  if (osMenus.value) {
    void setNativeMenu(props.menus!, isMac.value, onNativePick)
    menuSet = true
  } else if (menuSet) {
    void clearNativeMenu(isMac.value)
    menuSet = false
  }
}, { immediate: true })
onBeforeUnmount(() => { if (menuSet) void clearNativeMenu(isMac.value) })
// The desktop's own buttons and side (Linux, with tauri-plugin-m3ui): `side="auto"` takes its side, and no
// `buttons` its buttons in its order
const system = computed(() => (isMac.value ? null : win.buttonLayout.value))
const atStart = computed(() => {
  if (props.side !== 'auto') return props.side === 'start'
  if (system.value) return !system.value.end.length && system.value.start.length > 0
  return isMac.value
})
const lights = computed(() => (props.look === 'auto' ? isMac.value : props.look === 'traffic-lights'))
const order = computed<Button[]>(() => {
  const own = !props.buttons && system.value
  const set = (props.buttons ?? (own ? [...own.start, ...own.end] : ALL)).filter((b, i, a) => a.indexOf(b) === i)
  // Traffic lights always read close, minimize, maximize; M3 buttons put close at the outer edge
  if (lights.value) return (['close', 'minimize', 'maximize'] as Button[]).filter((b) => set.includes(b))
  // The system's order is already the one on screen
  if (own) return set
  return atStart.value ? [...set].reverse() : set
})
const maximizeLabel = computed(() => (maximized.value || fullscreen.value ? locale.windowRestore : locale.windowMaximize))
const labels = computed<Record<Button, string>>(() => ({ minimize: locale.windowMinimize, maximize: maximizeLabel.value, close: locale.close }))
const run = (b: Button) => (b === 'minimize' ? win.minimize() : b === 'maximize' ? win.toggleMaximize() : win.close())

// Pressing the bar itself (not its content) moves the window, and a double-click maximizes, as on every desktop. Done
// from mousedown like Tauri's own drag region: once the system moves the window it gets the button's release, so a
// dblclick event wouldn't come
const NO_DRAG = 'button, a, input, select, textarea, [role="button"], [role="menuitem"], [role="menubar"], [contenteditable], [data-no-drag]'
function onMousedown(e: MouseEvent) {
  if (!drags.value || e.button !== 0) return
  if ((e.target as Element).closest(NO_DRAG)) return
  e.preventDefault()
  if (e.detail === 2) win.toggleMaximize()
  else win.startDragging()
}

const bar = ref<HTMLElement>()

const { theme } = useTheme()
watch([theme, () => props.syncNativeTheme], () => {
  if (props.syncNativeTheme && win.isTauri) win.setTheme(theme.value)
}, { immediate: true })
</script>

<template>
  <header
    v-if="!hidden"
    ref="bar"
    class="m3-title-bar"
    :class="{ 'm3-title-bar-lights-over': lightsOver, 'm3-title-bar-blurred': !focused, 'm3-title-bar-center': titleAlign === 'center' }"
    :style="{ background }"
    :data-controls="win.isTauri ? controls : undefined"
  >
    <div class="m3-title-bar-row" :style="{ height: `${titleBarHeight}px` }" @mousedown="onMousedown">
    <div class="m3-title-bar-area">
      <div v-if="icon || $slots.icon" class="m3-title-bar-icon">
        <slot name="icon">
          <img v-if="iconIsImage" :src="icon" alt="" draggable="false" />
          <MIcon v-else :name="icon!" :size="20" />
        </slot>
      </div>
      <MMenuBar v-if="shownMenus.length && !menusBelow" :menus="shownMenus" :height="Math.min(32, titleBarHeight - 8)" class="m3-title-bar-menus" @select="onMenuSelect" @keydown="onBarKeydown" />
      <div class="m3-title-bar-start"><slot name="start" /></div>
      <div class="m3-title-bar-title"><span class="m3-title-bar-text"><slot>{{ title }}</slot></span></div>
      <div class="m3-title-bar-end"><slot name="end" /></div>

      <!-- One set of controls (yours or ours); on the start side it moves first with `order` -->
      <div v-if="custom" class="m3-title-bar-side" :class="atStart && 'm3-title-bar-controls-start'">
        <slot name="controls" v-bind="{ minimize: win.minimize, toggleMaximize: win.toggleMaximize, close: win.close, maximized, focused }">
          <div class="m3-title-bar-controls" :class="lights && 'm3-title-bar-lights'">
            <button
              v-for="b in order"
              :key="b"
              type="button"
              :class="['m3-title-bar-btn', `m3-title-bar-btn-${b}`]"
              :aria-label="labels[b]"
              :title="labels[b]"
              @click="run(b)"
            >
              <MIcon v-if="!lights" :name="b === 'minimize' ? 'minimize' : b === 'close' ? 'close' : maximized || fullscreen ? 'close_fullscreen' : 'open_in_full'" :size="b === 'maximize' ? 16 : 18" />
              <svg v-else viewBox="0 0 12 12" aria-hidden="true">
                <path v-if="b === 'close'" d="M3.5 3.5l5 5M8.5 3.5l-5 5" />
                <path v-else-if="b === 'minimize'" d="M3 6h6" />
                <path v-else d="M6 3v6M3 6h6" />
              </svg>
            </button>
          </div>
        </slot>
      </div>
    </div>
    </div>
    <!-- The classic menu row: not a drag area, like every app's -->
    <div v-if="shownMenus.length && menusBelow" class="m3-title-bar-menu-row">
      <MMenuBar :menus="shownMenus" :height="32" @select="onMenuSelect" @keydown="onBarKeydown" />
    </div>
  </header>
</template>

<style>
/* Plain CSS on the M3 tokens: the lib's Tailwind build doesn't scan this package, so no utility classes here */
@layer base {
  .m3-title-bar {
    position: relative;
    display: block;
    flex-shrink: 0;
    width: 100%;
    color: var(--color-on-surface);
    user-select: none;
    -webkit-user-select: none;
    cursor: default;
  }
}
.m3-title-bar-row {
  position: relative;
}
.m3-title-bar-menu-row {
  display: flex;
  align-items: center;
  padding: 0 8px 4px;
}
.m3-title-bar-area {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 100%;
  padding-inline: 8px;
  box-sizing: border-box;
}
/* macOS's traffic lights sit over the bar's start (left, whatever the page's direction): keep clear of them */
.m3-title-bar-lights-over .m3-title-bar-area {
  padding-left: var(--m3-title-bar-lights-room, 80px);
}
.m3-title-bar-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 28px;
  color: var(--color-primary);
}
.m3-title-bar-icon img {
  width: 20px;
  height: 20px;
  object-fit: contain;
  pointer-events: none;
}
.m3-title-bar-menus {
  flex-shrink: 0;
}
.m3-title-bar-start,
.m3-title-bar-end {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.m3-title-bar-start:empty,
.m3-title-bar-end:empty {
  display: none;
}
.m3-title-bar-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  padding-inline: 4px;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: var(--text-title-small, 0.875rem);
  line-height: var(--text-title-small--line-height, 1.25rem);
  font-weight: 500;
  letter-spacing: 0.006em;
  transition: color 150ms;
}
/* Centered on the whole bar, not on the room the menus and controls leave; the empty title box still takes that
   room so the end content stays at the end */
.m3-title-bar-center .m3-title-bar-text {
  position: absolute;
  inset-inline-start: 50%;
  top: 50%;
  max-width: 40%;
  overflow: hidden;
  text-overflow: ellipsis;
  transform: translate(calc(-50% * var(--m3-dir, 1)), -50%);
  pointer-events: none;
}
.m3-title-bar-blurred .m3-title-bar-title {
  color: var(--color-on-surface-variant);
}
.m3-title-bar-side {
  display: flex;
  flex-shrink: 0;
}
.m3-title-bar-controls-start {
  order: -1;
}
.m3-title-bar-controls {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.m3-title-bar-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 9999px;
  background: transparent;
  color: var(--color-on-surface-variant);
  cursor: default;
  outline: none;
  transition: background-color 150ms, color 150ms;
}
.m3-title-bar-btn:hover {
  background-color: color-mix(in srgb, var(--color-on-surface-variant) 8%, transparent);
}
.m3-title-bar-btn:active {
  background-color: color-mix(in srgb, var(--color-on-surface-variant) 10%, transparent);
}
.m3-title-bar-btn:focus-visible {
  box-shadow: 0 0 0 2px var(--color-secondary);
}
.m3-title-bar-btn-close:hover {
  color: var(--color-error);
  background-color: color-mix(in srgb, var(--color-error) 8%, transparent);
}
.m3-title-bar-btn-close:active {
  background-color: color-mix(in srgb, var(--color-error) 10%, transparent);
}

/* Traffic lights: 12px dots 8px apart, glyphs on hover of the group, gray when the window is in the background */
.m3-title-bar-lights {
  gap: 8px;
  padding-inline: 6px;
}
.m3-title-bar-lights .m3-title-bar-btn {
  width: 12px;
  height: 12px;
  color: rgb(0 0 0 / 0.55);
  box-shadow: inset 0 0 0 0.5px rgb(0 0 0 / 0.18);
}
.m3-title-bar-lights .m3-title-bar-btn svg {
  width: 8px;
  height: 8px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-linecap: round;
  opacity: 0;
}
.m3-title-bar-lights:hover .m3-title-bar-btn svg,
.m3-title-bar-lights .m3-title-bar-btn:focus-visible svg {
  opacity: 1;
}
.m3-title-bar-lights .m3-title-bar-btn-close { background-color: #ff5f57; }
.m3-title-bar-lights .m3-title-bar-btn-minimize { background-color: #febc2e; }
.m3-title-bar-lights .m3-title-bar-btn-maximize { background-color: #28c840; }
.m3-title-bar-lights .m3-title-bar-btn:hover,
.m3-title-bar-lights .m3-title-bar-btn-close:hover { color: rgb(0 0 0 / 0.55); filter: brightness(0.94); }
.m3-title-bar-blurred .m3-title-bar-lights:not(:hover) .m3-title-bar-btn {
  background-color: color-mix(in srgb, var(--color-on-surface) 20%, transparent);
  box-shadow: none;
}
</style>
