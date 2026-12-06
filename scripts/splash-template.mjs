// Writes the bootsplash page's template for the Rust plugin (it `include_str!`s plugin/src/splash.html) from
// src/splashHtml.ts, the one source of the page. `pnpm gen:splash` after changing it; a test checks they're equal.
import { writeFileSync } from 'node:fs'
const { SPLASH_TEMPLATE } = await import(new URL('../src/splashHtml.ts', import.meta.url).href)
writeFileSync(new URL('../plugin/src/splash.html', import.meta.url), SPLASH_TEMPLATE)
