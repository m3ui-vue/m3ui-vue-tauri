import { invoke } from '@tauri-apps/api/core'
import { Menu, type MenuItemOptions, type PredefinedMenuItemOptions, type SubmenuOptions, type CheckMenuItemOptions } from '@tauri-apps/api/menu'
import type { MenuBarItem, MenuBarMenu } from '@m3ui-vue/m3ui-vue'

type ItemOptions = MenuItemOptions | CheckMenuItemOptions | SubmenuOptions | PredefinedMenuItemOptions

/**
 * MMenuBar's shortcut hint (`'Ctrl+S'`, `'Ctrl+Shift+Z'`, `'⌘S'`) as a Tauri accelerator: Ctrl and ⌘ become
 * `CmdOrCtrl`, so the same menus read right on macOS. A native menu binds it: the key runs the item's `onSelect`.
 */
export function acceleratorOf(shortcut?: string): string | undefined {
  if (!shortcut) return undefined
  const tokens = shortcut.replace(/([⌘⇧⌥⌃])/g, '$1+').split('+').map((t) => t.trim()).filter(Boolean)
  const names: Record<string, string> = { '⌘': 'CmdOrCtrl', '⌃': 'CmdOrCtrl', '⇧': 'Shift', '⌥': 'Alt' }
  return tokens.map((t) => names[t] ?? (/^(ctrl|control|cmd|command)$/i.test(t) ? 'CmdOrCtrl' : /^option$/i.test(t) ? 'Alt' : t)).join('+')
}

/** MMenuBar items as Tauri menu options; `pick` runs when one is chosen */
export function nativeItems(items: MenuBarItem[], pick: (item: MenuBarItem) => void): ItemOptions[] {
  return items.map((item): ItemOptions => {
    if (item.divider) return { item: 'Separator' }
    const text = item.label ?? ''
    if (item.children) return { text, enabled: !item.disabled, items: nativeItems(item.children, pick) } as SubmenuOptions
    const base: MenuItemOptions = { text, enabled: !item.disabled, accelerator: acceleratorOf(item.shortcut), action: () => pick(item) }
    // A check mark for both: native menus have no radio items
    return item.checked !== undefined || item.selected !== undefined ? { ...base, checked: !!(item.checked ?? item.selected) } : base
  })
}

// macOS's menu bar starts with the app's own menu, and its Edit menu is what makes ⌘C/⌘V work in the page
const EDIT = /^(edit|editar|édition|edition|bearbeiten|modifica|編集|编辑|編輯|편집|تحرير|edycja)$/i
const appMenu: SubmenuOptions = {
  text: 'App',
  items: [
    { item: { About: null } },
    { item: 'Separator' },
    { item: 'Services' },
    { item: 'Separator' },
    { item: 'Hide' },
    { item: 'HideOthers' },
    { item: 'ShowAll' },
    { item: 'Separator' },
    { item: 'Quit' },
  ],
}
const editMenu: SubmenuOptions = {
  text: 'Edit',
  items: [{ item: 'Undo' }, { item: 'Redo' }, { item: 'Separator' }, { item: 'Cut' }, { item: 'Copy' }, { item: 'Paste' }, { item: 'SelectAll' }],
}

/** The menus as the window's (Windows, Linux) or the app's (macOS) native menu bar */
export function nativeMenuOptions(menus: MenuBarMenu[], mac: boolean, pick: (item: MenuBarItem, menu: number) => void): SubmenuOptions[] {
  const own = menus.map((m, i): SubmenuOptions => ({ text: m.label, enabled: !m.disabled, items: nativeItems(m.items, (item) => pick(item, i)) }))
  if (!mac) return own
  return [appMenu, ...(menus.some((m) => EDIT.test(m.label.trim())) ? [] : [editMenu]), ...own]
}

let pending: Promise<unknown> = Promise.resolve()
// One change at a time, in order: menus rebuilt while the last one is still being set wait for it
function queue(task: () => Promise<unknown>) {
  pending = pending.then(task).catch((e) => console.warn('[@m3ui-vue/tauri]', e))
  return pending
}

export function setNativeMenu(menus: MenuBarMenu[], mac: boolean, pick: (item: MenuBarItem, menu: number) => void) {
  return queue(async () => {
    const menu = await Menu.new({ items: nativeMenuOptions(menus, mac, pick) })
    await (mac ? menu.setAsAppMenu() : menu.setAsWindowMenu())
  })
}

/** Back to no menu bar in the window (through the plugin; without it, an empty one), or macOS's default menus */
export function clearNativeMenu(mac: boolean) {
  return queue(async () => {
    if (mac) return (await Menu.default()).setAsAppMenu()
    await invoke('plugin:m3ui|remove_menu').catch(async () => (await Menu.new()).setAsWindowMenu())
  })
}

/** For tests: resolves once every queued menu change has been applied */
export function _nativeMenuIdle() {
  return pending
}
