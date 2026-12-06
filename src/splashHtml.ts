/**
 * The bootsplash's page (a copy of @m3ui-vue/electron's splashHtml.ts: keep them equal): one self-contained HTML
 * document (styles, script and logo inline), so the splash window shows at once, before the app's own bundle has even
 * been read. The Rust plugin serves it from `plugin/src/splash.html` (`pnpm gen:splash` writes it from here), filling
 * the same slots as `splashSlots()`.
 *
 * The page exposes `window.m3splash`: `set({ progress, status })` updates it, `exit()` plays its fade-out (resolves
 * when done). M3 has no launch window for desktop: the presets are built from M3 parts (surface and primary roles,
 * extra-large corners, the type scale, the linear and wavy progress indicators with their gap and stop dot).
 */

/** The theme colors the splash is painted with: any CSS color, as the M3 tokens of the same names */
export interface M3SplashColors {
  /** The window's background in `classic` and `minimal` (`--color-surface-container-low`) */
  surface: string
  /** Text on it (`--color-on-surface`) */
  onSurface: string
  /** The status line (`--color-on-surface-variant`) */
  onSurfaceVariant: string
  /** The progress indicator, the stop dot; `immersive`'s background (`--color-primary`) */
  primary: string
  /** Text and the indicator on `immersive` (`--color-on-primary`) */
  onPrimary: string
  /** The progress track (`--color-secondary-container`) */
  secondaryContainer: string
  /** `banner`'s background, the initial's circle (`--color-primary-container`, `--color-on-primary-container`) */
  primaryContainer: string
  onPrimaryContainer: string
}

/** The M3 baseline (purple) scheme, as theme.css defines it */
export const SPLASH_BASELINE: Record<'light' | 'dark', M3SplashColors> = {
  light: {
    surface: '#f7f2fa',
    onSurface: '#1d1b20',
    onSurfaceVariant: '#49454f',
    primary: '#6750a4',
    onPrimary: '#ffffff',
    secondaryContainer: '#e8def8',
    primaryContainer: '#eaddff',
    onPrimaryContainer: '#4f378b',
  },
  dark: {
    surface: '#1d1b20',
    onSurface: '#e6e0e9',
    onSurfaceVariant: '#cac4d0',
    primary: '#d0bcff',
    onPrimary: '#381e72',
    secondaryContainer: '#4a4458',
    primaryContainer: '#4f378b',
    onPrimaryContainer: '#eaddff',
  },
}

/** The M3 tokens each splash color is read from (the renderer remembers them for the next launch) */
export const SPLASH_TOKENS: Record<keyof M3SplashColors, string> = {
  surface: '--color-surface-container-low',
  onSurface: '--color-on-surface',
  onSurfaceVariant: '--color-on-surface-variant',
  primary: '--color-primary',
  onPrimary: '--color-on-primary',
  secondaryContainer: '--color-secondary-container',
  primaryContainer: '--color-primary-container',
  onPrimaryContainer: '--color-on-primary-container',
}

/**
 * The layouts:
 * - `classic`: logo, name and the bar under them on the surface, status and footer below (300 × 340)
 * - `banner`: landscape on the primary container: logo beside a large name and the status, the bar along the bottom (520 × 280)
 * - `minimal`: just the logo and a short bar under it (240 × 240; the name stays as the accessible label)
 * - `immersive`: the whole window in the primary color, everything on it in on-primary (360 × 420)
 */
export type M3SplashPreset = 'classic' | 'banner' | 'minimal' | 'immersive'
/** `wavy`: M3 Expressive's wavy linear indicator; `linear`: the flat one */
export type M3SplashIndicator = 'wavy' | 'linear'

export const SPLASH_PRESETS: M3SplashPreset[] = ['classic', 'banner', 'minimal', 'immersive']
/** Each preset's window size */
export const SPLASH_SIZES: Record<M3SplashPreset, { width: number; height: number }> = {
  classic: { width: 300, height: 340 },
  banner: { width: 520, height: 280 },
  minimal: { width: 240, height: 240 },
  immersive: { width: 360, height: 420 },
}
/** Each preset's logo size */
export const SPLASH_LOGO_SIZES: Record<M3SplashPreset, number> = { classic: 96, banner: 72, minimal: 112, immersive: 112 }

export interface SplashPage {
  title: string
  /** Image URL (a data: URL in practice: the page loads nothing else) */
  logo?: string
  /** The logo's size in px */
  logoSize: number
  status: string
  /** 0–1, or null for an indeterminate bar */
  progress: number | null
  colors: M3SplashColors
  fontFamily: string
  /** Rounded window corners (the window is transparent around them) */
  rounded: boolean
  /** A line under everything (a version) */
  footer: string
  preset?: M3SplashPreset
  indicator?: M3SplashIndicator
  /** ms: the bar fills by itself over this long, from the moment the page shows (a later `set({ progress })` takes over) */
  fill?: number
}

