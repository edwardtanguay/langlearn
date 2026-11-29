<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { getLanguageColor } from '~/utils/languageColors'

useHead({
  title: 'LangLearn - Tags',
  meta: [
    { name: 'description', content: 'Browse and test your flashcards grouped by tag.' }
  ]
})

const config = useRuntimeConfig()
const isBypass = config.public.bypassAuth
const auth = !isBypass ? useAuth() : null
const loggedIn = computed(() => (isBypass ? true : (auth?.loggedIn ?? false)))

interface TagSummary {
  id: string
  abbreviation: string
  description?: string | null
  _count?: {
    flashcards: number
  }
}

interface Flashcard {
  id: string
  front: string
  back: string
  frontLanguage: string
  backLanguage: string
  status: string
  rank: number
}

const tags = ref<TagSummary[]>([])
const isLoadingTags = ref(true)
const selectedTag = ref<string | null>(null)

const tagCards = ref<Flashcard[]>([])
const isLoadingCards = ref(false)
const errorMessage = ref<string | null>(null)

// Show vs Test switch
const viewMode = ref<'show' | 'test'>('show')
const revealedIds = ref<Set<string>>(new Set())

// Track cards currently saving rank swap
const movingCardIds = ref<Record<string, boolean>>({})

const sortedTags = computed(() =>
  tags.value
    .filter(t => (t._count?.flashcards ?? 0) > 0)
    .sort((a, b) => (b._count?.flashcards ?? 0) - (a._count?.flashcards ?? 0))
)

let loadCardsReqId = 0

async function fetchTags() {
  isLoadingTags.value = true
  errorMessage.value = null
  try {
    const res = await $fetch<TagSummary[]>('/api/tags')
    tags.value = (res || []).filter(t => (t._count?.flashcards ?? 0) > 0)
  } catch (err) {
    console.error('Failed to load tags:', err)
    errorMessage.value = 'Failed to load tags.'
  } finally {
    isLoadingTags.value = false
  }
}

async function selectTag(abbreviation: string) {
  selectedTag.value = abbreviation
  revealedIds.value = new Set()
  const reqId = ++loadCardsReqId
  isLoadingCards.value = true
  errorMessage.value = null
  try {
    const res = await $fetch<Flashcard[]>(`/api/flashcards?all=true&tag=${encodeURIComponent(abbreviation)}`)
    if (reqId !== loadCardsReqId) return
    tagCards.value = (res || []).filter(c => c.status !== 'DELETED')
  } catch (err) {
    if (reqId === loadCardsReqId) {
      console.error('Failed to load cards for tag:', err)
      errorMessage.value = 'Failed to load phrases for this tag.'
    }
  } finally {
    if (reqId === loadCardsReqId) {
      isLoadingCards.value = false
    }
  }
}

function setViewMode(mode: 'show' | 'test') {
  viewMode.value = mode
  revealedIds.value = new Set()
}

function isCardRevealed(cardId: string): boolean {
  return viewMode.value === 'show' || revealedIds.value.has(cardId)
}

function toggleReveal(cardId: string) {
  if (viewMode.value !== 'test') return
  const next = new Set(revealedIds.value)
  if (next.has(cardId)) {
    next.delete(cardId)
  } else {
    next.add(cardId)
  }
  revealedIds.value = next
}

async function moveCard(index: number, direction: 'up' | 'down') {
  const targetIndex = direction === 'up' ? index - 1 : index + 1
  if (targetIndex < 0 || targetIndex >= tagCards.value.length) return

  const cardA = tagCards.value[index]
  const cardB = tagCards.value[targetIndex]
  if (!cardA || !cardB) return
  if (movingCardIds.value[cardA.id] || movingCardIds.value[cardB.id]) return

  // Determine which card should end up higher (index 0 is highest rank)
  const higherCard = direction === 'up' ? cardA : cardB
  const lowerCard = direction === 'up' ? cardB : cardA

  // Snapshot for revert
  const previousOrder = tagCards.value.map(c => ({ ...c }))

  // Optimistic swap in list
  const updatedList = [...tagCards.value]
  updatedList[index] = cardB
  updatedList[targetIndex] = cardA
  tagCards.value = updatedList

  movingCardIds.value[cardA.id] = true
  movingCardIds.value[cardB.id] = true
  errorMessage.value = null

  try {
    const res = await $fetch<{ ok: boolean; cards?: Array<{ id: string; rank: number }> }>(
      '/api/flashcards/swap-rank',
      {
        method: 'POST',
        body: {
          higherCardId: higherCard.id,
          lowerCardId: lowerCard.id
        }
      }
    )

    if (res?.cards) {
      for (const updated of res.cards) {
        const match = tagCards.value.find(c => c.id === updated.id)
        if (match) {
          match.rank = updated.rank
        }
      }
    }
  } catch (err) {
    console.error('Failed to swap card ranks:', err)
    tagCards.value = previousOrder
    errorMessage.value = 'Failed to reorder cards. Reverted.'
  } finally {
    delete movingCardIds.value[cardA.id]
    delete movingCardIds.value[cardB.id]
  }
}

onMounted(async () => {
  if (loggedIn.value) {
    await fetchTags()
  } else {
    isLoadingTags.value = false
  }
})
</script>

