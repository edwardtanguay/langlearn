<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { ArrowLeftIcon, ArrowPathIcon } from '@heroicons/vue/24/outline'
import { languageColors, getLanguageColor } from '~/utils/languageColors'
import type { EditModalFlashcard, EditModalTag } from '~/components/FlashcardEditModal.vue'

useHead({
  title: 'LangLearn - Pronunciation Practice',
  meta: [
    { name: 'description', content: 'Practice phrase pronunciation with interactive reveal and independent status tracking.' }
  ]
})

const route = useRoute()
const router = useRouter()

type FilterMode = 'all' | 'new' | 'unlearned'

interface Tag {
  id: string
  abbreviation: string
}

interface Flashcard {
  id: string
  front: string
  back: string
  frontLanguage: string
  backLanguage: string
  pronunciation?: string | null
  status: string
  pronunciationStatus?: string
  pronunciationTimesTaken?: number
  lastPronunciationActedAt?: number
  rank: number
  createdAt?: string | Date | null
  tags?: { tag: Tag }[]
}

const STORAGE_KEY_LANG = 'pronunciation-practice-lang'
const STORAGE_KEY_MODE = 'pronunciation-practice-mode'

const STANDARD_LANGUAGE_ORDER = ['fr', 'es', 'de', 'nl', 'it']

const languageDisplayNames: Record<string, string> = {
  fr: 'French',
  es: 'Spanish',
  de: 'German',
  nl: 'Dutch',
  it: 'Italian',
  en: 'English',
  pl: 'Polish',
  ru: 'Russian',
  el: 'Greek',
  is: 'Icelandic',
  da: 'Danish'
}

const filterModes: { value: FilterMode; label: string; title: string }[] = [
  { value: 'all', label: 'all', title: 'All non-deleted cards (learned + unlearned)' },
  { value: 'new', label: 'new', title: 'Never tested' },
  { value: 'unlearned', label: 'unlearned', title: 'Tested, not yet learned' }
]

function getLanguageName(code: string): string {
  const lower = code.toLowerCase()
  return languageDisplayNames[lower] || code.toUpperCase()
}

const isLoading = ref(true)
const isStatsLoading = ref(true)
let statsLoadTimer: ReturnType<typeof setTimeout> | null = null

function clearStatsLoading() {
  if (statsLoadTimer) clearTimeout(statsLoadTimer)
  statsLoadTimer = setTimeout(() => {
    isStatsLoading.value = false
  }, 250)
}

function triggerStatsLoading() {
  isStatsLoading.value = true
  clearStatsLoading()
}

const allCards = ref<Flashcard[]>([])
const allTags = ref<EditModalTag[]>([])
const activeEditCard = ref<Flashcard | null>(null)

async function fetchAllTags() {
  try {
    const res = await $fetch<EditModalTag[]>('/api/tags')
    allTags.value = res || []
  } catch {
    // Ignore tag load errors
  }
}

function openEditModal() {
  if (!currentCard.value) return
  activeEditCard.value = currentCard.value
  if (allTags.value.length === 0) {
    fetchAllTags()
  }
}

function closeEditModal() {
  activeEditCard.value = null
}

function handleEditCardUpdated(updated: EditModalFlashcard) {
  const idx = allCards.value.findIndex(c => c.id === updated.id)
  if (idx !== -1) {
    allCards.value[idx] = { ...allCards.value[idx]!, ...(updated as Partial<Flashcard>) }
  }
}

function handleEditCardDeleted(cardId: string) {
  allCards.value = allCards.value.filter(c => c.id !== cardId)
  activeEditCard.value = null
}
const practiceQueue = ref<Flashcard[]>([])
const selectedLang = ref<string>('')
const selectedMode = ref<FilterMode>('all')

const isRevealed = ref(false)
const showSourceText = ref(false)

function togglePhraseTranslation() {
  if (typeof window !== 'undefined') {
    const selection = window.getSelection()?.toString().trim()
    if (selection && selection.length > 0) {
      return
    }
  }
  showSourceText.value = !showSourceText.value
}

function cardMatchesMode(card: Flashcard, mode: FilterMode): boolean {
  if (card.status === 'DELETED') return false
  const isLearned = card.pronunciationStatus === 'LEARNED'
  const timesTaken = card.pronunciationTimesTaken ?? 0
  if (mode === 'all') return true
  if (mode === 'new') return timesTaken === 0 && !isLearned
  // mode === 'unlearned'
  return timesTaken >= 1 && !isLearned
}

