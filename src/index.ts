// @m3ui-vue/tauri: everything runs in the page (Tauri has no JS main process)
export { default as MTitleBar } from './MTitleBar.vue'
export { useTauriWindow } from './useTauriWindow'
export type { TauriWindow, TauriControls, TauriPlatform, TauriNativeTheme, TauriWindowButton, TauriButtonLayout } from './useTauriWindow'
export type { M3SplashColors } from './splashHtml'
