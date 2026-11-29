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
  pronunciation?: string | null
  status: string
  rank: number
}

const LANGUAGE_ORDER = ['fr', 'es', 'de', 'nl', 'it', 'en', 'pl', 'ru', 'el', 'is', 'da']
const LANGUAGE_LABELS: Record<string, string> = {
  en: 'English',
  fr: 'French',
  de: 'German',
  es: 'Spanish',
  it: 'Italian',
  nl: 'Dutch',
  pl: 'Polish',
  ru: 'Russian',
  el: 'Greek',
  is: 'Icelandic',
  da: 'Danish'
}

const tags = ref<TagSummary[]>([])
const isLoadingTags = ref(true)
const selectedTag = ref<string | null>(null)
const selectedLanguageFilter = ref<string | null>(null)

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

const selectedTagObj = computed(() =>
  selectedTag.value ? sortedTags.value.find(t => t.abbreviation === selectedTag.value) ?? null : null
)

const tagLanguages = computed(() => {
  const counts = new Map<string, number>()
  for (const card of tagCards.value) {
    const code = (card.backLanguage || '').toLowerCase()
    if (!code) continue
    counts.set(code, (counts.get(code) ?? 0) + 1)
  }
  return Array.from(counts.entries())
    .map(([code, count]) => ({
      code,
      label: LANGUAGE_LABELS[code] || code.toUpperCase(),
      count
    }))
    .sort((a, b) => {
      const idxA = LANGUAGE_ORDER.indexOf(a.code)
      const idxB = LANGUAGE_ORDER.indexOf(b.code)
      const rankA = idxA === -1 ? 999 : idxA
      const rankB = idxB === -1 ? 999 : idxB
      if (rankA !== rankB) return rankA - rankB
      return a.label.localeCompare(b.label)
    })
})

const filteredTagCards = computed(() => {
  if (!selectedLanguageFilter.value) return tagCards.value
  return tagCards.value.filter(
    c => (c.backLanguage || '').toLowerCase() === selectedLanguageFilter.value
  )
})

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
  selectedLanguageFilter.value = null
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

function clearSelectedTag() {
  selectedTag.value = null
  selectedLanguageFilter.value = null
  revealedIds.value = new Set()
}

