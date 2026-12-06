<script setup lang="ts">
// The in-app launch screen, right after the bootsplash window hands over: an M3 Expressive shape that morphs and
// turns around the app's mark while the first data "loads", then MSplash's exit (the logo grows as it fades)
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { MIcon, MShape, MSplash, type ShapeName } from '@m3ui-vue/m3ui-vue'

defineProps<{ footer?: string }>()

const open = ref(true)
const SHAPES: ShapeName[] = ['Cookie9Sided', 'Sunny', 'Clover4Leaf', 'SoftBurst', 'Flower', 'Gem', 'Cookie4Sided']
const shape = ref<ShapeName>(SHAPES[0]!)
const STEPS = ['Warming up the palette…', 'Laying out the window…', 'Almost there…']
const status = ref(STEPS[0]!)

let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  let i = 0
  timer = setInterval(() => {
    i++
    shape.value = SHAPES[i % SHAPES.length]!
    status.value = STEPS[Math.min(STEPS.length - 1, Math.floor(i / 2))]!
  }, 650)
  // A pretend first load, counted from when the window is on screen (it mounts hidden, behind the bootsplash)
  const start = () => setTimeout(() => (open.value = false), 2400)
  if (document.visibilityState === 'visible') start()
  else document.addEventListener('visibilitychange', start, { once: true })
})
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <MSplash v-model="open" title="m3ui-vue playground" :size="128" :min-duration="900" :loading="false">
    <div class="playground-splash-mark relative size-32">
      <MShape :shape="shape" :speed="0.6" class="playground-splash-ring absolute -inset-3 size-[calc(100%+1.5rem)] text-primary/15" />
      <MShape :shape="shape" :speed="0.8" class="absolute inset-0 size-full text-primary-container" />
      <MIcon name="deployed_code" :size="56" class="playground-splash-icon absolute inset-0 m-auto text-on-primary-container" />
    </div>
    <template #footer>
      <div class="flex flex-col items-center gap-1">
        <span class="text-body-medium text-on-surface-variant">{{ status }}</span>
        <span v-if="footer" class="text-label-small text-on-surface-variant/70">{{ footer }}</span>
      </div>
    </template>
  </MSplash>
</template>

<style scoped>
.playground-splash-mark {
  animation: playground-splash-turn 6s linear infinite;
}
.playground-splash-ring {
  animation: playground-splash-turn 9s linear infinite reverse;
}
.playground-splash-icon {
  animation: playground-splash-turn 6s linear infinite reverse;
}
@keyframes playground-splash-turn {
  to { transform: rotate(1turn); }
}
@media (prefers-reduced-motion: reduce) {
  .playground-splash-mark, .playground-splash-ring, .playground-splash-icon { animation: none; }
}
</style>