// Languages present in user's non-deleted valid pronunciation cards, in standard target language order
const availableLanguages = computed<string[]>(() => {
  const langSet = new Set<string>()
  for (const c of allCards.value) {
    if (c.status === 'DELETED') continue
    const code = (c.backLanguage || '').toLowerCase()
    if (code) langSet.add(code)
  }
  const langs = Array.from(langSet)
  langs.sort((a, b) => {
    const idxA = STANDARD_LANGUAGE_ORDER.indexOf(a)
    const idxB = STANDARD_LANGUAGE_ORDER.indexOf(b)
    if (idxA !== -1 && idxB !== -1) return idxA - idxB
    if (idxA !== -1) return -1
    if (idxB !== -1) return 1
    return a.localeCompare(b)
  })
  return langs
})

// Live counts per language for the currently selected mode
const languageCounts = computed<Record<string, number>>(() => {
  const counts: Record<string, number> = {}
  for (const lang of availableLanguages.value) {
    counts[lang] = 0
  }
  for (const c of allCards.value) {
    if (!cardMatchesMode(c, selectedMode.value)) continue
    const code = (c.backLanguage || '').toLowerCase()
    if (code) {
      counts[code] = (counts[code] ?? 0) + 1
    }
  }
  return counts
})

const selectedLangAllCount = computed(() => {
  if (!selectedLang.value) return 0
  return allCards.value.filter(
    c => c.status !== 'DELETED' && (c.backLanguage || '').toLowerCase() === selectedLang.value
  ).length
})

function buildQueueForSelection(prioritizeCardId?: string | null) {
  const lang = selectedLang.value
  const mode = selectedMode.value
  const matching = allCards.value.filter(
    c => (c.backLanguage || '').toLowerCase() === lang && cardMatchesMode(c, mode)
  )

  const newCards = matching.filter(c => (c.pronunciationTimesTaken ?? 0) === 0 && c.pronunciationStatus !== 'LEARNED')
  const testingCards = matching.filter(c => (c.pronunciationTimesTaken ?? 0) >= 1 && c.pronunciationStatus !== 'LEARNED')
  const learnedCards = matching.filter(c => c.pronunciationStatus === 'LEARNED')

  newCards.sort((a, b) => (b.rank ?? 2.5) - (a.rank ?? 2.5))
  testingCards.sort((a, b) => {
    const lastA = a.lastPronunciationActedAt ?? 0
    const lastB = b.lastPronunciationActedAt ?? 0
    if (lastA !== lastB) return lastA - lastB
    return (b.rank ?? 2.5) - (a.rank ?? 2.5)
  })
  learnedCards.sort((a, b) => (b.rank ?? 2.5) - (a.rank ?? 2.5))

  const ordered = [...newCards, ...testingCards, ...learnedCards]

  if (prioritizeCardId) {
    const foundIdx = ordered.findIndex(c => c.id === prioritizeCardId)
    if (foundIdx !== -1) {
      const [target] = ordered.splice(foundIdx, 1)
      if (target) ordered.unshift(target)
    }
  }

  practiceQueue.value = ordered
  isRevealed.value = false
  showSourceText.value = false
}

function selectLanguage(lang: string) {
  if (selectedLang.value === lang) return
  selectedLang.value = lang
  if (import.meta.client) {
    try {
      localStorage.setItem(STORAGE_KEY_LANG, lang)
    } catch {}
  }
  triggerStatsLoading()
  buildQueueForSelection()
}

function selectMode(mode: FilterMode) {
  if (selectedMode.value === mode) return
  selectedMode.value = mode
  if (import.meta.client) {
    try {
      localStorage.setItem(STORAGE_KEY_MODE, mode)
    } catch {}
  }
  triggerStatsLoading()
  buildQueueForSelection()
}

const currentCard = computed(() => {
  if (practiceQueue.value.length === 0) return null
  return practiceQueue.value[0] || null
})

const sliderValue = ref(2.5)
let rankDebounceTimer: ReturnType<typeof setTimeout> | null = null

watch(currentCard, (card) => {
  if (card) {
    sliderValue.value = card.rank ?? 2.5
  }
}, { immediate: true })

