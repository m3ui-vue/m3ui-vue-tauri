<script setup lang="ts">
import PlaygroundSplash from './PlaygroundSplash.vue'
import { computed, ref } from 'vue'
import { MButton, MIconButton, MSegmentedButton, MSlider, useColorPalette, useTheme, type MenuBarMenu } from '@m3ui-vue/m3ui-vue'
import { MTitleBar, useTauriWindow } from '@m3ui-vue/tauri'
import icon from './icon.png'

const win = useTauriWindow()
const { theme, isDark } = useTheme()
const { palette, palettes, set } = useColorPalette()

// What MTitleBar takes as props; the controls mode is applied to the window live
const controls = ref<'auto' | 'native' | 'custom'>('auto')
const color = ref('surface-container')
const titleAlign = ref<'start' | 'center'>('start')
const side = ref<'auto' | 'start' | 'end'>('auto')
const look = ref<'auto' | 'm3' | 'traffic-lights'>('auto')
const menusPosition = ref<'inline' | 'below'>('inline')
const menusVisibility = ref<'visible' | 'compact' | 'toggle' | 'hidden'>('visible')

const colors = [
  { value: 'surface', label: 'surface' },
  { value: 'surface-container', label: 'container' },
  { value: 'primary-container', label: 'primary' },
  { value: 'tertiary-container', label: 'tertiary' },
]
const themes = [
  { value: 'light', label: 'Light', icon: 'light_mode' },
  { value: 'dark', label: 'Dark', icon: 'dark_mode' },
  { value: 'system', label: 'System', icon: 'brightness_auto' },
]
const shown = computed(() => palettes.slice(0, 12))

// Menus: data, with submenus, dividers, checks and shortcut hints (the keys are yours to bind)
const wrap = ref(true)
const last = ref('')
const menus = computed<MenuBarMenu[]>(() => [
  {
    label: 'File',
    items: [
      { label: 'New window', icon: 'add', shortcut: 'Ctrl+N' },
      { label: 'Open…', icon: 'folder_open', shortcut: 'Ctrl+O' },
      { label: 'Open recent', icon: 'history', children: [{ label: 'notes.md' }, { label: 'todo.txt' }, { divider: true }, { label: 'Clear list' }] },
      { divider: true },
      { label: 'Save', icon: 'save', shortcut: 'Ctrl+S' },
      { divider: true },
      { label: 'Quit', icon: 'logout', danger: true, onSelect: () => win.close() },
    ],
  },
  {
    label: 'Edit',
    items: [
      { label: 'Undo', icon: 'undo', shortcut: 'Ctrl+Z' },
      { label: 'Redo', icon: 'redo', shortcut: 'Ctrl+Shift+Z', disabled: true },
      { divider: true },
      { label: 'Word wrap', checked: wrap.value, onSelect: () => (wrap.value = !wrap.value) },
    ],
  },
  {
    label: 'View',
    items: [
      { label: 'Light', selected: theme.value === 'light', onSelect: () => (theme.value = 'light') },
      { label: 'Dark', selected: theme.value === 'dark', onSelect: () => (theme.value = 'dark') },
      { label: 'System', selected: theme.value === 'system', onSelect: () => (theme.value = 'system') },
      { divider: true },
      { label: 'Maximize', icon: 'open_in_full', onSelect: () => win.toggleMaximize() },
      {
        label: 'Menu bar',
        icon: 'menu',
        children: (['visible', 'compact', 'toggle', 'hidden'] as const).map((v) => ({
          label: { visible: 'Visible', compact: 'Compact', toggle: 'Toggle (Alt)', hidden: 'Hidden' }[v],
          selected: menusVisibility.value === v,
          onSelect: () => (menusVisibility.value = v),
        })),
      },
    ],
  },
  { label: 'Help', items: [{ label: 'm3ui.dev', icon: 'open_in_new', onSelect: () => window.open('https://m3ui.dev') }] },
])

// Taskbar / dock
const progress = ref(0)
const badge = ref(0)
function setProgress(value: number | [number, number]) {
  // MSlider's event also covers range sliders (a pair); this one is single
  const v = value as number
  progress.value = v
  win.setProgress(v > 0 ? v / 100 : null)
}
function attentionLater() {
  setTimeout(() => win.requestAttention(), 3000)
}

const state = computed<[string, string | number | boolean][]>(() => [
  ['isTauri', win.isTauri],
  ['ready', win.ready.value],
  ['controls', win.controls.value],
  ['platform', win.platform.value || '—'],
  ['maximized', win.maximized.value],
  ['fullscreen', win.fullscreen.value],
  ['focused', win.focused.value],
])
</script>

