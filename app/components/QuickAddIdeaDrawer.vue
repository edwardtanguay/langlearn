<template>
  <div class="relative">
    <!-- Lightbulb Trigger Button -->
    <button
      @click="toggleDrawer"
      class="p-2 rounded-lg text-amber-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-gray-800 transition-colors flex items-center gap-1.5 focus:outline-none"
      title="Submit a feature idea or bug fix"
      aria-label="Submit feedback or feature request"
    >
      <LightBulbIcon class="w-5 h-5" />
      <span class="idea-label-full text-xs font-semibold text-amber-600 dark:text-amber-400 whitespace-nowrap">Have an idea?</span>
      <span class="idea-label-short text-xs font-semibold text-amber-600 dark:text-amber-400 whitespace-nowrap">Idea?</span>
    </button>

    <!-- Top Drawer Overlay Form -->
    <Transition
      enter-active-class="transition duration-200 ease-out"
      enter-from-class="transform -translate-y-4 opacity-0"
      enter-to-class="transform translate-y-0 opacity-100"
      leave-active-class="transition duration-150 ease-in"
      leave-from-class="transform translate-y-0 opacity-100"
      leave-to-class="transform -translate-y-4 opacity-0"
    >
      <div
        v-if="isOpen"
        class="fixed inset-x-0 top-16 z-50 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 shadow-xl p-4 md:p-6"
      >
        <div class="max-w-3xl mx-auto relative">
          <!-- Close Button -->
          <div class="flex justify-end mb-2">
            <button
              @click="isOpen = false"
              class="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-1"
            >
              <XMarkIcon class="w-5 h-5" />
            </button>
          </div>

          <fieldset :disabled="isSubmitting || feedbackMsg !== ''" class="contents space-y-3">
            <form @submit.prevent="submitIdea">
              <!-- Connected Pills Selection Control -->
              <div class="inline-flex rounded-t-md overflow-hidden border-t border-l border-r border-gray-300 dark:border-gray-700 bg-gray-100 dark:bg-gray-800 text-xs font-medium">
                <button
                  type="button"
                  @click="selectType('BUGFIX')"
                  :disabled="isSubmitting || feedbackMsg !== ''"
                  :class="form.type === 'BUGFIX'
                    ? 'bg-orange-800 text-white font-bold shadow-inner'
                    : 'bg-orange-950/50 text-orange-300'"
                  class="px-4 py-1.5 transition-colors focus:outline-none disabled:opacity-50 cursor-pointer"
                >
                  Bug fix
                </button>
                <button
                  type="button"
                  @click="selectType('FEATURE')"
                  :disabled="isSubmitting || feedbackMsg !== ''"
                  :class="form.type === 'FEATURE'
                    ? 'bg-emerald-800 text-white font-bold shadow-inner'
                    : 'bg-emerald-950/50 text-emerald-300'"
                  class="px-4 py-1.5 transition-colors focus:outline-none disabled:opacity-50 cursor-pointer"
                >
                  Feature
                </button>
              </div>

              <!-- Body Input with type-based background color -->
              <div>
                <textarea
                  ref="textareaRef"
                  v-model="form.body"
                  rows="3"
                  required
                  :disabled="isSubmitting || feedbackMsg !== ''"
                  :placeholder="form.type === 'BUGFIX' ? 'Describe a bug here...' : 'Describe a feature request here...'"
                  @keydown.ctrl.enter.prevent="submitIdea"
                  :class="form.type === 'BUGFIX'
                    ? 'bg-orange-50/50 dark:bg-orange-950/25 border-orange-400/60 dark:border-orange-600/50 focus:border-orange-500 focus:ring-orange-500/30'
                    : 'bg-emerald-50/50 dark:bg-emerald-950/25 border-emerald-400/60 dark:border-emerald-600/50 focus:border-emerald-500 focus:ring-emerald-500/30'"
                  class="w-full px-3 py-2 border rounded-b-md rounded-tr-md shadow-xs text-gray-900 dark:text-white text-sm focus:outline-none focus:ring-1 block disabled:opacity-50 transition-all"
                ></textarea>
              </div>

              <!-- Rank Slider (Red to Green, defaults to 2.5) -->
              <div class="mt-3 space-y-1">
                <div class="flex justify-between items-center text-xs font-semibold text-gray-600 dark:text-gray-400 px-0.5">
                  <span>Priority</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="5"
                  step="0.0001"
                  v-model.number="form.rank"
                  :disabled="isSubmitting || feedbackMsg !== ''"
                  class="w-full h-2 rounded-lg appearance-none cursor-pointer disabled:opacity-50 transition-all"
                  style="background: linear-gradient(to right, #ef4444 0%, #eab308 50%, #16a34a 100%);"
                />
              </div>

              <div class="flex justify-between items-center pt-3">
                <span v-if="feedbackMsg" :class="feedbackError ? 'text-rose-600' : 'text-emerald-600 dark:text-emerald-400'" class="text-xs font-semibold animate-pulse">
                  {{ feedbackMsg }}
                </span>
                <span v-else></span>

                <div class="flex space-x-2">
                  <button
                    type="button"
                    @click="isOpen = false"
                    :disabled="isSubmitting"
                    class="px-3 py-1.5 text-xs font-medium text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-md disabled:opacity-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    :disabled="isSubmitting || !form.body.trim() || feedbackMsg !== ''"
                    :class="form.type === 'BUGFIX'
                      ? 'bg-orange-600 hover:bg-orange-700 active:bg-orange-800'
                      : 'bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800'"
                    class="px-4 py-1.5 text-xs font-medium text-white rounded-md shadow-sm disabled:opacity-50 transition-colors flex items-center space-x-1 cursor-pointer"
                  >
                    <span v-if="isSubmitting" class="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin mr-1"></span>
                    <span>{{ isSubmitting ? 'Submitting...' : form.type === 'BUGFIX' ? 'submit bug' : 'submit feature' }}</span>
                  </button>
                </div>
              </div>
            </form>
          </fieldset>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { ref, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { LightBulbIcon, XMarkIcon } from '@heroicons/vue/24/outline'

const route = useRoute()

// Global shared modal states for mutual exclusion
const isOpen = useState('isIdeaBoxOpen', () => false)
const isStatsOpen = useState('isStatsOpen', () => false)

const isSubmitting = ref(false)
const feedbackMsg = ref('')
const feedbackError = ref(false)
const textareaRef = ref<HTMLTextAreaElement | null>(null)

const form = ref({
  type: 'BUGFIX',
  body: '',
  rank: 2.5
})

// Auto-close on route change
watch(() => route.path, () => {
  isOpen.value = false
})

const focusTextarea = () => {
  nextTick(() => {
    textareaRef.value?.focus()
  })
  setTimeout(() => {
    textareaRef.value?.focus()
  }, 50)
}

// Focus input box on drawer open & handle mutual exclusion with stats modal
watch(isOpen, (newVal) => {
  if (newVal) {
    isStatsOpen.value = false // Mutual exclusion: close stats modal
    feedbackMsg.value = ''
    focusTextarea()
  }
})

const selectType = (type: 'BUGFIX' | 'FEATURE') => {
  form.value.type = type
  focusTextarea()
}

const handleKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && isOpen.value) {
    isOpen.value = false
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown)
})