function debouncedSaveRank() {
  if (rankDebounceTimer) clearTimeout(rankDebounceTimer)
  rankDebounceTimer = setTimeout(async () => {
    if (!currentCard.value) return
    const card = currentCard.value
    const originalRank = card.rank
    const newRank = parseFloat(sliderValue.value.toFixed(5))
    card.rank = newRank
    try {
      await $fetch(`/api/flashcards/${card.id}/rank`, {
        method: 'PATCH',
        body: { rank: newRank }
      })
    } catch (err) {
      console.error('Failed to save rank:', err)
      card.rank = originalRank
      if (currentCard.value?.id === card.id) {
        sliderValue.value = originalRank
      }
    }
  }, 700)
}

function stripAsterisks(text: string): string {
  return text ? text.replace(/\*/g, '') : ''
}

function formatImportDate(dateStr?: string | Date | null): string {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return ''

  const now = new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const dStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const diffDays = Math.round((todayStart - dStart) / (1000 * 60 * 60 * 24))

  if (diffDays <= 0) {
    return 'imported today'
  }
  if (diffDays === 1) {
    return 'imported yesterday'
  }
  if (diffDays <= 7) {
    return `imported ${diffDays} days ago`
  }

  const isCurrentYear = d.getFullYear() === now.getFullYear()
  const dateFormatted = d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(isCurrentYear ? {} : { year: 'numeric' })
  })
  return `imported ${dateFormatted}`
}

function cardStatusLabel(card: Flashcard | null): string {
  if (!card) return ''
  const st = card.status?.toLowerCase() || ''
  if (st === 'learned') return 'LEARNED'
  if (st === 'learning') return 'CURRENTLY TESTING'
  if (st === 'untested') return 'UNTESTED'
  if (st === 'parked') return 'PARKED'
  return st.toUpperCase()
}

const loadData = async () => {
  isLoading.value = true
  isStatsLoading.value = true
  try {
    const data = await $fetch<{ cards: Flashcard[] }>('/api/activities/pronunciation')
    if (data) {
      allCards.value = (data.cards || []).filter(c => c.status !== 'DELETED')

      // Restore persisted preferences from localStorage
      let savedMode: FilterMode | null = null
      let savedLang: string | null = null
      if (import.meta.client) {
        try {
          const m = localStorage.getItem(STORAGE_KEY_MODE)
          if (m === 'all' || m === 'new' || m === 'unlearned') {
            savedMode = m
          }
          const l = localStorage.getItem(STORAGE_KEY_LANG)
          if (l) savedLang = l.toLowerCase()
        } catch {}
      }

      if (savedMode) {
        selectedMode.value = savedMode
      }

      const langs = availableLanguages.value
      if (savedLang && langs.includes(savedLang)) {
        selectedLang.value = savedLang
      } else if (langs.length > 0 && !langs.includes(selectedLang.value)) {
        selectedLang.value = langs[0]!
      }

      // Handle deep link ?cardId=... (e.g. returning from edit flashcard)
      const targetCardId = (route.query.cardId as string) || null
      if (targetCardId) {
        const target = allCards.value.find(c => c.id === targetCardId)
        if (target) {
          const targetLang = (target.backLanguage || '').toLowerCase()
          if (targetLang && langs.includes(targetLang)) {
            selectedLang.value = targetLang
          }
          if (!cardMatchesMode(target, selectedMode.value)) {
            selectedMode.value = 'all'
          }
        }
        router.replace({ query: { ...route.query, cardId: undefined } })
      }

      buildQueueForSelection(targetCardId)
    }
  } catch (err) {
    console.error('Failed to load pronunciation practice data:', err)
  } finally {
    isLoading.value = false
    clearStatsLoading()
  }
}

onMounted(() => {
  loadData()
})

onUnmounted(() => {
  if (statsLoadTimer) clearTimeout(statsLoadTimer)
  if (rankDebounceTimer) clearTimeout(rankDebounceTimer)
})

const revealPronunciation = () => {
  if (showSourceText.value) return
  isRevealed.value = true
}

const togglePronunciationReveal = () => {
  if (typeof window !== 'undefined') {
    const selection = window.getSelection()?.toString().trim()
    if (selection && selection.length > 0) {
      return
    }
  }
  isRevealed.value = !isRevealed.value
}