function toggleLanguageFilter(langCode: string) {
  selectedLanguageFilter.value = selectedLanguageFilter.value === langCode ? null : langCode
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

async function moveCard(visibleIndex: number, direction: 'up' | 'down') {
  const visibleList = filteredTagCards.value
  const targetVisibleIndex = direction === 'up' ? visibleIndex - 1 : visibleIndex + 1
  if (targetVisibleIndex < 0 || targetVisibleIndex >= visibleList.length) return

  const cardA = visibleList[visibleIndex]
  const cardB = visibleList[targetVisibleIndex]
  if (!cardA || !cardB) return
  if (movingCardIds.value[cardA.id] || movingCardIds.value[cardB.id]) return

  const fullIdxA = tagCards.value.findIndex(c => c.id === cardA.id)
  const fullIdxB = tagCards.value.findIndex(c => c.id === cardB.id)
  if (fullIdxA === -1 || fullIdxB === -1) return

  // Determine which card should end up higher (index 0 is highest rank)
  const higherCard = direction === 'up' ? cardA : cardB
  const lowerCard = direction === 'up' ? cardB : cardA

  // Snapshot for revert
  const previousOrder = tagCards.value.map(c => ({ ...c }))

  // Optimistic swap in full list
  const updatedList = [...tagCards.value]
  updatedList[fullIdxA] = cardB
  updatedList[fullIdxB] = cardA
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
  <div class="max-w-4xl mx-auto px-4 py-6 space-y-5">
    <ClientOnly>
      <div v-if="loggedIn" class="space-y-4">
        <!-- Header -->
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 class="text-2xl font-bold text-gray-900 dark:text-white">Tags</h1>
            <p v-if="!selectedTag" class="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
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

        <!-- Tag Picker (collapses to selected tag + subtle back icon once a tag is chosen) -->
        <div class="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-3 sm:p-4">
          <div v-if="isLoadingTags" class="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400 py-2">
            <span class="w-4 h-4 border-2 border-gray-400 border-t-transparent rounded-full animate-spin"></span>
            <span>Loading tags...</span>
          </div>

          <div v-else-if="sortedTags.length === 0" class="text-sm text-gray-500 dark:text-gray-400 py-2">
            No tags found on your flashcards yet.
          </div>

          <!-- Collapsed Tag View -->
          <div v-else-if="selectedTag" class="flex items-center gap-2">
            <button
              type="button"
              @click="clearSelectedTag"
              class="inline-flex items-center justify-center w-7 h-7 rounded-lg text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
              title="Back to all tags"
              aria-label="Back to all tags"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <button
              type="button"
              @click="clearSelectedTag"
              class="px-3 py-1 rounded-xl text-xs font-semibold bg-gray-900 dark:bg-white text-white dark:text-gray-900 border border-gray-900 dark:border-white shadow-xs flex items-center gap-1.5 cursor-pointer"
              title="Show all tags"
            >
              <span>#{{ selectedTag }}</span>
              <span v-if="selectedTagObj" class="opacity-70 font-mono text-[11px]">({{ selectedTagObj._count?.flashcards ?? tagCards.length }})</span>
            </button>
          </div>

          <!-- Full Tag Menu -->
          <div v-else class="flex flex-wrap gap-2">
            <button
              v-for="tag in sortedTags"
              :key="tag.id"
              type="button"
              @click="selectTag(tag.abbreviation)"
              class="px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer flex items-center gap-1.5 bg-gray-50 dark:bg-gray-800/80 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800"
            >
              <span>#{{ tag.abbreviation }}</span>
              <span class="opacity-70 font-mono text-[11px]">({{ tag._count?.flashcards ?? 0 }})</span>
            </button>
          </div>
        </div>

        <!-- Phrases List for Selected Tag -->
        <div v-if="selectedTag" class="space-y-3">
          <!-- Subtle Language Filter Menu (only shown if >1 languages have cards in this tag) -->
          <div
            v-if="!isLoadingCards && tagLanguages.length > 1"
            class="flex flex-wrap items-center gap-1.5 px-1"
          >
            <button
              v-for="lang in tagLanguages"
              :key="lang.code"
              type="button"
              @click="toggleLanguageFilter(lang.code)"
              class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs transition-colors cursor-pointer border"
              :class="selectedLanguageFilter === lang.code
                ? 'bg-gray-900/80 dark:bg-white/10 text-white border-white/25 font-semibold'
                : 'bg-transparent text-gray-500 dark:text-gray-400 border-transparent hover:text-gray-800 dark:hover:text-gray-200 hover:bg-gray-100/60 dark:hover:bg-gray-800/60'"
            >
              <span
                class="w-2 h-2 rounded-full shrink-0"
                :style="{ backgroundColor: getLanguageColor(lang.code) }"
              />
              <span>{{ lang.label }}</span>
              <span class="text-[10px] font-mono opacity-60">{{ lang.count }}</span>
            </button>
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
            v-else-if="filteredTagCards.length === 0"
            class="p-8 text-center bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl text-sm text-gray-500 dark:text-gray-400"
          >
            No active phrases found for #{{ selectedTag }}.
          </div>

          <!-- Phrase Rows -->
          <div v-else class="space-y-2">
            <div
              v-for="(card, index) in filteredTagCards"
              :key="card.id"
              class="flex items-center gap-2"
            >
              <!-- Card Panel with Straight Vertical Language Bar & Dark Language Background -->
              <div
                class="flex-1 min-w-0 flex items-stretch overflow-hidden rounded-r-xl rounded-l-none border border-l-0 border-white/10"
                :style="{
                  backgroundColor: `color-mix(in srgb, ${getLanguageColor(card.backLanguage)} 18%, #111827)`
                }"
              >
                <!-- Straight Vertical Language Color Bar -->
                <div
                  class="w-1.5 shrink-0 self-stretch"
                  :style="{ backgroundColor: getLanguageColor(card.backLanguage) }"
                />

                <!-- Source (Left) & Target (Right) -->
                <div class="flex-1 min-w-0 px-3.5 py-2.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-4 items-center">
                  <div class="text-sm text-gray-100 font-medium break-words flex items-center gap-1.5">
                    <span>{{ card.front }}</span>
                    <span
                      v-if="movingCardIds[card.id]"
                      class="w-3 h-3 border-2 border-white/50 border-t-transparent rounded-full animate-spin shrink-0"
                      title="Saving order..."
                    ></span>
                  </div>

                  <div
                    @click="toggleReveal(card.id)"
                    class="text-sm text-gray-100 break-words"
                    :class="viewMode === 'test' ? 'cursor-pointer' : ''"
                    :title="viewMode === 'test' ? (isCardRevealed(card.id) ? 'Click to hide' : 'Click to reveal') : undefined"
                  >
                    <span
                      :class="!isCardRevealed(card.id) ? 'bg-white/15 text-transparent select-none rounded px-1.5 py-0.5 box-decoration-clone' : ''"
                    >
                      {{ card.back }}
                    </span>
                    <div
                      v-if="card.pronunciation && card.pronunciation.trim() && isCardRevealed(card.id)"
                      class="text-yellow-400 text-xs mt-0.5 font-mono"
                    >
                      [{{ card.pronunciation }}]
                    </div>
                  </div>
                </div>
              </div>

              <!-- Reorder Up / Down Solid Triangles (OUTSIDE the card panel, stacked vertically, no box/border) -->
              <div class="flex flex-col items-center justify-center gap-0.5 shrink-0">
                <button
                  type="button"
                  @click="moveCard(index, 'up')"
                  :disabled="index === 0 || Boolean(movingCardIds[card.id])"
                  class="p-0.5 bg-transparent border-0 text-gray-400 hover:text-white cursor-pointer disabled:opacity-20 disabled:cursor-not-allowed leading-none"
                  title="Move up"
                  aria-label="Move card up"
                >
                  <svg class="w-3 h-3" viewBox="0 0 12 10" fill="currentColor">
                    <polygon points="6,1 11,9 1,9" />
                  </svg>
                </button>
                <button
                  type="button"
                  @click="moveCard(index, 'down')"
                  :disabled="index === filteredTagCards.length - 1 || Boolean(movingCardIds[card.id])"
                  class="p-0.5 bg-transparent border-0 text-gray-400 hover:text-white cursor-pointer disabled:opacity-20 disabled:cursor-not-allowed leading-none"
                  title="Move down"
                  aria-label="Move card down"
                >
                  <svg class="w-3 h-3" viewBox="0 0 12 10" fill="currentColor">
                    <polygon points="1,1 11,1 6,9" />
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