onUnmounted(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', handleKeyDown)
  }
})

const toggleDrawer = () => {
  isOpen.value = !isOpen.value
}

const submitIdea = async () => {
  if (!form.value.body.trim() || isSubmitting.value) return

  isSubmitting.value = true
  feedbackMsg.value = ''
  feedbackError.value = false

  try {
    const formattedRank = Math.max(0, Math.min(5, parseFloat(form.value.rank.toFixed(4))))
    const res = await $fetch<{ success: boolean; item: any }>('/api/version-items/quick-add', {
      method: 'POST',
      body: {
        type: form.value.type,
        body: form.value.body,
        rank: formattedRank
      }
    })

    const nuxtApp = useNuxtApp()
    nuxtApp.callHook('idea-added' as any, res.item)

    feedbackMsg.value = form.value.type === 'BUGFIX' 
      ? 'Thanks for the bug report!' 
      : 'Thanks for the feature request!'

    form.value.body = ''
    form.value.rank = 2.5

    setTimeout(() => {
      isOpen.value = false
      feedbackMsg.value = ''
    }, 500)
  } catch (err: any) {
    feedbackError.value = true
    feedbackMsg.value = err.data?.statusMessage || 'Failed to submit idea.'
  } finally {
    isSubmitting.value = false
  }
}
</script>

<style scoped>
.idea-label-full,
.idea-label-short {
  display: none;
}

@media (min-width: 640px) {
  .idea-label-full {
    display: inline;
  }
}

@media (min-width: 768px) {
  .idea-label-full {
    display: none;
  }
  .idea-label-short {
    display: inline;
  }
}

@media (min-width: 1241px) {
  .idea-label-full {
    display: inline;
  }
  .idea-label-short {
    display: none;
  }
}
</style>