const openThreeExamples = (card: Flashcard, event: MouseEvent) => {
  event.stopPropagation()
  const cleanBack = stripAsterisks(card.back).trim()
  const targetName = getLanguageName(card.backLanguage || 'fr').toLowerCase()
  const sourceName = getLanguageName(card.frontLanguage || 'en').toLowerCase()
  const query = `create 3 examples in ${targetName} with "${cleanBack}", give translation in ${sourceName}, but all explanations and meta-language is in ${targetName}`
  const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`
  window.open(url, '_blank')
}

const openTranslateAudio = (card: Flashcard, event: MouseEvent) => {
  event.stopPropagation()
  const cleanBack = stripAsterisks(card.back)
  const url = `https://translate.google.com/?sl=${card.backLanguage || 'auto'}&tl=${card.frontLanguage || 'en'}&text=${encodeURIComponent(cleanBack)}&op=translate`
  window.open(url, '_blank')
}

const handleAction = (action: 'LEARNED' | 'KEEP_TAKING') => {
  if (!currentCard.value) return

  const card = currentCard.value
  const cardId = card.id
  const prevStatus = card.pronunciationStatus
  const prevTimesTaken = card.pronunciationTimesTaken
  const prevLastActedAt = card.lastPronunciationActedAt
  const prevQueue = [...practiceQueue.value]

  // Optimistic update on card (updates live counts immediately via reactivity)
  card.pronunciationStatus = action === 'LEARNED' ? 'LEARNED' : 'LEARNING'
  card.pronunciationTimesTaken = (card.pronunciationTimesTaken ?? 0) + 1
  card.lastPronunciationActedAt = Date.now()

  // Advance queue immediately
  const [actedCard] = practiceQueue.value.splice(0, 1)
  if (actedCard && cardMatchesMode(actedCard, selectedMode.value)) {
    // Still belongs in the active mode (e.g. 'all', or 'unlearned' with KEEP_TAKING): rotate to back
    practiceQueue.value.push(actedCard)
  }

  isRevealed.value = false
  showSourceText.value = false

  // Persist to server in background; revert on error
  $fetch('/api/activities/pronunciation-action', {
    method: 'POST',
    body: { cardId, action }
  }).catch((err) => {
    console.error('Failed to submit pronunciation action:', err)
    card.pronunciationStatus = prevStatus
    card.pronunciationTimesTaken = prevTimesTaken
    card.lastPronunciationActedAt = prevLastActedAt
    practiceQueue.value = prevQueue
  })
}
</script>