<template>
  <div class="flex h-full flex-col bg-surface text-on-surface">
    <PlaygroundSplash footer="Tauri · m3ui-vue" />
    <MTitleBar
      title="m3ui-vue · Tauri"
      :controls="controls"
      :icon="icon"
      :menus="menus"
      :menus-position="menusPosition"
      :menus-visibility="menusVisibility"
      :color="color"
      :title-align="titleAlign"
      :side="side"
      :look="look"
      @menu-select="(item) => (last = item.label ?? '')"
    >
      <template #end>
        <MIconButton :icon="isDark ? 'light_mode' : 'dark_mode'" size="xs" label="Toggle theme" @click="theme = isDark ? 'light' : 'dark'" />
      </template>
    </MTitleBar>

    <main class="grid min-h-0 flex-1 gap-4 overflow-auto p-6 md:grid-cols-2">
      <section class="flex flex-col gap-4 rounded-[1.5rem] bg-surface-container-low p-5">
        <h2 class="text-title-large">Theme</h2>
        <MSegmentedButton v-model="theme" :options="themes" />
        <div class="flex flex-wrap gap-2">
          <button
            v-for="p in shown"
            :key="p.id"
            type="button"
            class="size-9 rounded-full outline-offset-2"
            :class="palette === p.id && 'outline-2 outline-on-surface'"
            :style="{ background: p.seed }"
            :title="p.label"
            @click="set(p.id)"
          />
        </div>
        <p class="text-body-medium text-on-surface-variant">
          The bar follows the theme and palette live; the system frame (macOS, or native on Windows/Linux) follows light/dark.
        </p>
      </section>

      <section class="flex flex-col gap-4 rounded-[1.5rem] bg-surface-container-low p-5">
        <h2 class="text-title-large">Title bar</h2>
        <label class="flex flex-col gap-1 text-label-large">Controls
          <MSegmentedButton v-model="controls" :options="[{ value: 'auto', label: 'Auto' }, { value: 'native', label: 'Native' }, { value: 'custom', label: 'Custom' }]" />
        </label>
        <label class="flex flex-col gap-1 text-label-large">Color
          <MSegmentedButton v-model="color" :options="colors" />
        </label>
        <label class="flex flex-col gap-1 text-label-large">Title
          <MSegmentedButton v-model="titleAlign" :options="[{ value: 'start', label: 'Start' }, { value: 'center', label: 'Center' }]" />
        </label>
        <label class="flex flex-col gap-1 text-label-large">Menus
          <MSegmentedButton v-model="menusPosition" :options="[{ value: 'inline', label: 'In the bar' }, { value: 'below', label: 'Below' }]" />
        </label>
        <label class="flex flex-col gap-1 text-label-large">Menus visibility
          <MSegmentedButton
            v-model="menusVisibility"
            :options="[{ value: 'visible', label: 'Visible' }, { value: 'compact', label: 'Compact' }, { value: 'toggle', label: 'Alt' }, { value: 'hidden', label: 'Hidden' }]"
          />
        </label>
        <template v-if="win.controls.value === 'custom'">
          <label class="flex flex-col gap-1 text-label-large">Controls side
            <MSegmentedButton v-model="side" :options="[{ value: 'auto', label: 'Auto' }, { value: 'start', label: 'Start' }, { value: 'end', label: 'End' }]" />
          </label>
          <label class="flex flex-col gap-1 text-label-large">Controls look
            <MSegmentedButton v-model="look" :options="[{ value: 'auto', label: 'Auto' }, { value: 'm3', label: 'M3' }, { value: 'traffic-lights', label: 'Traffic lights' }]" />
          </label>
        </template>
        <p v-else class="text-body-medium text-on-surface-variant">
          Native controls: on macOS the traffic lights over the bar, on Windows and Linux the system title bar above it.
        </p>
      </section>

      <section class="flex flex-col gap-4 rounded-[1.5rem] bg-surface-container-low p-5">
        <h2 class="text-title-large">Taskbar / dock</h2>
        <label class="flex flex-col gap-1 text-label-large">Progress {{ progress }}%
          <MSlider :model-value="progress" :min="0" :max="100" @update:model-value="setProgress" />
        </label>
        <div class="flex flex-wrap gap-2">
          <MButton variant="tonal" icon="hourglass_empty" @click="win.setProgress('indeterminate')">Indeterminate</MButton>
          <MButton variant="tonal" icon="notifications" @click="win.setBadge(++badge)">Badge {{ badge }}</MButton>
          <MButton variant="text" @click="win.setBadge((badge = 0))">Clear badge</MButton>
          <MButton variant="tonal" icon="campaign" @click="attentionLater">Attention in 3s</MButton>
        </div>
        <p class="text-body-medium text-on-surface-variant">Badges show on macOS and Linux launchers that support them; attention needs the window in the background.</p>
      </section>

      <section class="flex flex-col gap-4 rounded-[1.5rem] bg-surface-container-low p-5">
        <h2 class="text-title-large">System</h2>
        <p class="text-body-medium">
          Last menu item: <b>{{ last || '—' }}</b> · Word wrap: <b>{{ wrap ? 'on' : 'off' }}</b>
        </p>
        <p class="text-body-medium text-on-surface-variant">
          Opening links in the browser and remembering the window's size are Tauri's official plugins
          (<code>opener</code>, <code>window-state</code>), see the docs.
        </p>
      </section>

      <section class="flex flex-col gap-3 rounded-[1.5rem] bg-surface-container-low p-5 md:col-span-2">
        <h2 class="text-title-large">useTauriWindow()</h2>
        <dl class="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4">
          <template v-for="[k, v] in state" :key="k">
            <div class="flex justify-between gap-2 rounded-lg px-2 py-1 odd:bg-surface-container">
              <dt class="text-label-large text-on-surface-variant">{{ k }}</dt>
              <dd class="font-mono text-body-medium">{{ v }}</dd>
            </div>
          </template>
        </dl>
        <div class="flex flex-wrap gap-2">
          <MButton variant="tonal" icon="minimize" @click="win.minimize()">Minimize</MButton>
          <MButton variant="tonal" :icon="win.maximized.value ? 'close_fullscreen' : 'open_in_full'" @click="win.toggleMaximize()">
            {{ win.maximized.value ? 'Restore' : 'Maximize' }}
          </MButton>
          <MButton variant="text" icon="close" @click="win.close()">Close</MButton>
        </div>
      </section>
    </main>
  </div>
</template>