// A color goes into a style attribute: only what a CSS color can contain
const SAFE_COLOR = /^[#\w\s(),.%/+-]{1,80}$/
export const isSafeColor = (c: unknown): c is string => typeof c === 'string' && SAFE_COLOR.test(c) && !/url|expression|;|[<>"'{}]/i.test(c)

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// The wave (MProgressBar's geometry: 20px wavelength, 2.5px amplitude, 4px thick): one long path scrolled a wavelength
// per second, as Compose's wavy indicator moves. Quadratic halves (`T`) are close enough to a sine at this size
const WAVE_LEN = 20
const WAVE_AMP = 2.5
const WAVE_MID = 4.5
const WAVE_PATH = `M0,${WAVE_MID}Q${WAVE_LEN / 4},${WAVE_MID - 2 * WAVE_AMP} ${WAVE_LEN / 2},${WAVE_MID}` +
  Array.from({ length: 90 }, (_, i) => `T${WAVE_LEN / 2 * (i + 2)},${WAVE_MID}`).join('')
const WAVE = `<svg class="wave" width="1840" height="9" viewBox="0 0 1840 9" aria-hidden="true"><path d="${WAVE_PATH}"/></svg>`

/**
 * The page with `{{slot}}`s for what changes (see `splashSlots`): the same template, filled the same way, serves the
 * Tauri plugin's splash (Rust `include_str!`s a copy, a test keeps it equal)
 */
export const SPLASH_TEMPLATE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{{title}}</title>
<style>
:root{{{vars}};--logo:{{logoSize}}px;--radius:{{radius}};--outer:{{background}}}
*{box-sizing:border-box;margin:0}
html,body{height:100%;overflow:hidden;background:var(--outer);-webkit-user-select:none;user-select:none;cursor:default}
body{font-family:{{font}};-webkit-font-smoothing:antialiased}
.card{position:absolute;inset:0;display:grid;overflow:hidden;border-radius:var(--radius);-webkit-app-region:drag;
  background:var(--bg);color:var(--fg);opacity:0;transform:scale(.96);animation:in .35s cubic-bezier(.05,.7,.1,1) forwards}
.card.out{animation:out .2s cubic-bezier(.3,0,.8,.15) forwards}
@keyframes in{to{opacity:1;transform:none}}
@keyframes out{from{opacity:1;transform:none}to{opacity:0;transform:scale(1.04)}}
.logo{grid-area:logo;width:var(--logo);height:var(--logo);object-fit:contain}
.initial{display:flex;align-items:center;justify-content:center;border-radius:50%;background:var(--chip);color:var(--onChip);
  font-size:calc(var(--logo) * .45);font-weight:500;line-height:1}
h1{grid-area:title;font-weight:400;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.status{grid-area:status;min-height:20px;font-size:14px;line-height:20px;letter-spacing:.25px;color:var(--muted);max-width:100%;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.footer{grid-area:footer;font-size:11px;line-height:16px;letter-spacing:.5px;color:var(--muted);opacity:.85}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}

/* The bar: a flat track, the active indicator (a line, or a scrolling wave), a 4px gap between them and, determinate,
   a 4px stop dot at the end. Indeterminate: two segments run along it (Compose's keyframes, roughly) */
.bar{grid-area:bar;position:relative;width:100%;height:10px}
.bar>i{position:absolute;top:3px;height:4px;border-radius:2px}
.trk{background:var(--track)}
.det .trk{left:calc(var(--v) + 4px);right:0;transition:left .4s cubic-bezier(.2,0,0,1)}
.det .stop{right:0;width:4px;background:var(--ind)}
.indet{overflow:hidden}
.indet .trk{left:0;right:0}
.indet .stop{display:none}
.bar>.a{top:0;height:10px;overflow:hidden;border-radius:0}
.det .a1{left:0;width:var(--v);transition:width .4s cubic-bezier(.2,0,0,1)}
.det .a2,.det .a1.zero{display:none}
.indet .a1{animation:s1 1.75s linear infinite}
.indet .a2{animation:s2 1.75s linear infinite}
@keyframes s1{0%{left:0;right:100%}20%{left:0}57%{left:100%;right:-4%}100%{left:100%;right:-4%}}
@keyframes s2{0%,37%{left:-4%;right:100%}49%{left:0}86%{left:100%;right:-4%}100%{left:100%;right:-4%}}
.indet .a{box-shadow:0 0 0 4px var(--bg);background:var(--bg);border-radius:2px}
.a>b{position:absolute;inset:3px 0;border-radius:2px;background:var(--ind)}
.wave{position:absolute;left:0;top:.5px;display:none;animation:scroll 1s linear infinite}
.wave path{fill:none;stroke:var(--ind);stroke-width:4;stroke-linecap:round}
@keyframes scroll{to{transform:translateX(-${WAVE_LEN}px)}}
.i-wavy .wave{display:block}
.i-wavy .a>b{display:none}
.det.filling .a1,.det.filling .trk{transition-duration:var(--fill);transition-timing-function:cubic-bezier(.3,0,.4,1)}

/* classic */
.p-classic{--bg:var(--surface);--fg:var(--onSurface);--muted:var(--onSurfaceVariant);--ind:var(--primary);--track:var(--secondaryContainer);--chip:var(--primaryContainer);--onChip:var(--onPrimaryContainer)}
.p-classic .card{grid-template:"." 1fr "logo" auto "title" auto "." 1fr "bar" auto "status" auto "footer" auto/100%;justify-items:center;padding:32px 40px 24px}
.p-classic h1{margin-top:20px;font-size:22px;line-height:28px}
.p-classic .status{margin-top:12px;text-align:center}
.p-classic .footer{margin-top:6px}

/* banner */
.p-banner{--bg:var(--primaryContainer);--fg:var(--onPrimaryContainer);--muted:var(--onPrimaryContainer);--ind:var(--primary);--track:color-mix(in srgb,var(--onPrimaryContainer) 16%,transparent);--chip:var(--primary);--onChip:var(--onPrimary)}
.p-banner .card{grid-template:"footer footer" auto ". ." 1fr "logo title" auto "logo status" auto ". ." 1fr "bar bar" auto/auto 1fr;column-gap:24px;padding:20px 32px 0}
.p-banner .logo{align-self:center}
.p-banner h1{align-self:end;font-size:32px;line-height:40px}
.p-banner .status{opacity:.8}
.p-banner .footer{justify-self:end;color:var(--fg);opacity:.7}
.p-banner .bar{margin:24px 0 26px}

/* minimal */
.p-minimal{--bg:var(--surface);--fg:var(--onSurface);--muted:var(--onSurfaceVariant);--ind:var(--primary);--track:var(--secondaryContainer);--chip:var(--primaryContainer);--onChip:var(--onPrimaryContainer)}
.p-minimal .card{grid-template:"." 1fr "logo" auto "bar" auto "." 1fr/100%;justify-items:center;row-gap:28px;padding:24px}
.p-minimal .bar{width:min(120px,60%)}
.p-minimal h1,.p-minimal .status,.p-minimal .footer{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}

/* immersive */
.p-immersive{--bg:var(--primary);--fg:var(--onPrimary);--muted:var(--onPrimary);--ind:var(--onPrimary);--track:color-mix(in srgb,var(--onPrimary) 28%,transparent);--chip:var(--onPrimary);--onChip:var(--primary)}
.p-immersive .card{grid-template:"." 1.2fr "logo" auto "title" auto "status" auto "." 1fr "bar" auto "footer" auto/100%;justify-items:center;padding:32px 48px 28px}
.p-immersive h1{margin-top:24px;font-size:28px;line-height:36px;font-weight:500}
.p-immersive .status{margin-top:8px;opacity:.85;text-align:center}
.p-immersive .footer{margin-top:14px;opacity:.75}
.p-immersive .logo:not(.initial){filter:drop-shadow(0 2px 6px rgb(0 0 0 / .2))}

@media (prefers-reduced-motion:reduce){.card,.card.out{animation-duration:.01s}.wave{animation:none}.indet .a1{animation-duration:4s}.indet .a2{display:none}}
</style>
</head>
<body class="p-{{preset}} i-{{indicator}}">
<div class="card" role="progressbar" aria-label="{{title}}"{{ariaNow}} aria-valuemin="0" aria-valuemax="100">
  {{logo}}
  <h1>{{title}}</h1>
  <div class="bar {{mode}}" style="--v:{{v}}%">
    <i class="trk"></i><i class="a a1{{zero}}"><b></b>${WAVE}</i><i class="a a2"><b></b>${WAVE}</i><i class="stop"></i>
  </div>
  <p class="status">{{status}}</p>
  {{footer}}
</div>
<script>
(() => {
  const card = document.querySelector('.card'), bar = document.querySelector('.bar'), a1 = bar.querySelector('.a1'), status = document.querySelector('.status')
  let filling, ampFrame, amp = ${WAVE_AMP}
  // The wave flattens at 100% and comes back below it, as Compose's does: its amplitude eases (the first curve sets it,
  // the T's after it mirror that one)
  const waves = bar.querySelectorAll('.wave path'), rest = waves[0].getAttribute('d').slice(waves[0].getAttribute('d').indexOf('T'))
  const drawWave = () => {
    const d = 'M0,${WAVE_MID}Q${WAVE_LEN / 4},' + (${WAVE_MID} - 2 * amp).toFixed(2) + ' ${WAVE_LEN / 2},${WAVE_MID}' + rest
    waves.forEach((w) => w.setAttribute('d', d))
  }
  const toAmp = (target) => {
    cancelAnimationFrame(ampFrame)
    if (amp === target) return
    const from = amp, start = performance.now(), ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 500
    const step = (now) => {
      const k = ms ? Math.min(1, (now - start) / ms) : 1
      amp = from + (target - from) * (1 - Math.pow(1 - k, 3))
      drawWave()
      if (k < 1) ampFrame = requestAnimationFrame(step)
    }
    ampFrame = requestAnimationFrame(step)
  }
  if (bar.classList.contains('full')) { amp = 0; drawWave() }
  window.m3splash = {
    set(o) {
      if ('progress' in o) {
        clearTimeout(filling)
        const v = o.progress == null ? null : Math.min(1, Math.max(0, Number(o.progress) || 0))
        bar.className = 'bar ' + (v == null ? 'indet' : 'det') + (v === 1 ? ' full' : '')
        bar.style.setProperty('--v', (v == null ? 0 : Math.round(v * 1000) / 10) + '%')
        a1.classList.toggle('zero', v === 0)
        toAmp(v === 1 ? 0 : ${WAVE_AMP})
        if (v == null) card.removeAttribute('aria-valuenow'); else card.setAttribute('aria-valuenow', String(Math.round(v * 100)))
      }
      if (typeof o.status === 'string') status.textContent = o.status
    },
    /** The bar fills by itself over \`ms\` */
    fill(ms) {
      ms = Math.max(0, Number(ms) || 0)
      clearTimeout(filling)
      // From an empty bar that's already laid out (a segment that only now appears has nothing to transition from)
      bar.className = 'bar det'
      a1.classList.remove('zero')
      toAmp(${WAVE_AMP})
      bar.style.setProperty('--v', '0%')
      void bar.offsetWidth
      bar.style.setProperty('--fill', ms + 'ms')
      bar.classList.add('filling')
      bar.style.setProperty('--v', '100%')
      card.setAttribute('aria-valuenow', '100')
      filling = setTimeout(() => { bar.className = 'bar det full'; toAmp(0) }, ms)
    },
    exit() {
      card.classList.add('out')
      return new Promise((r) => setTimeout(r, matchMedia('(prefers-reduced-motion: reduce)').matches ? 20 : 210))
    },
  }
  if ({{fill}} > 0) requestAnimationFrame(() => window.m3splash.fill({{fill}}))
})()
</script>
</body>
</html>`

/** The template's slots for a page, HTML-escaped where they're text */
export function splashSlots(p: SplashPage): Record<string, string> {
  const c = p.colors
  const value = p.progress == null ? null : Math.min(1, Math.max(0, p.progress))
  const initial = esc((p.title.trim()[0] ?? '').toUpperCase())
  const size = Math.max(16, Math.round(p.logoSize))
  const preset = SPLASH_PRESETS.includes(p.preset as M3SplashPreset) ? p.preset! : 'classic'
  return {
    vars: (Object.keys(SPLASH_TOKENS) as (keyof M3SplashColors)[])
      .map((k) => `--${k}:${isSafeColor(c[k]) ? c[k] : SPLASH_BASELINE.light[k]}`)
      .join(';'),
    logoSize: String(size),
    title: esc(p.title),
    background: p.rounded ? 'transparent' : 'var(--bg)',
    font: p.fontFamily.replace(/[<>{};]/g, ''),
    radius: p.rounded ? '28px' : '0',
    ariaNow: value == null ? '' : ` aria-valuenow="${Math.round(value * 100)}"`,
    logo: p.logo
      ? `<img class="logo" src="${esc(p.logo)}" alt="" width="${size}" height="${size}">`
      : `<div class="logo initial" aria-hidden="true">${initial}</div>`,
    mode: (value == null ? 'indet' : 'det') + (value === 1 ? ' full' : ''),
    v: String(Math.round((value ?? 0) * 1000) / 10),
    zero: value === 0 ? ' zero' : '',
    status: esc(p.status),
    footer: p.footer ? `<p class="footer">${esc(p.footer)}</p>` : '',
    preset,
    indicator: p.indicator === 'linear' ? 'linear' : 'wavy',
    fill: String(Math.max(0, Math.round(Number(p.fill) || 0))),
  }
}

export function splashHtml(p: SplashPage): string {
  const slots = splashSlots(p)
  return SPLASH_TEMPLATE.replace(/\{\{(\w+)\}\}/g, (_, k: string) => slots[k] ?? '')
}