<template>
  <div class="max-w-2xl mx-auto px-4 py-5 sm:py-6 space-y-3.5">
    <!-- Back to Activities Link -->
    <div class="flex items-center justify-between">
      <NuxtLink
        to="/activities"
        class="inline-flex items-center gap-1.5 text-xs font-semibold !text-gray-300 dark:!text-gray-300 hover:!text-gray-900 dark:hover:!text-white opacity-50 hover:opacity-100 transition-all"
      >
        <ArrowLeftIcon class="w-4 h-4" />
        <span>Back to activities</span>
      </NuxtLink>

      <span class="text-xs font-mono text-gray-400 dark:text-gray-500">
        Pronunciation Practice
      </span>
    </div>

    <!-- Language Selector Buttons + Three-Way Mode Switch (all / new / unlearned) -->
    <div v-if="!isLoading && availableLanguages.length > 0" class="flex flex-col gap-2.5">
      <!-- One row of language buttons showing live count for selected mode -->
      <div class="flex flex-nowrap items-center gap-2 overflow-x-auto py-1">
        <button
          v-for="lang in availableLanguages"
          :key="lang"
          type="button"
          @click="selectLanguage(lang)"
          class="px-3 py-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer border inline-flex items-center gap-1.5 select-none shrink-0 whitespace-nowrap"
          :class="selectedLang === lang ? 'opacity-100' : 'opacity-80 hover:opacity-100'"
          :style="selectedLang === lang ? {
            backgroundColor: `color-mix(in srgb, ${getLanguageColor(lang)} 18%, #111827)`,
            borderColor: getLanguageColor(lang),
            color: getLanguageColor(lang),
            boxShadow: `0 0 0 2px color-mix(in srgb, ${getLanguageColor(lang)} 55%, transparent), 0 0 12px color-mix(in srgb, ${getLanguageColor(lang)} 30%, transparent)`
          } : {
            backgroundColor: `color-mix(in srgb, ${getLanguageColor(lang)} 10%, #111827)`,
            borderColor: `color-mix(in srgb, ${getLanguageColor(lang)} 45%, transparent)`,
            color: getLanguageColor(lang)
          }"
        >
          <span>{{ getLanguageName(lang) }}</span>
          <span class="font-mono text-[11px] sm:text-xs opacity-90">
            (<span class="relative inline-flex items-center justify-center tabular-nums">
              <span :class="isStatsLoading ? 'invisible' : 'transition-opacity duration-300 opacity-100'">{{ languageCounts[lang] ?? '00' }}</span>
              <span
                v-if="isStatsLoading"
                aria-hidden="true"
                class="absolute inset-0 rounded bg-current/25 animate-pulse"
              />
            </span>)
          </span>
        </button>
      </div>

      <!-- Three-way switch directly underneath: all / new / unlearned -->
      <div
        class="inline-flex items-center self-start rounded-xl bg-gray-100 dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-0.5 shrink-0 select-none"
        role="group"
        aria-label="Card filter mode"
      >
        <button
          v-for="m in filterModes"
          :key="m.value"
          type="button"
          @click="selectMode(m.value)"
          :title="m.title"
          class="px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer"
          :class="selectedMode === m.value
            ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 shadow-xs'
            : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'"
        >
          {{ m.label }}
        </button>
      </div>
    </div>

    <!-- Loading State -->
    <div v-if="isLoading" class="py-24 flex flex-col items-center justify-center space-y-3">
      <div class="w-8 h-8 border-4 border-gray-400 border-t-transparent rounded-full animate-spin"></div>
      <p class="text-xs text-gray-400 font-mono">Loading pronunciation practice…</p>
    </div>

    <!-- Completed / Empty State -->
    <div
      v-else-if="practiceQueue.length === 0"
      class="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-3xl p-8 text-center shadow-lg space-y-4"
    >
      <div class="w-14 h-14 mx-auto rounded-2xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 flex items-center justify-center text-3xl shadow-inner">
        🎉
      </div>
      <div class="space-y-1">
        <h2 class="text-xl font-bold text-gray-900 dark:text-white">
          <template v-if="availableLanguages.length === 0">
            No Pronunciation Cards
          </template>
          <template v-else-if="selectedMode === 'new'">
            No New {{ getLanguageName(selectedLang) }} Cards Left!
          </template>
          <template v-else-if="selectedMode === 'unlearned'">
            No Unlearned {{ getLanguageName(selectedLang) }} Cards!
          </template>
          <template v-else>
            All Pronunciations Practiced!
          </template>
        </h2>
        <p class="text-xs sm:text-sm text-gray-500 dark:text-gray-400 max-w-sm mx-auto">
          <template v-if="availableLanguages.length === 0">
            Add pronunciation hints to your flashcards to practice them here.
          </template>
          <template v-else-if="selectedMode !== 'all' && selectedLangAllCount > 0">
            Switch to another filter mode or language to keep practicing.
          </template>
          <template v-else>
            You've completed your current pronunciation cards. You can refresh to review them again.
          </template>
        </p>
      </div>
      <div class="pt-2 flex items-center justify-center gap-2">
        <button
          v-if="selectedMode !== 'all' && selectedLangAllCount > 0"
          type="button"
          @click="selectMode('all')"
          class="px-5 py-2.5 bg-gray-900 dark:bg-white text-white dark:text-gray-900 font-semibold rounded-xl text-xs shadow-md transition-all inline-flex items-center gap-2 cursor-pointer hover:opacity-90"
        >
          <span>Show All ({{ selectedLangAllCount }})</span>
        </button>
        <button
          type="button"
          @click="loadData()"
          class="px-5 py-2.5 bg-gray-200 dark:bg-gray-800 hover:bg-gray-300 dark:hover:bg-gray-700 text-gray-900 dark:text-white font-semibold rounded-xl text-xs shadow-xs transition-all inline-flex items-center gap-2 cursor-pointer"
        >
          <ArrowPathIcon class="w-4 h-4" />
          <span>Refresh</span>
        </button>
      </div>
    </div>

    <!-- Active Practice Card -->
    <div v-else-if="currentCard" class="space-y-4">
      <div
        class="relative min-h-[260px] rounded-3xl p-6 sm:p-8 flex flex-col justify-between items-center text-center transition-colors duration-300 border-4 shadow-xl"
        :style="{
          borderColor: languageColors[currentCard.backLanguage] || '#60a5fa',
          backgroundColor: `color-mix(in srgb, ${languageColors[currentCard.backLanguage] || '#60a5fa'} 25%, #111827)`
        }"
      >
        <!-- Language Badge (Top Left) -->
        <div class="w-full flex items-center justify-between select-none">
          <span
            class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider text-white shadow-xs"
            :style="{ backgroundColor: languageColors[currentCard.backLanguage] || '#60a5fa' }"
          >
            {{ currentCard.backLanguage?.toUpperCase() || 'FR' }}
          </span>

          <!-- Status indication of this pronunciation -->
          <span 
            class="text-[11px] font-mono tracking-wider uppercase font-bold"
            :class="currentCard.pronunciationStatus === 'LEARNED' ? 'text-emerald-400' : (currentCard.pronunciationTimesTaken ?? 0) > 0 ? 'text-sky-400' : 'text-amber-300'"
          >
            {{ currentCard.pronunciationStatus === 'LEARNED' ? 'Learned' : (currentCard.pronunciationTimesTaken ?? 0) > 0 ? 'Testing' : 'New' }}
          </span>
        </div>

        <!-- Target Phrase (Click to toggle French/English, selectable) -->
        <div class="my-auto py-3 min-h-[64px] flex items-center justify-center">
          <div
            @click="togglePhraseTranslation"
            class="tracking-tight leading-tight cursor-pointer select-text text-center px-4 py-1"
            :class="showSourceText ? 'text-2xl sm:text-3xl font-semibold text-gray-300/90 italic' : 'text-2xl sm:text-3xl font-bold text-white'"
            :title="showSourceText ? 'Click to show target phrase' : 'Click to show translation'"
          >
            {{ showSourceText ? stripAsterisks(currentCard.front) : stripAsterisks(currentCard.back) }}
          </div>
        </div>

        <!-- Reveal / Pronunciation Area (Positioned halfway between phrase and bottom of card) -->
        <div class="w-full mb-7 min-h-[56px] flex items-center justify-center">
          <!-- Unrevealed Button -->
          <button
            v-if="!isRevealed"
            :disabled="showSourceText"
            @click="revealPronunciation"
            class="w-full max-w-xs mx-auto h-11 px-4 rounded-xl border font-semibold text-xs tracking-wider uppercase transition-all shadow-xs flex items-center justify-center"
            :class="showSourceText 
              ? 'opacity-30 cursor-not-allowed bg-white/5 border-white/10 text-white/40 select-none' 
              : 'bg-white/10 hover:bg-white/20 active:bg-white/25 border-white/20 text-white cursor-pointer'"
            :title="showSourceText ? 'Switch back to target language to reveal pronunciation' : 'Reveal Pronunciation'"
          >
            <span>Reveal Pronunciation</span>
          </button>

          <!-- Revealed Pronunciation -->
          <div
            v-else
            @click="togglePronunciationReveal"
            title="Click to hide pronunciation"
            class="w-full max-w-md mx-auto min-h-[56px] py-2 px-5 rounded-2xl bg-black/50 border border-white/20 backdrop-blur-xs flex items-center justify-center shadow-lg cursor-pointer select-text"
          >
            <div 
              class="tracking-wide select-text"
              :class="(currentCard.pronunciation?.length ?? 0) > 20 ? 'text-base sm:text-xl md:text-2xl' : 'text-xl sm:text-2xl md:text-3xl'"
              style="font-family: 'Courier New', Courier, monospace"
            >
              <template v-if="(currentCard.pronunciation?.length ?? 0) > 20">
                <span class="text-yellow-300 font-extrabold" v-html="formatPronunciationHtml(currentCard.pronunciation)"></span>
              </template>
              <template v-else>
                <span class="text-yellow-300/40 font-normal">[ </span><span class="text-yellow-300 font-extrabold" v-html="formatPronunciationHtml(currentCard.pronunciation)"></span><span class="text-yellow-300/40 font-normal"> ]</span>
              </template>
            </div>
          </div>
        </div>

        <!-- Edit Flashcard (Lower Left, visible after reveal) -->
        <button
          v-if="isRevealed"
          type="button"
          @click.stop="openEditModal"
          class="absolute bottom-3 left-4 flex items-center gap-1.5 text-[10px] uppercase font-bold tracking-wider transition-all z-20 cursor-pointer select-none bg-transparent border-0 p-1.5 rounded-lg text-white hover:text-white/80 hover:bg-white/10"
          title="Edit flashcard"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/>
          </svg>
          <span>edit flashcard</span>
        </button>

        <!-- 3 Examples Link (Lower Middle, visible after reveal) -->
        <button
          v-if="isRevealed"
          type="button"
          @click="openThreeExamples(currentCard, $event)"
          class="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 text-[10px] uppercase font-bold tracking-wider transition-all z-20 cursor-pointer select-none bg-transparent border-0 p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10"
          title="Look up 3 examples in target language on Google"
        >
          <span>3 examples</span>
        </button>

        <!-- Audio Button (Lower Right, visible after reveal) -->
        <button
          v-if="isRevealed"
          @click="openTranslateAudio(currentCard, $event)"
          class="absolute bottom-3 right-4 flex items-center gap-1.5 text-[10px] uppercase font-bold tracking-wider transition-all z-20 cursor-pointer select-none bg-transparent border-0 p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10"
          title="Audio on Google Translate"
        >
          <span>Audio</span>
          <svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none">
            <rect x="7.5" y="7.5" width="13" height="13" rx="2.5" fill="#ffffff" />
            <path d="M12.5 13.5h4.5m-2.25-1.5v4" stroke="#94a3b8" stroke-width="1.2" stroke-linecap="round" />
            <rect x="3.5" y="3.5" width="13" height="13" rx="2.5" fill="#1a73e8" />
            <path d="M12.5 9.5H9.5V11H11.2C10.9 11.9 10.2 12.5 9.5 12.5C8.4 12.5 7.5 11.6 7.5 10.5C7.5 9.4 8.4 8.5 9.5 8.5C10 8.5 10.5 8.7 10.8 9L11.8 8C11.2 7.4 10.4 7 9.5 7C7.6 7 6 8.6 6 10.5C6 12.4 7.6 14 9.5 14C11.4 14 12.7 12.6 12.7 10.6C12.7 10.2 12.6 9.8 12.5 9.5Z" fill="#ffffff" />
          </svg>
        </button>
      </div>

      <!-- Nuanced info outside bottom of card: import date (left) and status (right) -->
      <div class="w-full flex items-center justify-between px-3 -mt-2 text-[11px] text-gray-400/80 dark:text-gray-500 font-medium select-none">
        <span class="tracking-wider uppercase">{{ formatImportDate(currentCard.createdAt) }}</span>
        <span class="tracking-wider uppercase">{{ cardStatusLabel(currentCard) }}</span>
      </div>

      <!-- Rank Slider (Visible upon reveal) -->
      <div v-if="isRevealed">
        <FlashcardRankSlider v-model="sliderValue" @save-rank="debouncedSaveRank" />
      </div>

      <!-- Action Buttons [Learned] and [Keep Testing] (Visible immediately upon reveal) -->
      <div v-if="isRevealed" class="grid grid-cols-2 gap-3 pt-1">
        <!-- Learned Button (Left, Green) -->
        <button
          @click="handleAction('LEARNED')"
          class="py-3 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold text-sm shadow-md transition-all flex items-center justify-center cursor-pointer"
        >
          <span>Learned</span>
        </button>

        <!-- Keep Testing Button (Right, Blue) -->
        <button
          @click="handleAction('KEEP_TAKING')"
          class="py-3 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-bold text-sm shadow-md transition-all flex items-center justify-center cursor-pointer"
        >
          <span>Keep Testing</span>
        </button>
      </div>
    </div>

    <FlashcardEditModal
      :card="activeEditCard"
      :all-tags="allTags"
      @close="closeEditModal"
      @card-updated="handleEditCardUpdated"
      @card-parked="handleEditCardUpdated"
      @card-deleted="handleEditCardDeleted"
      @tags-changed="fetchAllTags"
    />
  </div>
</template>

<style scoped>
</style>