<template>
  <div class="max-w-4xl mx-auto px-4 py-6 space-y-6">
    <ClientOnly>
      <div v-if="loggedIn" class="space-y-6">
        <!-- Header -->
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 class="text-2xl font-bold text-gray-900 dark:text-white">Tags</h1>
            <p class="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Click a tag to view or test all matching phrases.
            </p>
          </div>

          <!-- Show / Test Switch (visible when a tag is selected) -->
          <div
            v-if="selectedTag"
            class="inline-flex items-center self-start sm:self-auto rounded-lg bg-gray-100 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700/80 p-0.5 gap-0.5"
          >
            <button
              type="button"
              @click="setViewMode('show')"
              class="px-3.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer"
              :class="viewMode === 'show'
                ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'"
            >
              Show
            </button>
            <button
              type="button"
              @click="setViewMode('test')"
              class="px-3.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer"
              :class="viewMode === 'test'
                ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'"
            >
              Test
            </button>
          </div>
        </div>

        <!-- Error Banner -->
        <div
          v-if="errorMessage"
          class="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300"
        >
          {{ errorMessage }}
        </div>

        <!-- Tag Picker -->
        <div class="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-4">
          <div v-if="isLoadingTags" class="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400 py-2">
            <span class="w-4 h-4 border-2 border-gray-400 border-t-transparent rounded-full animate-spin"></span>
            <span>Loading tags...</span>
          </div>

          <div v-else-if="sortedTags.length === 0" class="text-sm text-gray-500 dark:text-gray-400 py-2">
            No tags found on your flashcards yet.
          </div>

          <div v-else class="flex flex-wrap gap-2">
            <button
              v-for="tag in sortedTags"
              :key="tag.id"
              type="button"
              @click="selectTag(tag.abbreviation)"
              class="px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer flex items-center gap-1.5"
              :class="selectedTag === tag.abbreviation
                ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 border-gray-900 dark:border-white shadow-xs'
                : 'bg-gray-50 dark:bg-gray-800/80 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800'"
            >
              <span>#{{ tag.abbreviation }}</span>
              <span class="opacity-70 font-mono text-[11px]">({{ tag._count?.flashcards ?? 0 }})</span>
            </button>
          </div>
        </div>

        <!-- Phrases List for Selected Tag -->
        <div v-if="selectedTag" class="space-y-3">
          <div class="flex items-center justify-between px-1">
            <div class="flex items-center gap-2">
              <h2 class="text-base font-bold text-gray-900 dark:text-white">
                #{{ selectedTag }}
              </h2>
              <span v-if="!isLoadingCards" class="text-xs text-gray-500 dark:text-gray-400">
                {{ tagCards.length }} {{ tagCards.length === 1 ? 'phrase' : 'phrases' }}
              </span>
            </div>
            <span v-if="viewMode === 'test'" class="text-[11px] text-gray-500 dark:text-gray-400">
              Click the blurred side to reveal or hide
            </span>
          </div>

          <!-- Loading Cards -->
          <div v-if="isLoadingCards" class="space-y-2">
            <div
              v-for="n in 6"
              :key="n"
              class="p-3.5 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 animate-pulse flex justify-between gap-4"
            >
              <div class="h-4 w-2/5 bg-gray-200 dark:bg-gray-800 rounded"></div>
              <div class="h-4 w-2/5 bg-gray-200 dark:bg-gray-800 rounded"></div>
            </div>
          </div>

          <!-- Empty Tag -->
          <div
            v-else-if="tagCards.length === 0"
            class="p-8 text-center bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl text-sm text-gray-500 dark:text-gray-400"
          >
            No active phrases found for #{{ selectedTag }}.
          </div>

          <!-- Phrase Rows -->
          <div v-else class="space-y-2">
            <div
              v-for="(card, index) in tagCards"
              :key="card.id"
              class="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl px-3.5 py-2.5 flex items-center gap-3 transition-all"
              :style="{ borderLeftWidth: '4px', borderLeftColor: getLanguageColor(card.backLanguage) }"
            >
              <!-- Source (Left) & Target (Right) -->
              <div class="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-4 items-center min-w-0">
                <div class="text-sm text-gray-900 dark:text-gray-100 font-medium break-words">
                  {{ card.front }}
                </div>

                <div
                  @click="toggleReveal(card.id)"
                  class="text-sm text-gray-700 dark:text-gray-200 break-words rounded-lg px-2 py-1 -mx-2 -my-1 transition-all duration-200"
                  :class="[
                    viewMode === 'test' ? 'cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800/60' : '',
                    !isCardRevealed(card.id) ? 'blur-md select-none opacity-60' : ''
                  ]"
                  :title="viewMode === 'test' ? (isCardRevealed(card.id) ? 'Click to hide' : 'Click to reveal') : undefined"
                >
                  {{ card.back }}
                </div>
              </div>

              <!-- Reorder Up / Down Controls (updates global rank without displaying rank) -->
              <div class="flex items-center gap-1 shrink-0">
                <span
                  v-if="movingCardIds[card.id]"
                  class="w-3.5 h-3.5 border-2 border-gray-400 border-t-transparent rounded-full animate-spin mr-1"
                  title="Saving order..."
                ></span>
                <button
                  type="button"
                  @click="moveCard(index, 'up')"
                  :disabled="index === 0 || Boolean(movingCardIds[card.id])"
                  class="w-7 h-7 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                  title="Move up"
                  aria-label="Move card up"
                >
                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M5 15l7-7 7 7" />
                  </svg>
                </button>
                <button
                  type="button"
                  @click="moveCard(index, 'down')"
                  :disabled="index === tagCards.length - 1 || Boolean(movingCardIds[card.id])"
                  class="w-7 h-7 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                  title="Move down"
                  aria-label="Move card down"
                >
                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M19 9l-7 7-7-7" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <WelcomeScreen v-else />
    </ClientOnly>
  </div>
</template>
