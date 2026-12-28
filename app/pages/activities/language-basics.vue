<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import rawBasicsData from '../../../data-parsed/basics.json'

interface BasicItem {
  id: string
  en: string
  fr: string
  es: string
  it: string
  nl: string
}

interface CategoryVideo {
  url: string
  title: string
  titles?: Record<string, string>
}

interface BasicCategory {
  id: string
  title: string
  titles?: Record<string, string>
  items: BasicItem[]
  videos?: Record<string, CategoryVideo[]>
}

const languages = [
  { code: 'fr', label: 'FR' },
  { code: 'es', label: 'ES' },
  { code: 'it', label: 'IT' },
  { code: 'nl', label: 'NL' }
] as const

type LangCode = typeof languages[number]['code']

import { languageColors } from '~/utils/languageColors'
import { getAllowedLanguages } from '~/utils/allowedLanguages'

const languageNames: Record<string, string> = {
  fr: 'french',
  es: 'spanish',
  it: 'italian',
  nl: 'dutch',
}

useHead({
  title: 'LangLearn - Language Basics',
  meta: [
    { name: 'description', content: 'Practice core vocabulary across French, Spanish, Italian, and Dutch.' }
  ]
})

const categories = rawBasicsData as BasicCategory[]
const { loggedIn } = useCurrentUser()
const allowedLangSet = ref<Set<string> | null>(null)
const visibleLanguages = computed(() => {
  if (!allowedLangSet.value) return languages
  const filtered = languages.filter(l => allowedLangSet.value!.has(l.code))
  return filtered.length > 0 ? filtered : languages
})
const selectedLang = ref<LangCode>('fr')
const searchQuery = ref('')
const showResetConfirm = ref(false)
const resetCategoryConfirmId = ref<string | null>(null)

// Accordion open category (single-open structure; initial state is all closed)
const openCategoryId = ref<string | null>(null)
const isTopCollapsed = ref(true)

function getCategoryTitle(cat: BasicCategory): string {
  if (cat.titles && (cat.titles as any)[selectedLang.value]) {
    return (cat.titles as any)[selectedLang.value]
  }
  return cat.title
}

// Current language color
const currentColor = computed(() => languageColors[selectedLang.value] || '#333388')

// Brighter color for percentage text and progress bar
const brightColor = computed(() => {
  if (selectedLang.value === 'es') {
    return '#f43f5e'
  }
  const base = currentColor.value
  if (selectedLang.value === 'fr' || selectedLang.value === 'it') {
    return `color-mix(in srgb, ${base} 70%, white)`
  }
  return base
})

// Button-specific colors
const buttonColors: Record<string, string> = {
  fr: '#3b82f6',
  es: '#e11d48',
  it: '#2d8a2d',
  nl: '#d97706',
}
const currentButtonColor = computed(() => buttonColors[selectedLang.value] || '#5566bb')

// Set of item IDs currently learned for the current language
const revealedSet = ref<Set<string>>(new Set())

// Word pill learning & unlearning states
const activeLearningWords = ref<Set<string>>(new Set())

// Learned word pills clicked again: showing translation + '✕' unlearn button
const activeUnlearnWords = ref<Set<string>>(new Set())

// Stats loading state: blurs all numeric progress values until data is ready
const isStatsLoading = ref(true)
let statsLoadTimer: ReturnType<typeof setTimeout> | null = null

function clearStatsLoading() {
  if (statsLoadTimer) clearTimeout(statsLoadTimer)
  statsLoadTimer = setTimeout(() => {
    isStatsLoading.value = false
  }, 250)
}

const searchInputRef = ref<HTMLInputElement | null>(null)

// Sticky header scroll state
const isScrolled = ref(false)

// Temporary toggles during search mode (does not affect saved progress or counts)
const searchTemporaryToggles = ref<Map<string, boolean>>(new Map())

// Backward-compatibility: normalize numbers IDs
function normalizeWordId(id: string): string {
  if (id.startsWith('numbers-1-100-')) {
    return id.replace('numbers-1-100-', 'numbers-')
  }
  return id
}

// Pronunciation Tips Map per language: langCode -> (itemId -> pronunciation string)
const allPronunciationsMap = ref<Record<LangCode, Map<string, string>>>({
  fr: new Map(),
  es: new Map(),
  it: new Map(),
  nl: new Map()
})

// Current language pronunciation tips map
const pronunciationMap = computed(() => {
  return allPronunciationsMap.value[selectedLang.value] || new Map()
})

function getPronunciation(itemId: string, langCode: LangCode): string {
  const normId = normalizeWordId(itemId)
  return allPronunciationsMap.value[langCode]?.get(normId) || ''
}

// Pronunciation Modal State
const showPronunciationModal = ref(false)
const activePronunciationItem = ref<BasicItem | null>(null)
const activePronunciationLang = ref<LangCode>('fr')
const pronunciationInput = ref('')
const pronunciationInputRef = ref<HTMLInputElement | null>(null)

// Multilingual Comparison Modal ("C" icon)
const showCrossLanguageModal = ref(false)
const activeCrossLanguageItem = ref<BasicItem | null>(null)

// All vocabulary words in order across all categories
const allBasicsItems = computed<BasicItem[]>(() => {
  return categories.flatMap(c => c.items)
})

function prevCrossLanguageWord() {
  if (!activeCrossLanguageItem.value || allBasicsItems.value.length === 0) return
  const idx = allBasicsItems.value.findIndex(i => i.id === activeCrossLanguageItem.value?.id)
  const prevIdx = (idx - 1 + allBasicsItems.value.length) % allBasicsItems.value.length
  const item = allBasicsItems.value[prevIdx]
  if (item) {
    activeCrossLanguageItem.value = item
  }
}

function nextCrossLanguageWord() {
  if (!activeCrossLanguageItem.value || allBasicsItems.value.length === 0) return
  const idx = allBasicsItems.value.findIndex(i => i.id === activeCrossLanguageItem.value?.id)
  const nextIdx = (idx + 1) % allBasicsItems.value.length
  const item = allBasicsItems.value[nextIdx]
  if (item) {
    activeCrossLanguageItem.value = item
  }
}

function handleKeyDown(e: KeyboardEvent) {
  if (showPronunciationModal.value) {
    if (e.key === 'Escape') {
      showPronunciationModal.value = false
    }
    return
  }

  if (showCrossLanguageModal.value) {
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      prevCrossLanguageWord()
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      nextCrossLanguageWord()
    } else if (e.key === 'Escape') {
      showCrossLanguageModal.value = false
      showRankModal.value = false
    }
  }
}

// View modes: 'categories' | 'pronunciation' | 'ranked' | 'unlearned'
const currentViewMode = ref<'categories' | 'pronunciation' | 'ranked' | 'unlearned'>('categories')
const isTestPronunciationMode = computed({
  get: () => currentViewMode.value === 'pronunciation',
  set: (val: boolean) => { currentViewMode.value = val ? 'pronunciation' : 'categories' }
})
const isTestRankedMode = computed(() => currentViewMode.value === 'ranked')
const isTestUnlearnedMode = computed(() => currentViewMode.value === 'unlearned')
const testPronunciationRevealed = ref<Set<string>>(new Set())

// Rank State & Baselines
const allRanksMap = ref<Map<string, number>>(new Map())
const showRankModal = ref(false)
const activeRankItem = ref<BasicItem | null>(null)
const rankSliderValue = ref<number>(2.5)

const wordFrequencyBaselines: Record<string, number> = {
  // Body: head ~3.0
  'head': 3.0, 'eye': 3.0, 'hand': 3.0, 'face': 2.9, 'mouth': 2.9, 'arm': 2.8, 'leg': 2.8, 'foot/feet': 2.8, 'ear': 2.8, 'nose': 2.8,
  // Essentials & Greetings ~3.0
  'hello': 3.0, 'goodbye': 3.0, 'please': 3.0, 'thank you': 3.0, 'yes': 3.0, 'no': 3.0,
  // Question words ~3.0
  'what': 3.0, 'where': 3.0, 'when': 3.0, 'who': 3.0, 'why': 3.0, 'how': 3.0,
  // Numbers ~2.8 - 3.0
  'zero': 3.0, 'one': 3.0, 'two': 3.0, 'three': 3.0, 'four': 3.0, 'five': 3.0, 'six': 3.0, 'seven': 3.0, 'eight': 3.0, 'nine': 3.0, 'ten': 3.0,
  // Common food & drink
  'water': 3.0, 'bread': 2.9, 'coffee': 2.9, 'tea': 2.8, 'food': 2.9,
  // Animals: tiger ~2.0, lion ~2.1, elephant ~2.0
  'tiger': 2.0, 'lion': 2.1, 'elephant': 2.0, 'monkey': 2.1, 'horse': 2.4, 'fish': 2.6, 'dog': 2.8, 'cat': 2.7, 'bird': 2.6, 'rabbit': 2.3,
  // Time & basics
  'today': 3.0, 'tomorrow': 2.9, 'yesterday': 2.9, 'now': 3.0, 'good': 3.0, 'bad': 2.9, 'big': 2.9, 'small': 2.9
}

function getDefaultWordRank(item: BasicItem): number {
  const enKey = item.en.toLowerCase().trim()
  if (wordFrequencyBaselines[enKey] !== undefined) {
    return wordFrequencyBaselines[enKey]!
  }
  const catId = getCategoryId(item.id)
  if (['greetings', 'question-words'].includes(catId)) return 2.9
  if (['numbers', 'weekdays', 'time-expressions', 'body'].includes(catId)) return 2.8
  if (['food-and-drink', 'family', 'house', 'colors'].includes(catId)) return 2.6
  if (['adjectives', 'routines', 'places', 'transport'].includes(catId)) return 2.5
  if (['animals', 'sports', 'hobbies', 'countries'].includes(catId)) return 2.2
  return 2.5
}

function getWordRank(itemId: string, item?: BasicItem): number {
  const normId = normalizeWordId(itemId)
  if (allRanksMap.value.has(normId)) {
    return allRanksMap.value.get(normId)!
  }
  if (item) {
    return getDefaultWordRank(item)
  }
  const found = categories.flatMap(c => c.items).find(i => normalizeWordId(i.id) === normId)
  return found ? getDefaultWordRank(found) : 2.5
}

function openRankModal(item: BasicItem, event: Event) {
  event.stopPropagation()
  activeRankItem.value = item
  rankSliderValue.value = getWordRank(item.id, item)
  showRankModal.value = true
}

async function saveWordRank() {
  if (!activeRankItem.value) return
  const item = activeRankItem.value
  const normId = normalizeWordId(item.id)
  const val = Number(rankSliderValue.value.toFixed(1))
  allRanksMap.value.set(normId, val)
  allRanksMap.value = new Map(allRanksMap.value)
  showRankModal.value = false
  activeRankItem.value = null

  if (import.meta.client) {
    try {
      const obj: Record<string, number> = {}
      allRanksMap.value.forEach((v, k) => { obj[k] = v })
      localStorage.setItem('lang-basics-ranks', JSON.stringify(obj))
    } catch {}
  }

  try {
    await $fetch('/api/basics/word-info', {
      method: 'PUT',
      body: {
        wordId: normId,
        language: selectedLang.value,
        rank: val
      }
    })
  } catch (err) {
    console.error('Failed to save word rank:', err)
  }
}

function loadRanksFromLocalStorage() {
  if (import.meta.client) {
    try {
      const saved = localStorage.getItem('lang-basics-ranks')
      if (saved) {
        const obj = JSON.parse(saved)
        for (const [k, v] of Object.entries(obj)) {
          if (typeof v === 'number') {
            allRanksMap.value.set(k, v)
          }
        }
        allRanksMap.value = new Map(allRanksMap.value)
      }
    } catch {}
  }
}

const rankedItems = computed(() => {
  const all = categories.flatMap(c => c.items)
  return [...all].sort((a, b) => {
    const rankA = getWordRank(a.id, a)
    const rankB = getWordRank(b.id, b)
    if (rankB !== rankA) return rankB - rankA
    return a.en.localeCompare(b.en)
  })
})

const unlearnedRankedItems = computed(() => {
  return rankedItems.value.filter(item => !revealedSet.value.has(item.id))
})

const top50RankedItems = computed(() => {
  return rankedItems.value.slice(0, 50)
})

function resetAllOpenItems() {
  openCategoryId.value = null
  activeLearningWords.value.clear()
  activeUnlearnWords.value.clear()
}

function toggleTestRanked() {
  resetAllOpenItems()
  currentViewMode.value = currentViewMode.value === 'ranked' ? 'categories' : 'ranked'
  scrollToTop()
}

function toggleTestUnlearned() {
  resetAllOpenItems()
  currentViewMode.value = currentViewMode.value === 'unlearned' ? 'categories' : 'unlearned'
  scrollToTop()
}

const storageKey = computed(() => `lang-basics-revealed-${selectedLang.value}`)

// Helper: extract category ID from item ID
function getCategoryId(itemId: string): string {
  return itemId.replace(/-\d+$/, '')
}

function clearAllTimers() {
  activeLearningWords.value.clear()
  activeUnlearnWords.value.clear()
}

function clearLearningTimer(itemId: string) {
  activeLearningWords.value.delete(itemId)
}

function clearUnlearnTimer(itemId: string) {
  activeUnlearnWords.value.delete(itemId)
}

function isMobileDevice(): boolean {
  if (!import.meta.client) return false
  return window.innerWidth < 768 || window.matchMedia('(pointer: coarse)').matches
}

async function loadSavedProgress() {
  // 1. Read from localStorage for immediate display
  if (import.meta.client) {
    try {
      const saved = localStorage.getItem(storageKey.value)
      if (saved) {
        const ids = JSON.parse(saved) as string[]
        revealedSet.value = new Set(ids.map(normalizeWordId))
      }
    } catch {
      // Ignore storage errors
    }
  }

  // 2. Fetch from DB
  try {
    const data = await $fetch<{ items: Array<{ wordId: string; isLearned?: boolean; pronunciation?: string | null }> }>(
      `/api/basics/word-info?language=${selectedLang.value}`
    )
    if (data?.items) {
      const dbLearnedIds = new Set<string>()
      for (const it of data.items) {
        if (it.isLearned) {
          dbLearnedIds.add(normalizeWordId(it.wordId))
        }
      }

      // Sync any items present in localStorage that might not be in DB yet
      const localOnlyIds: string[] = []
      for (const localId of revealedSet.value) {
        if (!dbLearnedIds.has(localId)) {
          localOnlyIds.push(localId)
          dbLearnedIds.add(localId)
        }
      }

      if (localOnlyIds.length > 0) {
        $fetch('/api/basics/word-info', {
          method: 'PUT',
          body: {
            language: selectedLang.value,
            syncLearnedWordIds: localOnlyIds
          }
        }).catch(() => {})
      }

      revealedSet.value = dbLearnedIds
      if (import.meta.client) {
        localStorage.setItem(storageKey.value, JSON.stringify(Array.from(dbLearnedIds)))
      }
    }
  } catch {
    // Unauthenticated or offline: localStorage remains active
  } finally {
    clearStatsLoading()
    updateAllLangProgress()
  }
}

function saveProgress() {
  if (import.meta.client) {
    try {
      localStorage.setItem(
        storageKey.value,
        JSON.stringify(Array.from(revealedSet.value))
      )
    } catch {
      // Ignore storage errors
    }
    updateAllLangProgress()
  }
}

// Load pronunciation tips across all languages from localStorage and server
async function loadPronunciations() {
  // 1. Read from localStorage for all languages
  if (import.meta.client) {
    for (const l of languages) {
      const map = new Map<string, string>()
      try {
        const localData = localStorage.getItem(`lang-basics-pronunciation-${l.code}`)
        if (localData) {
          const parsed = JSON.parse(localData) as Record<string, string>
          for (const [key, val] of Object.entries(parsed)) {
            if (val) map.set(normalizeWordId(key), val)
          }
        }
      } catch {}
      allPronunciationsMap.value[l.code] = map
    }
  }

  // 2. Fetch from database endpoint for all languages
  try {
    const data = await $fetch<{ items: Array<{ wordId: string; language: string; pronunciation: string | null; rank?: number | null }> }>(
      '/api/basics/word-info'
    )
    if (data?.items) {
      const dbPronunciations = new Set<string>()
      for (const it of data.items) {
        const normId = normalizeWordId(it.wordId)
        if (typeof it.rank === 'number') {
          allRanksMap.value.set(normId, it.rank)
        }
        const lang = it.language as LangCode
        if (allPronunciationsMap.value[lang]) {
          if (it.pronunciation) {
            allPronunciationsMap.value[lang].set(normId, it.pronunciation)
            dbPronunciations.add(`${lang}:${normId}`)
          }
        }
      }

      // Reassign to trigger Vue reactivity
      allRanksMap.value = new Map(allRanksMap.value)
      allPronunciationsMap.value = {
        fr: new Map(allPronunciationsMap.value.fr),
        es: new Map(allPronunciationsMap.value.es),
        it: new Map(allPronunciationsMap.value.it),
        nl: new Map(allPronunciationsMap.value.nl),
      }

      // Sync any local-only pronunciation tips up to the database
      for (const l of languages) {
        const localMap = allPronunciationsMap.value[l.code]
        if (localMap) {
          for (const [wId, tip] of localMap.entries()) {
            if (tip && !dbPronunciations.has(`${l.code}:${wId}`)) {
              $fetch('/api/basics/word-info', {
                method: 'PUT',
                body: {
                  wordId: wId,
                  language: l.code,
                  pronunciation: tip
                }
              }).catch(() => {})
            }
          }
        }
      }

      if (import.meta.client) {
        try {
          const obj: Record<string, number> = {}
          allRanksMap.value.forEach((v, k) => { obj[k] = v })
          localStorage.setItem('lang-basics-ranks', JSON.stringify(obj))
        } catch {}
        for (const l of languages) {
          savePronunciationToLocalStorage(l.code)
        }
      }
    }
  } catch {
    // If offline or unauthenticated, local map remains active
  }
}

function getLetterChar(item: BasicItem): string {
  const match = item.id.match(/^letters-(\d+)$/)
  if (match && match[1]) {
    const num = parseInt(match[1], 10)
    if (num >= 1 && num <= 26) {
      return String.fromCharCode(64 + num)
    }
  }
  return ''
}

function savePronunciationToLocalStorage(langCode: LangCode) {
  if (import.meta.client) {
    try {
      const obj: Record<string, string> = {}
      allPronunciationsMap.value[langCode]?.forEach((v, k) => { obj[k] = v })
      localStorage.setItem(`lang-basics-pronunciation-${langCode}`, JSON.stringify(obj))
    } catch {}
  }
}

function scrollToTop() {
  if (import.meta.client) {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }
}

// Numbers section view mode: 'default' | 'tens' | 'show-all'
const numbersViewMode = ref<'default' | 'tens' | 'show-all'>('default')

// Non-numbers category "Show all" toggles
const showAllCategories = ref<Set<string>>(new Set())

function isCategoryShowAll(catId: string): boolean {
  return showAllCategories.value.has(catId)
}

function toggleCategoryShowAll(catId: string) {
  if (showAllCategories.value.has(catId)) {
    showAllCategories.value.delete(catId)
  } else {
    showAllCategories.value.add(catId)
  }
}

function getNumberDigit(id: string): number {
  const norm = normalizeWordId(id)
  const num = parseInt(norm.replace('numbers-', ''), 10)
  return isNaN(num) ? 0 : num - 1
}

interface NumberGroup {
  label: string
  items: BasicItem[]
}

const numbersGroups = computed<NumberGroup[]>(() => {
  const numCat = categories.find(c => c.id === 'numbers')
  if (!numCat) return []
  const items = numCat.items

  return [
    { label: '0-10', items: items.slice(0, 11) },
    { label: '11-19', items: items.slice(11, 20) },
    { label: '20 – 29', items: items.slice(20, 30) },
    { label: '30 – 39', items: items.slice(30, 40) },
    { label: '40 – 49', items: items.slice(40, 50) },
    { label: '50 – 59', items: items.slice(50, 60) },
    { label: '60 – 69', items: items.slice(60, 70) },
    { label: '70 – 79', items: items.slice(70, 80) },
    { label: '80 – 89', items: items.slice(80, 90) },
    { label: '90 – 99', items: items.slice(90, 100) },
    { label: '100', items: items.slice(100, 101) }
  ]
})

function getCategoryItems(cat: BasicCategory) {
  if (cat.id === 'numbers' && numbersViewMode.value === 'tens') {
    const tensIds = new Set([
      'numbers-11',
      'numbers-21',
      'numbers-31',
      'numbers-41',
      'numbers-51',
      'numbers-61',
      'numbers-71',
      'numbers-81',
      'numbers-91',
      'numbers-101'
    ])
    return cat.items.filter(item => tensIds.has(item.id))
  }
  return cat.items
}

watch(selectedLang, async (newLang) => {
  if (import.meta.client) {
    try {
      localStorage.setItem('lang-basics-selected-language', newLang)
    } catch {}
  }
  testPronunciationRevealed.value.clear()
  loadFlipCounts()

  // Retain currently open card IDs across language switch
  const openIds = new Set([...activeLearningWords.value, ...activeUnlearnWords.value])
  activeLearningWords.value.clear()
  activeUnlearnWords.value.clear()

  numbersViewMode.value = 'default'
  isStatsLoading.value = true

  // Immediately read new language's progress from localStorage so UI updates synchronously without flicker
  if (import.meta.client) {
    try {
      const saved = localStorage.getItem(storageKey.value)
      if (saved) {
        const ids = JSON.parse(saved) as string[]
        revealedSet.value = new Set(ids.map(normalizeWordId))
      } else {
        revealedSet.value = new Set()
      }
    } catch {
      revealedSet.value = new Set()
    }
  }

  // Restore open status for cards in the new language based on their learned state
  for (const id of openIds) {
    if (revealedSet.value.has(id)) {
      activeUnlearnWords.value.add(id)
    } else {
      activeLearningWords.value.add(id)
    }
  }
  activeLearningWords.value = new Set(activeLearningWords.value)
  activeUnlearnWords.value = new Set(activeUnlearnWords.value)

  await loadSavedProgress()

  // Re-verify open status against DB progress if any status changed
  for (const id of openIds) {
    if (revealedSet.value.has(id)) {
      activeLearningWords.value.delete(id)
      activeUnlearnWords.value.add(id)
    } else {
      activeUnlearnWords.value.delete(id)
      activeLearningWords.value.add(id)
    }
  }
  activeLearningWords.value = new Set(activeLearningWords.value)
  activeUnlearnWords.value = new Set(activeUnlearnWords.value)

  loadPronunciations()
  updateAllLangProgress()
  showResetConfirm.value = false
  resetCategoryConfirmId.value = null
})

// Watch search query: when returning to "no search", reset temporary toggles, close categories, and scroll to top
watch(searchQuery, (newVal, oldVal) => {
  if (!newVal.trim()) {
    searchTemporaryToggles.value.clear()
    openCategoryId.value = null
    if (oldVal && oldVal.trim()) {
      nextTick(() => {
        scrollToTop()
        if (!isMobileDevice()) {
          searchInputRef.value?.focus()
        }
      })
    }
  }
})

function clearSearch() {
  const hadSearch = searchQuery.value.trim().length > 0
  searchQuery.value = ''
  searchTemporaryToggles.value.clear()
  openCategoryId.value = null
  nextTick(() => {
    if (hadSearch) {
      scrollToTop()
    }
    if (!isMobileDevice()) {
      searchInputRef.value?.focus()
    }
  })
}

function handleScroll() {
  if (import.meta.client) {
    isScrolled.value = window.scrollY > 10
  }
}

function selectLanguage(code: LangCode) {
  if (selectedLang.value === code) return
  selectedLang.value = code
}

onMounted(async () => {
  loadFlipCounts()
  if (loggedIn.value) {
    try {
      const me = await $fetch<{ sourceLanguage?: string | null; showSourceLanguageMaterials?: boolean; targetLanguages?: string[] }>('/api/user/me')
      allowedLangSet.value = getAllowedLanguages(me)
    } catch {
      allowedLangSet.value = null
    }
  }
  if (import.meta.client) {
    try {
      const savedLang = localStorage.getItem('lang-basics-selected-language') as LangCode | null
      if (savedLang && visibleLanguages.value.some(l => l.code === savedLang)) {
        selectedLang.value = savedLang
      } else if (!visibleLanguages.value.some(l => l.code === selectedLang.value)) {
        selectedLang.value = visibleLanguages.value[0]?.code || 'fr'
      }
    } catch {}
  }
  loadRanksFromLocalStorage()
  loadSavedProgress()
  loadPronunciations()
  updateAllLangProgress()
  if (import.meta.client) {
    window.addEventListener('scroll', handleScroll, { passive: true })
    window.addEventListener('keydown', handleKeyDown)
    handleScroll()
  }
})

onUnmounted(() => {
  clearAllTimers()
  if (statsLoadTimer) clearTimeout(statsLoadTimer)
  if (import.meta.client) {
    window.removeEventListener('scroll', handleScroll)
    window.removeEventListener('keydown', handleKeyDown)
  }
  if (toastTimeout) clearTimeout(toastTimeout)
})

const flipCounts = ref<Record<string, number>>({})

function getFlipCountsStorageKey(lang: string = selectedLang.value): string {
  return `langlearn_basics_flip_counts_${lang}`
}

function loadFlipCounts() {
  if (!import.meta.client) return
  try {
    const raw = localStorage.getItem(getFlipCountsStorageKey())
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') {
        flipCounts.value = parsed
        return
      }
    }
  } catch {
    // Ignore malformed storage
  }
  flipCounts.value = {}
}

function saveFlipCounts() {
  if (!import.meta.client) return
  try {
    localStorage.setItem(getFlipCountsStorageKey(), JSON.stringify(flipCounts.value))
  } catch {
    // Ignore storage errors
  }
}

function incrementFlipCount(itemId: string) {
  flipCounts.value = {
    ...flipCounts.value,
    [itemId]: (flipCounts.value[itemId] || 0) + 1
  }
  saveFlipCounts()
}

function getFlipCount(itemId: string): number {
  return flipCounts.value[itemId] || 0
}

function toggleWord(itemId: string) {
  // In search mode, toggles are temporary: flips visual state without affecting progress or percentage
  if (searchQuery.value.trim().length > 0) {
    const allItems = categories.flatMap(c => c.items)
    const item = allItems.find(i => i.id === itemId)
    if (!item) return
    const currentlyRevealed = isItemDisplayedRevealed(item)
    searchTemporaryToggles.value.set(itemId, !currentlyRevealed)
    searchTemporaryToggles.value = new Map(searchTemporaryToggles.value)
    if (!currentlyRevealed) {
      incrementFlipCount(itemId)
    }
    return
  }

  // Case 1: Word is already learned
  if (revealedSet.value.has(itemId)) {
    if (activeUnlearnWords.value.has(itemId)) {
      // Toggle unlearn view off if tapped again
      activeUnlearnWords.value.delete(itemId)
      activeUnlearnWords.value = new Set(activeUnlearnWords.value)
    } else {
      // Reveal target translation with '✕' unlearn button (stays open until clicked again or unlearned)
      activeUnlearnWords.value.add(itemId)
      activeUnlearnWords.value = new Set(activeUnlearnWords.value)
      incrementFlipCount(itemId)
    }
    return
  }

  // Case 2: Word is unlearned
  if (activeLearningWords.value.has(itemId)) {
    // Tapped again while revealed: close/revert without learning
    activeLearningWords.value.delete(itemId)
    activeLearningWords.value = new Set(activeLearningWords.value)
    return
  }

  // Reveal target translation with '✓' learn button (stays open until clicked again or checked)
  activeLearningWords.value.add(itemId)
  activeLearningWords.value = new Set(activeLearningWords.value)
  incrementFlipCount(itemId)
}

function finalizeWordLearned(itemId: string, event?: Event) {
  if (event) event.stopPropagation()
  activeLearningWords.value.delete(itemId)
  activeLearningWords.value = new Set(activeLearningWords.value)

  revealedSet.value.add(itemId)
  revealedSet.value = new Set(revealedSet.value)
  saveProgress()

  // Persist to DB in background
  $fetch('/api/basics/word-info', {
    method: 'PUT',
    body: {
      wordId: itemId,
      language: selectedLang.value,
      isLearned: true
    }
  }).catch(() => {})
}

function unlearnWord(itemId: string, event?: Event) {
  if (event) event.stopPropagation()
  activeUnlearnWords.value.delete(itemId)
  activeUnlearnWords.value = new Set(activeUnlearnWords.value)

  revealedSet.value.delete(itemId)
  revealedSet.value = new Set(revealedSet.value)
  saveProgress()

  // Persist to DB in background
  $fetch('/api/basics/word-info', {
    method: 'PUT',
    body: {
      wordId: itemId,
      language: selectedLang.value,
      isLearned: false
    }
  }).catch(() => {})
}

async function resetAll() {
  revealedSet.value = new Set()
  clearAllTimers()
  if (import.meta.client) {
    try {
      localStorage.removeItem(storageKey.value)
    } catch {}
  }
  updateAllLangProgress()
  showResetConfirm.value = false

  try {
    await $fetch('/api/basics/reset', {
      method: 'POST',
      body: { language: selectedLang.value }
    })
  } catch {}
}

async function resetCategory(catId: string, event?: Event) {
  if (event) event.stopPropagation()
  const cat = categories.find(c => c.id === catId)
  if (!cat) return

  const newSet = new Set(revealedSet.value)
  const wordIdsToReset: string[] = []
  for (const item of cat.items) {
    if (newSet.has(item.id)) {
      newSet.delete(item.id)
      wordIdsToReset.push(item.id)
    }
    clearLearningTimer(item.id)
    clearUnlearnTimer(item.id)
    activeLearningWords.value.delete(item.id)
    activeUnlearnWords.value.delete(item.id)
  }
  revealedSet.value = newSet
  saveProgress()
  resetCategoryConfirmId.value = null

  try {
    await $fetch('/api/basics/reset', {
      method: 'POST',
      body: {
        language: selectedLang.value,
        wordIds: wordIdsToReset
      }
    })
  } catch {}
}

// Total word count
const totalWordsCount = computed(() => {
  return categories.reduce((sum, cat) => sum + cat.items.length, 0)
})

const revealedCount = computed(() => {
  return revealedSet.value.size
})

const progressPercentage = computed(() => {
  if (totalWordsCount.value === 0) return 0
  return Math.round((revealedCount.value / totalWordsCount.value) * 100)
})

// Progress percentage across all languages
const allLangProgress = ref<Record<LangCode, number>>({
  fr: 0,
  es: 0,
  it: 0,
  nl: 0
})

function updateAllLangProgress() {
  if (import.meta.client && totalWordsCount.value > 0) {
    for (const l of languages) {
      if (l.code === selectedLang.value) {
        allLangProgress.value[l.code] = progressPercentage.value
      } else {
        try {
          const saved = localStorage.getItem(`lang-basics-revealed-${l.code}`)
          if (saved) {
            const ids = JSON.parse(saved) as string[]
            allLangProgress.value[l.code] = Math.round((ids.length / totalWordsCount.value) * 100)
          } else {
            allLangProgress.value[l.code] = 0
          }
        } catch {
          allLangProgress.value[l.code] = 0
        }
      }
    }
  }
}

// Words that have pronunciation tips in current language
const wordsWithPronunciation = computed(() => {
  const allItems = categories.flatMap(c => c.items)
  return allItems.filter(item => Boolean(pronunciationMap.value.get(item.id)))
})

const hasAnyPronunciationTips = computed(() => {
  return wordsWithPronunciation.value.length > 0
})

function toggleTestPronunciation() {
  resetAllOpenItems()
  isTestPronunciationMode.value = !isTestPronunciationMode.value
  testPronunciationRevealed.value.clear()
  loadFlipCounts()
  scrollToTop()
}

function toggleTestPronunciationItem(itemId: string) {
  if (testPronunciationRevealed.value.has(itemId)) {
    testPronunciationRevealed.value.delete(itemId)
  } else {
    testPronunciationRevealed.value.add(itemId)
  }
  testPronunciationRevealed.value = new Set(testPronunciationRevealed.value)
}

// Filtered categories based on immediate search input
const filteredCategories = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return categories

  const canSearchCategoryTitle = q.length >= 4

  return categories
    .map(cat => {
      const titleMatches = canSearchCategoryTitle && (getCategoryTitle(cat).toLowerCase().includes(q) || cat.title.toLowerCase().includes(q))
      if (titleMatches) return cat

      const matchingItems = cat.items.filter(item => {
        const enMatch = item.en.toLowerCase().includes(q)
        const targetWord = item[selectedLang.value]?.toLowerCase() || ''
        const targetMatch = targetWord.includes(q)
        return enMatch || targetMatch
      })

      if (matchingItems.length > 0) {
        return {
          ...cat,
          items: matchingItems
        }
      }
      return null
    })
    .filter((cat): cat is BasicCategory => cat !== null)
})

// Accordion toggle handler
function toggleCategory(catId: string) {
  if (import.meta.client) {
    const selection = window.getSelection()?.toString().trim()
    if (selection && selection.length > 0) {
      return
    }
  }
  if (openCategoryId.value === catId) {
    openCategoryId.value = null
  } else {
    openCategoryId.value = catId
  }
}

// Determine if a category is open: auto-expanded when search is active, or user-selected
function isCategoryExpanded(catId: string): boolean {
  if (searchQuery.value.trim().length > 0) {
    return true
  }
  return openCategoryId.value === catId
}

// Category learned stats
function getCategoryLearnedCount(cat: BasicCategory): number {
  return cat.items.filter(item => revealedSet.value.has(item.id)).length
}

function getCategoryLearnedPercentage(cat: BasicCategory): number {
  if (cat.items.length === 0) return 0
  return Math.round((getCategoryLearnedCount(cat) / cat.items.length) * 100)
}

const activeLangLabel = computed(() => {
  return languages.find(l => l.code === selectedLang.value)?.label || 'French'
})

// Action handlers for icons
function handleExampleSearchForLang(item: BasicItem, langCode: LangCode, event: Event) {
  event.stopPropagation()
  const langName = languageNames[langCode] || 'french'
  const targetWord = item[langCode] || item.en
  const catId = getCategoryId(item.id)

  let query: string
  if (catId === 'opposites' && targetWord.includes('/')) {
    const [word1, word2] = targetWord.split('/')
    query = `create 3 ${langName} examples with both "${word1}" and "${word2}"`
  } else {
    query = `create 3 ${langName} examples with "${targetWord}"`
  }

  window.open(`https://www.google.com/search?q=${encodeURIComponent(query)}`, '_blank')
}

function handleGoogleTranslateForLang(item: BasicItem, langCode: LangCode, event: Event) {
  event.stopPropagation()
  const targetWord = item[langCode] || item.en
  const url = `https://translate.google.com/?sl=${langCode}&tl=en&text=${encodeURIComponent(targetWord)}&op=translate`
  window.open(url, '_blank')
}

function handleExampleSearch(item: BasicItem, event: Event) {
  handleExampleSearchForLang(item, selectedLang.value, event)
}

function handleGoogleTranslate(item: BasicItem, event: Event) {
  handleGoogleTranslateForLang(item, selectedLang.value, event)
}

// Toast notification for background operations
const toastMessage = ref('')
let toastTimeout: ReturnType<typeof setTimeout> | null = null

function showToast(msg: string) {
  toastMessage.value = msg
  if (toastTimeout) clearTimeout(toastTimeout)
  toastTimeout = setTimeout(() => {
    toastMessage.value = ''
  }, 4000)
}

// Pronunciation modal handlers
function openPronunciationModal(item: BasicItem, event: Event, langCode?: LangCode) {
  event.stopPropagation()
  activePronunciationItem.value = item
  activePronunciationLang.value = langCode || selectedLang.value
  pronunciationInput.value = getPronunciation(item.id, activePronunciationLang.value)
  showPronunciationModal.value = true
  nextTick(() => {
    pronunciationInputRef.value?.focus()
  })
}

// Cross-language modal handlers ("C" icon)
function openCrossLanguageModal(item: BasicItem, event: Event) {
  event.stopPropagation()
  activeCrossLanguageItem.value = item
  showCrossLanguageModal.value = true
}

async function savePronunciationTip() {
  if (!activePronunciationItem.value) return
  const item = activePronunciationItem.value
  const targetLang = activePronunciationLang.value
  const note = pronunciationInput.value.trim()
  const normId = normalizeWordId(item.id)
  const targetMap = allPronunciationsMap.value[targetLang]
  const previousNote = targetMap?.get(normId)

  showPronunciationModal.value = false
  activePronunciationItem.value = null

  if (note) {
    targetMap?.set(normId, note)
  } else {
    targetMap?.delete(normId)
  }
  allPronunciationsMap.value[targetLang] = new Map(targetMap)
  savePronunciationToLocalStorage(targetLang)

  try {
    await $fetch('/api/basics/word-info', {
      method: 'PUT',
      body: {
        wordId: normId,
        language: targetLang,
        pronunciation: note || null
      }
    })
  } catch {
    // Offline or guest mode: gracefully preserve note in local storage without error toast or revert
  }
}

// Check if an item is a pronunciation item (Letters)
function isPronunciation(itemId: string): boolean {
  const catId = getCategoryId(itemId)
  return catId === 'pronunciation-of-letters' || catId === 'letters'
}

// Get uppercase letter for pronunciation items (e.g. "letters-1" → "A")
function getLetterForPronunciation(itemId: string): string {
  const cleanId = itemId.replace('pronunciation-of-letters-', '').replace('letters-', '')
  const num = parseInt(cleanId, 10)
  return String.fromCharCode(64 + num)
}

// Search helpers
function isItemFoundBySearch(item: BasicItem): boolean {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return false
  const enMatch = item.en.toLowerCase().includes(q)
  const targetMatch = (item[selectedLang.value]?.toLowerCase() || '').includes(q)
  return enMatch || targetMatch
}

function isCategoryFoundBySearch(cat: BasicCategory): boolean {
  const q = searchQuery.value.trim().toLowerCase()
  if (q.length < 4) return false
  return getCategoryTitle(cat).toLowerCase().includes(q) || cat.title.toLowerCase().includes(q)
}

// Determine if the item should currently be displayed as revealed (target language) or unrevealed (English)
function isItemDisplayedRevealed(item: BasicItem): boolean {
  const q = searchQuery.value.trim().toLowerCase()
  if (q) {
    if (searchTemporaryToggles.value.has(item.id)) {
      return searchTemporaryToggles.value.get(item.id)!
    }

    const enMatch = item.en.toLowerCase().includes(q)
    const targetMatch = (item[selectedLang.value]?.toLowerCase() || '').includes(q)

    if (targetMatch && !enMatch) {
      return true
    }
    if (enMatch && !targetMatch) {
      return false
    }
    return revealedSet.value.has(item.id)
  }

  // Active 3s learning window or unlearn click
  if (activeLearningWords.value.has(item.id) || activeUnlearnWords.value.has(item.id)) {
    return true
  }

  // Learned words display in English with checkmark!
  return false
}

// Check if a word is accomplished/learned
function isWordLearned(itemId: string): boolean {
  return revealedSet.value.has(itemId)
}

function isFlashcardOpen(itemId: string): boolean {
  return activeLearningWords.value.has(itemId) || activeUnlearnWords.value.has(itemId) || (!!searchQuery.value.trim() && searchTemporaryToggles.value.get(itemId) === true)
}
</script>

<template>
  <div class="max-w-5xl mx-auto px-4 pt-1 sm:pt-4 pb-4">
    <!-- Sticky Header -->
    <div
      class="sticky top-16 z-30 bg-white/95 dark:bg-[#121824]/95 backdrop-blur-md pt-1.5 sm:pt-2 pb-2.5 sm:pb-3.5 space-y-3 -mx-4 px-4 transition-all duration-200"
      :class="isScrolled
        ? 'shadow-md border-b border-gray-300 dark:border-gray-700'
        : 'shadow-xs border-b border-gray-200/80 dark:border-gray-800/80'"
    >
      <!-- Top Navigation: "Back to Activities" on left and "Expand"/"Collapse" on right -->
      <div class="flex items-center justify-between gap-2">
        <NuxtLink
          to="/activities"
          class="inline-flex items-center text-sm font-medium !text-gray-300 dark:!text-gray-300 hover:!text-gray-900 dark:hover:!text-white opacity-50 hover:opacity-100 transition-all"
        >
          ← Back to Activities
        </NuxtLink>
        <button
          type="button"
          @click="isTopCollapsed = !isTopCollapsed"
          class="text-xs font-semibold px-2.5 py-1 rounded-lg border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-all cursor-pointer select-none"
        >
          {{ isTopCollapsed ? 'Expand' : 'Collapse' }}
        </button>
      </div>

      <!-- Flexible line of four buttons matching Links UX -->
      <div class="flex items-center gap-2 w-full">
        <button
          v-for="lang in visibleLanguages"
          :key="lang.code"
          type="button"
          @click="selectLanguage(lang.code)"
          class="px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer shadow-xs border inline-flex items-center gap-2 select-none"
          :style="selectedLang === lang.code ? {
            backgroundColor: languageColors[lang.code] || '#6366f1',
            borderColor: languageColors[lang.code] || '#6366f1',
            color: '#ffffff'
          } : {
            borderColor: `color-mix(in srgb, ${languageColors[lang.code] || '#6366f1'} 50%, transparent)`,
            color: languageColors[lang.code] || '#6366f1',
            backgroundColor: `color-mix(in srgb, ${languageColors[lang.code] || '#6366f1'} 10%, transparent)`
          }"
        >
          <span>{{ lang.label }}</span>
          <span
            class="text-[11px] font-semibold px-1.5 py-0.2 rounded"
            :class="selectedLang === lang.code ? 'bg-black/25 text-white/95' : 'bg-black/10 dark:bg-white/10 text-inherit'"
          >
            <span
              class="transition-all duration-200 inline-block"
              :class="isStatsLoading ? 'blur-[2px] opacity-30 select-none' : 'blur-none opacity-100'"
            >
              {{ `${allLangProgress[lang.code]}%` }}
            </span>
          </span>
        </button>
      </div>

      <!-- Collapsible panel controlled by Expand/Collapse -->
      <div v-show="!isTopCollapsed" class="space-y-3">
      <!-- Progress Panel: NO PERCENTAGE on left, stats + controls, then progress bar -->
      <div class="p-3.5 rounded-2xl bg-gray-50 dark:bg-[#182030] border border-gray-200/90 dark:border-gray-800 shadow-xs space-y-2">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div
            class="text-xs sm:text-sm font-bold text-gray-800 dark:text-gray-200 truncate"
            style="transition: opacity 0.3s ease, filter 0.3s ease;"
            :class="isStatsLoading ? 'blur-[2px] opacity-30 select-none' : 'blur-none opacity-100'"
          >
            {{ isStatsLoading ? `0 / ${totalWordsCount} ${activeLangLabel} words learned` : `${revealedCount} / ${totalWordsCount} ${activeLangLabel} words learned` }}
          </div>

          <!-- Desktop buttons (kept in progress panel) -->
          <div class="hidden sm:flex items-center gap-2 shrink-0">
            <!-- Test Pronunciation button -->
            <button
              v-if="hasAnyPronunciationTips"
              type="button"
              @click="toggleTestPronunciation"
              class="px-2.5 py-1 text-xs font-semibold rounded-lg border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300 transition-all cursor-pointer"
              :class="{ 'bg-gray-200/90 dark:bg-gray-700/90 border-gray-400 dark:border-gray-500 text-gray-900 dark:text-white font-bold shadow-xs': currentViewMode === 'pronunciation' }"
            >
              Test Pronunciation
            </button>

            <!-- Top 50 button -->
            <button
              type="button"
              @click="toggleTestRanked"
              class="px-2.5 py-1 text-xs font-semibold rounded-lg border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300 transition-all cursor-pointer"
              :class="{ 'bg-gray-200/90 dark:bg-gray-700/90 border-gray-400 dark:border-gray-500 text-gray-900 dark:text-white font-bold shadow-xs': currentViewMode === 'ranked' }"
            >
              Top 50
            </button>

            <!-- Test Unlearned button -->
            <button
              type="button"
              @click="toggleTestUnlearned"
              class="px-2.5 py-1 text-xs font-semibold rounded-lg border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300 transition-all cursor-pointer"
              :class="{ 'bg-gray-200/90 dark:bg-gray-700/90 border-gray-400 dark:border-gray-500 text-gray-900 dark:text-white font-bold shadow-xs': currentViewMode === 'unlearned' }"
            >
              Test Unlearned
            </button>

            <!-- Reset All Button / Confirmation -->
            <div v-if="!showResetConfirm">
              <button
                @click="showResetConfirm = true"
                :disabled="revealedCount === 0"
                class="px-2.5 py-1 text-xs font-semibold rounded-lg border transition-all cursor-pointer"
                :class="revealedCount === 0
                  ? 'border-gray-200 dark:border-gray-800 text-gray-400 dark:text-gray-600 cursor-not-allowed'
                  : 'border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-red-600 dark:hover:text-red-400'"
                title="Reset all revealed words for current language"
              >
                Reset all words
              </button>
            </div>
            <div v-else class="flex items-center gap-1.5 bg-red-50 dark:bg-red-950/40 p-1 rounded-lg border border-red-200 dark:border-red-900/50 text-xs">
              <span class="text-red-700 dark:text-red-300 font-medium pl-1 text-[11px]">Reset all?</span>
              <button
                @click="resetAll"
                class="px-2 py-0.5 bg-red-600 text-white rounded font-bold hover:bg-red-700 transition-colors cursor-pointer text-xs"
              >
                Yes
              </button>
              <button
                @click="showResetConfirm = false"
                class="px-2 py-0.5 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 rounded hover:bg-gray-300 dark:hover:bg-gray-600 transition-colors cursor-pointer text-xs"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>

        <!-- Linear Progress Bar -->
        <div class="w-full bg-gray-200 dark:bg-gray-800 rounded-full h-2.5 overflow-hidden">
          <div
            class="h-2.5 rounded-full transition-all duration-300 ease-out"
            style="transition: opacity 0.3s ease, filter 0.3s ease, width 0.3s ease-out;"
            :class="isStatsLoading ? 'opacity-30 blur-[1px]' : 'opacity-100 blur-none'"
            :style="{ width: isStatsLoading ? '0%' : `${progressPercentage}%`, backgroundColor: brightColor }"
          ></div>
        </div>
      </div>

      <!-- Mobile Buttons: Test Pronunciation, Test Ranked, Test Unlearned & Reset -->
      <div v-if="currentViewMode === 'categories'" class="grid grid-cols-2 sm:hidden gap-2 w-full">
        <button
          v-if="hasAnyPronunciationTips"
          type="button"
          @click="toggleTestPronunciation"
          class="w-full py-2 px-2.5 text-xs font-semibold rounded-xl border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-900 dark:hover:text-white transition-all cursor-pointer text-center truncate"
        >
          Test Pronunciation
        </button>
        <button
          type="button"
          @click="toggleTestRanked"
          class="w-full py-2 px-2.5 text-xs font-semibold rounded-xl border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-900 dark:hover:text-white transition-all cursor-pointer text-center truncate"
        >
          Top 50
        </button>
        <button
          type="button"
          @click="toggleTestUnlearned"
          class="w-full py-2 px-2.5 text-xs font-semibold rounded-xl border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-900 dark:hover:text-white transition-all cursor-pointer text-center truncate"
        >
          Test Unlearned
        </button>

        <!-- Reset button on mobile -->
        <div v-if="!showResetConfirm" class="w-full">
          <button
            @click="showResetConfirm = true"
            :disabled="revealedCount === 0"
            class="w-full py-2 px-2.5 text-xs font-semibold rounded-xl border transition-all cursor-pointer text-center truncate"
            :class="revealedCount === 0
              ? 'border-gray-200 dark:border-gray-800 text-gray-400 dark:text-gray-600 cursor-not-allowed'
              : 'border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-red-600 dark:hover:text-red-400'"
            title="Reset all revealed words for current language"
          >
            Reset all words
          </button>
        </div>
        <div v-else class="flex items-center justify-between gap-1 bg-red-50 dark:bg-red-950/40 p-1 rounded-xl border border-red-200 dark:border-red-900/50 text-xs w-full">
          <span class="text-red-700 dark:text-red-300 font-medium pl-1 text-[11px] truncate">Reset all?</span>
          <div class="flex items-center gap-1 shrink-0">
            <button
              @click="resetAll"
              class="px-2 py-1 bg-red-600 text-white rounded-lg font-bold hover:bg-red-700 transition-colors cursor-pointer text-xs"
            >
              Yes
            </button>
            <button
              @click="showResetConfirm = false"
              class="px-2 py-1 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 rounded-lg hover:bg-gray-300 dark:hover:bg-gray-600 transition-colors cursor-pointer text-xs"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>

      <!-- Search Input (only shown in categories mode) -->
      <div v-if="currentViewMode === 'categories'" class="relative w-full">
        <div class="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path></svg>
        </div>
        <input
          ref="searchInputRef"
          v-model="searchQuery"
          type="text"
          placeholder="Filter categories or words..."
          class="w-full pl-9 pr-8 py-2 text-sm bg-gray-50 dark:bg-[#182030] text-gray-900 dark:text-white rounded-xl border border-gray-400/60 dark:border-gray-400/50 sm:border-gray-200 sm:dark:border-gray-700/80 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500/50 transition-all"
        />
        <button
          v-if="searchQuery"
          type="button"
          @mousedown.prevent
          @click="clearSearch"
          class="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg>
        </button>
      </div>
      </div>
    </div>

    <!-- VIEW 1: Test Pronunciation Mode -->
    <div v-if="isTestPronunciationMode" class="space-y-4 pt-3.5">
      <!-- Large Back to Categories button (3/4 width on mobile left-aligned, full width on desktop) -->
      <div class="pb-1">
        <button
          type="button"
          @click="currentViewMode = 'categories'; resetAllOpenItems()"
          class="w-3/4 sm:w-full py-2.5 px-4 rounded-xl font-semibold text-sm border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-900 dark:hover:text-white transition-all shadow-xs cursor-pointer flex items-center justify-center gap-2"
        >
          <span>← Back to Categories</span>
        </button>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
        <div
          v-for="item in wordsWithPronunciation"
          :key="item.id"
          @click="toggleTestPronunciationItem(item.id)"
          class="p-3 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-[#151d2c] flex items-center justify-between gap-2 cursor-pointer hover:border-amber-500/50 transition-all select-none shadow-xs min-h-[58px]"
          :style="{ borderColor: `color-mix(in srgb, ${currentColor} 35%, transparent)` }"
        >
          <!-- When NOT revealed: Target word and English translation on left, click to reveal on right -->
          <template v-if="!testPronunciationRevealed.has(item.id)">
            <div class="min-w-0 flex-1">
              <div class="text-sm font-bold truncate flex items-center gap-1.5" :style="{ color: brightColor }">
                <span class="text-[10px] font-extrabold uppercase px-1.5 py-0.2 rounded" :style="{ backgroundColor: `color-mix(in srgb, ${currentColor} 18%, transparent)`, color: brightColor }">
                  {{ selectedLang }}
                </span>
                <span>{{ item[selectedLang] || item.en }}</span>
              </div>
              <div class="text-xs text-gray-400 dark:text-gray-500 truncate mt-0.5">
                {{ item.en }}
              </div>
            </div>

            <div class="shrink-0 text-right min-w-[85px]">
              <span class="text-[11px] font-semibold text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 italic">
                Click to reveal
              </span>
            </div>
          </template>

          <!-- When REVEALED: Centered pronunciation text ONLY, no icons -->
          <div v-else class="w-full flex items-center justify-center py-1">
            <span
              class="text-sm sm:text-base font-mono font-bold px-3 py-1.5 rounded-lg bg-yellow-500/10 text-yellow-400 border border-yellow-500/30 shadow-xs text-center"
            >
              [{{ pronunciationMap.get(item.id) || '...' }}]
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- VIEW 2: Test Ranked & Test Unlearned Modes -->
    <div v-else-if="currentViewMode === 'ranked' || currentViewMode === 'unlearned'" class="space-y-4 pt-3.5">
      <!-- Top Bar: Back to Categories & Mode Title / Count -->
      <div class="flex items-center justify-between gap-3">
        <button
          type="button"
          @click="currentViewMode = 'categories'; resetAllOpenItems()"
          class="py-2 px-4 rounded-xl font-semibold text-sm border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-900 dark:hover:text-white transition-all shadow-xs cursor-pointer flex items-center justify-center gap-2"
        >
          <span>← Back to Categories</span>
        </button>

        <div class="text-xs font-semibold text-gray-500 dark:text-gray-400">
          <span v-if="currentViewMode === 'ranked'">
            Top 50 items
          </span>
          <span v-else>
            {{ unlearnedRankedItems.length }} unlearned items
          </span>
        </div>
      </div>

      <!-- Centered Single-Column List of Items -->
      <div class="max-w-lg mx-auto space-y-2.5">
        <div
          v-if="(currentViewMode === 'ranked' ? top50RankedItems : unlearnedRankedItems).length === 0"
          class="text-center py-12 text-gray-500 dark:text-gray-400 text-sm"
        >
          <span v-if="currentViewMode === 'unlearned'">
            🎉 All words have been learned!
          </span>
          <span v-else>
            No words available.
          </span>
        </div>

        <div
          v-for="item in (currentViewMode === 'ranked' ? top50RankedItems : unlearnedRankedItems)"
          :key="item.id"
          class="flex items-center justify-center gap-2.5"
        >
          <!-- Word Badge / Chip, exactly functioning as in categories -->
          <button
            @click="toggleWord(item.id)"
            type="button"
            class="px-3 py-1.5 rounded-lg text-sm transition-all duration-150 cursor-pointer select-none text-left relative max-w-[80%] break-words whitespace-normal leading-snug"
            :class="[
              isWordLearned(item.id)
                ? 'font-normal shadow-xs'
                : 'font-normal bg-gray-100/90 dark:bg-[#1a2233] text-gray-500 dark:text-gray-400 border border-gray-200/80 dark:border-gray-700/60 hover:border-gray-400 dark:hover:border-gray-500 hover:text-gray-700 dark:hover:text-gray-300',
              isFlashcardOpen(item.id) ? 'ring-2 ring-yellow-400 dark:ring-yellow-400/80 shadow-[0_0_8px_rgba(250,204,21,0.35)] z-10' : ''
            ]"
            :style="isWordLearned(item.id) ? {
              backgroundColor: selectedLang === 'fr'
                ? `color-mix(in srgb, ${currentButtonColor} 22%, transparent)`
                : `color-mix(in srgb, ${currentButtonColor} 14%, transparent)`,
              color: selectedLang === 'fr'
                ? `color-mix(in srgb, ${currentButtonColor} 85%, white)`
                : `color-mix(in srgb, ${currentButtonColor} 75%, white)`,
              border: selectedLang === 'fr'
                ? `1px solid color-mix(in srgb, ${currentButtonColor} 40%, transparent)`
                : `1px solid color-mix(in srgb, ${currentButtonColor} 28%, transparent)`,
            } : undefined"
            :title="isWordLearned(item.id) ? 'Learned word. Click to view translation / unlearn' : `Click to learn in ${activeLangLabel}`"
          >
            <!-- CASE A: Active 3s Learning OR Unlearn click: show target translation + icons -->
            <span v-if="activeLearningWords.has(item.id) || activeUnlearnWords.has(item.id)" class="inline-flex items-center gap-1.5 flex-wrap">
              <!-- Letters category -->
              <template v-if="isPronunciation(item.id)">
                <span style="font-family: 'Courier New', Courier, monospace;" class="text-yellow-400 font-bold">[{{ item[selectedLang] || item.en }}]</span>
              </template>

              <!-- Standard category & Numbers -->
              <template v-else>
                <span class="break-words">{{ item[selectedLang] || item.en }}</span>
                <!-- Pronunciation Note in brackets -->
                <span v-if="pronunciationMap.get(item.id)" class="text-xs font-mono text-yellow-400 font-bold ml-0.5">
                  [{{ pronunciationMap.get(item.id) }}]
                </span>

                <!-- Star icon: example sentences -->
                <span
                  class="inline-flex items-center justify-center w-4 h-4 opacity-60 hover:opacity-100 transition-opacity cursor-pointer"
                  title="Search for 3 example sentences"
                  @click="handleExampleSearch(item, $event)"
                >
                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 6h18M3 12h18M3 18h18"/></svg>
                </span>

                <!-- Google Translate icon -->
                <span
                  class="inline-flex items-center justify-center w-4 h-4 opacity-60 hover:opacity-100 transition-opacity cursor-pointer"
                  title="Look up in Google Translate"
                  @click="handleGoogleTranslate(item, $event)"
                >
                  <svg class="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M12.87 15.07l-2.54-2.51.03-.03A17.52 17.52 0 0014.07 6H17V4h-7V2H8v2H1v2h11.17C11.5 7.92 10.44 9.75 9 11.35 8.07 10.32 7.3 9.19 6.69 8h-2c.73 1.63 1.73 3.17 2.98 4.56l-5.09 5.02L4 19l5-5 3.11 3.11.76-2.04zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7l1.62-4.33L19.12 17h-3.24z"/></svg>
                </span>

                <!-- Pronunciation 'P' button -->
                <span
                  class="inline-flex items-center justify-center w-4 h-4 text-xs font-bold font-mono opacity-60 hover:opacity-100 transition-opacity rounded cursor-pointer"
                  title="Add or edit pronunciation tip"
                  @click="openPronunciationModal(item, $event)"
                >
                  P
                </span>

                <!-- Comparison 'C' button -->
                <span
                  class="inline-flex items-center justify-center w-4 h-4 text-xs font-bold font-mono opacity-60 hover:opacity-100 transition-opacity rounded cursor-pointer"
                  title="Compare across all 4 languages"
                  @click="openCrossLanguageModal(item, $event)"
                >
                  C
                </span>

                <!-- Rank 'R' button -->
                <span
                  class="inline-flex items-center justify-center w-4 h-4 text-xs font-bold font-mono opacity-60 hover:opacity-100 transition-opacity rounded cursor-pointer"
                  title="Set rank (0 - 5)"
                  @click="openRankModal(item, $event)"
                >
                  R
                </span>
              </template>

              <!-- Small checkmark icon: mark as learned -->
              <span
                v-if="activeLearningWords.has(item.id)"
                @click="finalizeWordLearned(item.id, $event)"
                class="inline-flex items-center justify-center w-4 h-4 opacity-60 hover:opacity-100 hover:text-emerald-500 transition-opacity cursor-pointer shrink-0"
                title="Mark as learned"
              >
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                </svg>
              </span>

              <!-- Small '✕' icon: mark as unlearned -->
              <span
                v-if="activeUnlearnWords.has(item.id)"
                @click="unlearnWord(item.id, $event)"
                class="inline-flex items-center justify-center w-4 h-4 opacity-60 hover:opacity-100 hover:text-red-500 transition-opacity cursor-pointer shrink-0"
                title="Mark as unlearned"
              >
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </span>
            </span>

            <!-- CASE B: Learned word -> English, dimmed language color, with checkmark icon -->
            <span v-else-if="isWordLearned(item.id)" class="inline-flex items-center gap-1.5">
              <span>{{ isPronunciation(item.id) ? getLetterForPronunciation(item.id) : item.en }}</span>
              <svg class="w-3.5 h-3.5 text-emerald-500 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                <path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" />
              </svg>
            </span>

            <!-- CASE C: Unlearned word -> English default -->
            <span v-else class="inline-block">
              {{ isPronunciation(item.id) ? getLetterForPronunciation(item.id) : item.en }}
            </span>
            <span
              v-if="getFlipCount(item.id) > 0"
              class="absolute bottom-0.5 right-1 text-[9px] font-mono leading-none opacity-45 pointer-events-none tabular-nums"
              :title="`Turned over ${getFlipCount(item.id)} ${getFlipCount(item.id) === 1 ? 'time' : 'times'}`"
            >{{ getFlipCount(item.id) }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- VIEW 3: Normal Categories View -->
    <div v-else class="pt-3.5">
      <!-- No search results -->
      <div v-if="filteredCategories.length === 0" class="text-center py-12 text-gray-500 dark:text-gray-400 text-sm">
        No categories or words match "<span class="font-semibold">{{ searchQuery }}</span>".
      </div>

      <!-- Categories List in Accordion Structure -->
      <div v-else class="space-y-3">
        <div
          v-for="cat in filteredCategories"
          :key="cat.id"
          class="rounded-xl border bg-white dark:bg-[#151d2c] overflow-hidden transition-all duration-200"
          :class="[
            isCategoryExpanded(cat.id)
              ? 'border-gray-300 dark:border-gray-600 ring-1 ring-black/5 dark:ring-white/10 shadow-sm'
              : 'border-gray-200 dark:border-gray-800/90 shadow-xs',
            isCategoryFoundBySearch(cat)
              ? 'shadow-[0_0_14px_rgba(217,119,6,0.5)] dark:shadow-[0_0_16px_rgba(255,255,255,0.75)]'
              : ''
          ]"
        >
          <!-- Accordion Header: title left (selectable), 100% or progress bar right -->
          <div
            role="button"
            tabindex="0"
            @click="toggleCategory(cat.id)"
            @keydown.enter.prevent="toggleCategory(cat.id)"
            @keydown.space.prevent="toggleCategory(cat.id)"
            class="w-full px-4 py-3.5 flex items-center justify-between text-left cursor-pointer transition-colors"
            :class="isCategoryExpanded(cat.id)
              ? 'bg-gray-100/90 dark:bg-[#1c273a]'
              : 'bg-gray-50 dark:bg-[#192335]'"
          >
            <div class="flex items-center gap-2 min-w-0 pr-2">
              <span class="text-sm font-bold text-gray-900 dark:text-white truncate select-text cursor-text">
                {{ getCategoryTitle(cat) }}
              </span>
            </div>

            <div class="flex items-center gap-3 shrink-0 select-none">
              <!-- Visual indication when category is 100%: bold count and accomplished checkmark with fixed width -->
              <div
                v-if="!isStatsLoading && getCategoryLearnedPercentage(cat) === 100"
                class="flex items-center justify-center gap-1.5 w-24 sm:w-28 h-5 rounded-full font-black text-[11px] font-mono shrink-0 shadow-xs border border-white/20"
                :style="{ backgroundColor: currentColor }"
              >
                <span class="text-white drop-shadow-xs">{{ cat.items.length }} of {{ cat.items.length }}</span>
                <svg class="w-3.5 h-3.5 text-white shrink-0 drop-shadow-xs" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2" />
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M8 12l2.5 2.5 5.5-5.5" />
                </svg>
              </div>

              <!-- Learned progress bar for this category (<100% or loading) -->
              <div
                v-else
                class="relative w-24 sm:w-28 h-5 bg-gray-200 dark:bg-gray-800 rounded-full overflow-hidden border border-gray-300/70 dark:border-gray-700/70 shrink-0"
                :class="isStatsLoading ? 'opacity-30 blur-[1px]' : 'opacity-100 blur-none'"
                style="transition: opacity 0.3s ease, filter 0.3s ease;"
              >
                <div
                  class="h-full rounded-full transition-all duration-300 ease-out"
                  :style="{
                    width: isStatsLoading ? '0%' : `${getCategoryLearnedPercentage(cat)}%`,
                    backgroundColor: `color-mix(in srgb, ${brightColor} 35%, transparent)`
                  }"
                ></div>
                <div
                  class="absolute inset-0 flex items-center justify-center text-[11px] font-mono font-bold drop-shadow-xs pointer-events-none"
                  :class="(isStatsLoading || getCategoryLearnedCount(cat) === 0) ? 'text-white' : 'text-yellow-500 dark:text-yellow-400'"
                >
                  {{ isStatsLoading ? '0' : getCategoryLearnedCount(cat) }} of {{ cat.items.length }}
                </div>
              </div>
            </div>
          </div>

          <!-- Accordion Content Area -->
          <div v-if="isCategoryExpanded(cat.id)" class="px-4 pb-4 pt-1 border-t border-gray-200 dark:border-gray-700/80 space-y-3">
            <!-- Sub-bar: Reset Category & Numbers Toggles ("tens" and "show all") -->
            <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
              <!-- Numbers Category Toggles -->
              <div v-if="cat.id === 'numbers'" class="flex items-center gap-1.5">
                <button
                  type="button"
                  @click.stop="numbersViewMode = numbersViewMode === 'tens' ? 'default' : 'tens'"
                  class="px-2.5 py-0.5 text-xs font-semibold rounded-md border transition-all cursor-pointer shadow-xs"
                  :class="numbersViewMode === 'tens'
                    ? 'border-gray-400 dark:border-gray-500 bg-gray-200/90 dark:bg-gray-700/90 text-gray-900 dark:text-white font-bold ring-1 ring-gray-400/30'
                    : 'border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/80 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-750'"
                >
                  Show Tens
                </button>
                <button
                  type="button"
                  @click.stop="numbersViewMode = numbersViewMode === 'show-all' ? 'default' : 'show-all'; showAllCategories.delete('numbers')"
                  class="px-2.5 py-0.5 text-xs font-semibold rounded-md border transition-all cursor-pointer shadow-xs"
                  :class="numbersViewMode === 'show-all'
                    ? 'border-gray-400 dark:border-gray-500 bg-gray-200/90 dark:bg-gray-700/90 text-gray-900 dark:text-white font-bold ring-1 ring-gray-400/30'
                    : 'border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/80 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-750'"
                >
                  Show Groups
                </button>
                <button
                  type="button"
                  @click.stop="numbersViewMode = 'default'; toggleCategoryShowAll('numbers')"
                  class="px-2.5 py-0.5 text-xs font-semibold rounded-md border transition-all cursor-pointer shadow-xs"
                  :class="isCategoryShowAll('numbers')
                    ? 'border-gray-400 dark:border-gray-500 bg-gray-200/90 dark:bg-gray-700/90 text-gray-900 dark:text-white font-bold ring-1 ring-gray-400/30'
                    : 'border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/80 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-750'"
                >
                  Show all
                </button>
              </div>
              <div v-else class="flex items-center gap-1.5">
                <button
                  type="button"
                  @click.stop="toggleCategoryShowAll(cat.id)"
                  class="px-2.5 py-0.5 text-xs font-semibold rounded-md border transition-all cursor-pointer shadow-xs"
                  :class="isCategoryShowAll(cat.id)
                    ? 'border-gray-400 dark:border-gray-500 bg-gray-200/90 dark:bg-gray-700/90 text-gray-900 dark:text-white font-bold ring-1 ring-gray-400/30'
                    : 'border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/80 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-750'"
                >
                  Show all
                </button>
              </div>

              <!-- Reset Category Controls -->
              <div class="shrink-0">
                <div v-if="resetCategoryConfirmId !== cat.id">
                  <button
                    type="button"
                    @click.stop="resetCategoryConfirmId = cat.id"
                    :disabled="getCategoryLearnedCount(cat) === 0"
                    class="px-2.5 py-1 text-xs font-semibold rounded-md border transition-all cursor-pointer"
                    :class="getCategoryLearnedCount(cat) === 0
                      ? 'border-gray-200 dark:border-gray-800 text-gray-400 dark:text-gray-600 cursor-not-allowed'
                      : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-red-600 dark:hover:text-red-400'"
                    title="Reset revealed words for this category"
                  >
                    Reset Category
                  </button>
                </div>
                <div v-else class="flex items-center gap-1.5 bg-red-50 dark:bg-red-950/40 p-1 rounded-md border border-red-200 dark:border-red-900/50 text-xs">
                  <span class="text-red-700 dark:text-red-300 font-medium pl-1 text-[11px]">Reset category?</span>
                  <button
                    type="button"
                    @click.stop="resetCategory(cat.id, $event)"
                    class="px-2 py-0.5 bg-red-600 text-white rounded font-bold hover:bg-red-700 transition-colors cursor-pointer text-xs"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    @click.stop="resetCategoryConfirmId = null"
                    class="px-2 py-0.5 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 rounded hover:bg-gray-300 dark:hover:bg-gray-600 transition-colors cursor-pointer text-xs"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>

            <!-- Numbers Category "Show All" Grouped Two-Column View -->
            <div v-if="cat.id === 'numbers' && numbersViewMode === 'show-all'" class="space-y-4 pt-1">
              <div
                v-for="grp in numbersGroups"
                :key="grp.label"
                class="space-y-2 p-3 rounded-2xl bg-gray-50/70 dark:bg-[#131b28]/60 border border-gray-200/70 dark:border-gray-800/70"
              >
                <div class="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider pb-1 border-b border-gray-200/70 dark:border-gray-800/70 flex items-center justify-between">
                  <span>Group {{ grp.label }}</span>
                </div>
                <div class="space-y-1.5 max-w-xl">
                  <div
                    v-for="item in grp.items"
                    :key="item.id"
                    class="flex items-center justify-between gap-3 px-3 py-1.5 rounded-xl border border-gray-200/70 dark:border-gray-800/80 bg-white dark:bg-[#182030] shadow-xs"
                  >
                    <!-- Left column: digit & English -->
                    <div class="min-w-0 flex items-center gap-2 text-xs">
                      <span class="w-8 h-5 flex items-center justify-center font-mono font-bold text-gray-900 dark:text-white bg-gray-100 dark:bg-gray-800 rounded border border-gray-200 dark:border-gray-700 shrink-0 text-[11px]">
                        {{ getNumberDigit(item.id) }}
                      </span>
                      <span class="font-medium text-gray-600 dark:text-gray-300 truncate">
                        {{ item.en }}
                      </span>
                    </div>

                    <!-- Right column: target language interactive pill -->
                    <div class="shrink-0">
                      <button
                        @click="toggleWord(item.id)"
                        type="button"
                        class="px-2.5 py-1 rounded-lg text-xs transition-all duration-150 cursor-pointer select-none text-left relative max-w-full break-words whitespace-normal leading-snug"
                        :class="[
                          isWordLearned(item.id)
                            ? 'font-normal shadow-xs'
                            : 'font-normal bg-gray-100/90 dark:bg-[#1a2233] text-gray-500 dark:text-gray-400 border border-gray-200/80 dark:border-gray-700/60 hover:border-gray-400 dark:hover:border-gray-500 hover:text-gray-700 dark:hover:text-gray-300',
                          isFlashcardOpen(item.id) ? 'ring-2 ring-yellow-400 dark:ring-yellow-400/80 shadow-[0_0_8px_rgba(250,204,21,0.35)] z-10' : ''
                        ]"
                        :style="isWordLearned(item.id) ? {
                          backgroundColor: selectedLang === 'fr'
                            ? `color-mix(in srgb, ${currentButtonColor} 22%, transparent)`
                            : `color-mix(in srgb, ${currentButtonColor} 14%, transparent)`,
                          color: selectedLang === 'fr'
                            ? `color-mix(in srgb, ${currentButtonColor} 85%, white)`
                            : `color-mix(in srgb, ${currentButtonColor} 75%, white)`,
                          border: selectedLang === 'fr'
                            ? `1px solid color-mix(in srgb, ${currentButtonColor} 40%, transparent)`
                            : `1px solid color-mix(in srgb, ${currentButtonColor} 28%, transparent)`,
                        } : undefined"
                        :title="isWordLearned(item.id) ? 'Learned word. Click to view translation / unlearn' : `Click to learn in ${activeLangLabel}`"
                      >
                        <!-- Active 3s Learning OR Unlearn click -->
                        <span v-if="activeLearningWords.has(item.id) || activeUnlearnWords.has(item.id)" class="inline-flex items-center gap-1.5 flex-wrap">
                          <span class="break-words font-semibold">{{ item[selectedLang] || item.en }}</span>
                          <span v-if="pronunciationMap.get(item.id)" class="text-xs font-mono text-yellow-400 font-bold ml-0.5">
                            [{{ pronunciationMap.get(item.id) }}]
                          </span>
                          <!-- Star icon: example sentences -->
                          <span
                            class="inline-flex items-center justify-center w-4 h-4 opacity-60 hover:opacity-100 transition-opacity cursor-pointer"
                            title="Search for 3 example sentences"
                            @click="handleExampleSearch(item, $event)"
                          >
                            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 6h18M3 12h18M3 18h18"/></svg>
                          </span>
                          <!-- Google Translate icon -->
                          <span
                            class="inline-flex items-center justify-center w-4 h-4 opacity-60 hover:opacity-100 transition-opacity cursor-pointer"
                            title="Look up in Google Translate"
                            @click="handleGoogleTranslate(item, $event)"
                          >
                            <svg class="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M12.87 15.07l-2.54-2.51.03-.03A17.52 17.52 0 0014.07 6H17V4h-7V2H8v2H1v2h11.17C11.5 7.92 10.44 9.75 9 11.35 8.07 10.32 7.3 9.19 6.69 8h-2c.73 1.63 1.73 3.17 2.98 4.56l-5.09 5.02L4 19l5-5 3.11 3.11.76-2.04zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7l1.62-4.33L19.12 17h-3.24z"/></svg>
                          </span>
                          <!-- Pronunciation 'P' button -->
                          <span
                            class="inline-flex items-center justify-center w-4 h-4 text-xs font-bold font-mono opacity-60 hover:opacity-100 transition-opacity rounded cursor-pointer"
                            title="Add or edit pronunciation tip"
                            @click="openPronunciationModal(item, $event)"
                          >
                            P
                          </span>
                          <!-- Comparison 'C' button -->
                          <span
                            class="inline-flex items-center justify-center w-4 h-4 text-xs font-bold font-mono opacity-60 hover:opacity-100 transition-opacity rounded cursor-pointer"
                            title="Compare across all 4 languages"
                            @click="openCrossLanguageModal(item, $event)"
                          >
                            C
                          </span>
                          <!-- Rank 'R' button -->
                          <span
                            class="inline-flex items-center justify-center w-4 h-4 text-xs font-bold font-mono opacity-60 hover:opacity-100 transition-opacity rounded cursor-pointer"
                            title="Set rank (0 - 5)"
                            @click="openRankModal(item, $event)"
                          >
                            R
                          </span>
                          <!-- Checkmark icon -->
                          <span
                            v-if="activeLearningWords.has(item.id)"
                            @click="finalizeWordLearned(item.id, $event)"
                            class="inline-flex items-center justify-center w-4 h-4 opacity-60 hover:opacity-100 hover:text-emerald-500 transition-opacity cursor-pointer shrink-0"
                            title="Mark as learned"
                          >
                            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>
                          </span>
                          <!-- '✕' icon -->
                          <span
                            v-if="activeUnlearnWords.has(item.id)"
                            @click="unlearnWord(item.id, $event)"
                            class="inline-flex items-center justify-center w-4 h-4 opacity-60 hover:opacity-100 hover:text-red-500 transition-opacity cursor-pointer shrink-0"
                            title="Mark as unlearned"
                          >
                            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                          </span>
                        </span>
                        <!-- Learned word -> target language text with checkmark -->
                        <span v-else-if="isWordLearned(item.id)" class="inline-flex items-center gap-1.5 font-medium">
                          <span>{{ item[selectedLang] || item.en }}</span>
                          <svg class="w-3.5 h-3.5 text-emerald-500 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                            <path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" />
                          </svg>
                        </span>
                        <!-- Unlearned word -> target language text directly -->
                        <span v-else class="inline-block font-medium">
                          {{ item[selectedLang] || item.en }}
                        </span>
                        <span
                          v-if="getFlipCount(item.id) > 0"
                          class="absolute bottom-0.5 right-1 text-[9px] font-mono leading-none opacity-45 pointer-events-none tabular-nums"
                          :title="`Turned over ${getFlipCount(item.id)} ${getFlipCount(item.id) === 1 ? 'time' : 'times'}`"
                        >{{ getFlipCount(item.id) }}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- "Show all" Static List View -->
            <div v-else-if="isCategoryShowAll(cat.id)" class="pt-1 max-w-xl space-y-1.5">
              <div
                v-for="item in getCategoryItems(cat)"
                :key="item.id"
                class="flex items-center justify-between gap-3 px-3 py-1.5 rounded-xl border border-gray-200/70 dark:border-gray-800/80 bg-white dark:bg-[#182030] shadow-xs text-xs"
              >
                <span
                  v-if="cat.id === 'letters'"
                  class="w-7 h-5 flex items-center justify-center font-bold text-gray-900 dark:text-white bg-gray-100 dark:bg-gray-800 rounded border border-gray-200 dark:border-gray-700 text-xs shrink-0"
                >
                  {{ getLetterChar(item) }}
                </span>
                <span v-else class="font-medium text-gray-600 dark:text-gray-300">
                  {{ item.en }}
                </span>
                <span class="font-semibold" :style="{ color: brightColor }">
                  {{ item[selectedLang] || item.en }}
                </span>
              </div>
            </div>

            <!-- Standard Word Badges / Chips Cloud (when not in numbers show-all and not in non-numbers show-all) -->
            <div v-else class="flex flex-wrap gap-2 pt-0.5">
              <button
                v-for="item in getCategoryItems(cat)"
                :key="item.id"
                @click="toggleWord(item.id)"
                type="button"
                class="px-3 py-1.5 rounded-lg text-sm transition-all duration-150 cursor-pointer select-none text-left relative max-w-full break-words whitespace-normal leading-snug"
                :class="[
                  // Learned word (whether showing English or flipped to target language): retain language color
                  isWordLearned(item.id)
                    ? 'font-normal shadow-xs'
                    : 'font-normal bg-gray-100/90 dark:bg-[#1a2233] text-gray-500 dark:text-gray-400 border border-gray-200/80 dark:border-gray-700/60 hover:border-gray-400 dark:hover:border-gray-500 hover:text-gray-700 dark:hover:text-gray-300',
                  isItemFoundBySearch(item) ? 'shadow-[0_0_10px_rgba(217,119,6,0.6)] dark:shadow-[0_0_12px_rgba(255,255,255,0.85)]' : '',
                  isFlashcardOpen(item.id) ? 'ring-2 ring-yellow-400 dark:ring-yellow-400/80 shadow-[0_0_8px_rgba(250,204,21,0.35)] z-10' : ''
                ]"
                :style="isWordLearned(item.id) ? {
                  backgroundColor: selectedLang === 'fr'
                    ? `color-mix(in srgb, ${currentButtonColor} 22%, transparent)`
                    : `color-mix(in srgb, ${currentButtonColor} 14%, transparent)`,
                  color: selectedLang === 'fr'
                    ? `color-mix(in srgb, ${currentButtonColor} 85%, white)`
                    : `color-mix(in srgb, ${currentButtonColor} 75%, white)`,
                  border: selectedLang === 'fr'
                    ? `1px solid color-mix(in srgb, ${currentButtonColor} 40%, transparent)`
                    : `1px solid color-mix(in srgb, ${currentButtonColor} 28%, transparent)`,
                } : undefined"
                :title="isWordLearned(item.id) ? 'Learned word. Click to view translation / unlearn' : `Click to learn in ${activeLangLabel}`"
              >
                <!-- CASE A: Active 3s Learning OR Unlearn click OR Search match: show target translation + icons -->
                <span v-if="activeLearningWords.has(item.id) || activeUnlearnWords.has(item.id) || (searchQuery && isItemDisplayedRevealed(item))" class="inline-flex items-center gap-1.5 flex-wrap">
                  <!-- Letters category -->
                  <template v-if="isPronunciation(item.id)">
                    <span style="font-family: 'Courier New', Courier, monospace;" class="text-yellow-400 font-bold">[{{ item[selectedLang] || item.en }}]</span>
                  </template>

                  <!-- Standard category & Numbers -->
                  <template v-else>
                    <span class="break-words">{{ item[selectedLang] || item.en }}</span>
                    <!-- Pronunciation Note in brackets -->
                    <span v-if="pronunciationMap.get(item.id)" class="text-xs font-mono text-yellow-400 font-bold ml-0.5">
                      [{{ pronunciationMap.get(item.id) }}]
                    </span>

                    <!-- Star icon: example sentences -->
                    <span
                      class="inline-flex items-center justify-center w-4 h-4 opacity-60 hover:opacity-100 transition-opacity cursor-pointer"
                      title="Search for 3 example sentences"
                      @click="handleExampleSearch(item, $event)"
                    >
                      <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 6h18M3 12h18M3 18h18"/></svg>
                    </span>

                    <!-- Google Translate icon -->
                    <span
                      class="inline-flex items-center justify-center w-4 h-4 opacity-60 hover:opacity-100 transition-opacity cursor-pointer"
                      title="Look up in Google Translate"
                      @click="handleGoogleTranslate(item, $event)"
                    >
                      <svg class="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M12.87 15.07l-2.54-2.51.03-.03A17.52 17.52 0 0014.07 6H17V4h-7V2H8v2H1v2h11.17C11.5 7.92 10.44 9.75 9 11.35 8.07 10.32 7.3 9.19 6.69 8h-2c.73 1.63 1.73 3.17 2.98 4.56l-5.09 5.02L4 19l5-5 3.11 3.11.76-2.04zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7l1.62-4.33L19.12 17h-3.24z"/></svg>
                    </span>

                    <!-- Pronunciation 'P' button -->
                    <span
                      class="inline-flex items-center justify-center w-4 h-4 text-xs font-bold font-mono opacity-60 hover:opacity-100 transition-opacity rounded cursor-pointer"
                      title="Add or edit pronunciation tip"
                      @click="openPronunciationModal(item, $event)"
                    >
                      P
                    </span>

                    <!-- Comparison 'C' button (new feature) -->
                    <span
                      class="inline-flex items-center justify-center w-4 h-4 text-xs font-bold font-mono opacity-60 hover:opacity-100 transition-opacity rounded cursor-pointer"
                      title="Compare across all 4 languages"
                      @click="openCrossLanguageModal(item, $event)"
                    >
                      C
                    </span>

                    <!-- Rank 'R' button -->
                    <span
                      class="inline-flex items-center justify-center w-4 h-4 text-xs font-bold font-mono opacity-60 hover:opacity-100 transition-opacity rounded cursor-pointer"
                      title="Set rank (0 - 5)"
                      @click="openRankModal(item, $event)"
                    >
                      R
                    </span>
                  </template>

                  <!-- Small checkmark icon: mark as learned -->
                  <span
                    v-if="activeLearningWords.has(item.id)"
                    @click="finalizeWordLearned(item.id, $event)"
                    class="inline-flex items-center justify-center w-4 h-4 opacity-60 hover:opacity-100 hover:text-emerald-500 transition-opacity cursor-pointer shrink-0"
                    title="Mark as learned"
                  >
                    <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                    </svg>
                  </span>

                  <!-- Small '✕' icon: mark as unlearned -->
                  <span
                    v-if="activeUnlearnWords.has(item.id)"
                    @click="unlearnWord(item.id, $event)"
                    class="inline-flex items-center justify-center w-4 h-4 opacity-60 hover:opacity-100 hover:text-red-500 transition-opacity cursor-pointer shrink-0"
                    title="Mark as unlearned"
                  >
                    <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </span>
                </span>

                <!-- CASE B: Learned word -> English, dimmed language color, with checkmark icon -->
                <span v-else-if="isWordLearned(item.id)" class="inline-flex items-center gap-1.5">
                  <span>{{ isPronunciation(item.id) ? getLetterForPronunciation(item.id) : item.en }}</span>
                  <svg class="w-3.5 h-3.5 text-emerald-500 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                    <path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" />
                  </svg>
                </span>

                <!-- CASE C: Unlearned word -> English default -->
                <span v-else class="inline-block">
                  {{ isPronunciation(item.id) ? getLetterForPronunciation(item.id) : item.en }}
                </span>
                <span
                  v-if="getFlipCount(item.id) > 0"
                  class="absolute bottom-0.5 right-1 text-[9px] font-mono leading-none opacity-45 pointer-events-none tabular-nums"
                  :title="`Turned over ${getFlipCount(item.id)} ${getFlipCount(item.id) === 1 ? 'time' : 'times'}`"
                >{{ getFlipCount(item.id) }}</span>
              </button>
            </div>

            <!-- YouTube Videos Section at bottom of category -->
            <div
              v-if="!searchQuery.trim() && cat.videos?.[selectedLang]?.length"
              class="pt-3 border-t border-gray-100 dark:border-gray-800/80"
            >
              <div class="flex flex-wrap gap-2.5">
                <a
                  v-for="(vid, vIdx) in cat.videos[selectedLang]"
                  :key="vIdx"
                  :href="vid.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-gray-800 text-gray-900 dark:text-white border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-750 shadow-xs transition-colors"
                >
                  <svg class="w-3.5 h-3.5 text-gray-400 dark:text-gray-400 shrink-0" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
                  </svg>
                  <span>{{ vid.title }}</span>
                  <svg class="w-3.5 h-3.5 text-gray-400 dark:text-gray-400 shrink-0 opacity-75" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
                  </svg>
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Pronunciation Modal ("P" icon) -->
    <div
      v-if="showPronunciationModal && activePronunciationItem"
      class="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      @click.self="showPronunciationModal = false"
    >
      <div class="bg-white dark:bg-[#161f30] border border-gray-200 dark:border-gray-700/80 rounded-2xl p-5 w-full max-w-md shadow-2xl space-y-4">
        <div class="flex items-center justify-between border-b border-gray-100 dark:border-gray-800 pb-3">
          <h3 class="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <span>Pronunciation Tip</span>
            <span
              class="text-xs px-2 py-0.5 rounded font-mono font-normal uppercase text-white shadow-xs"
              :style="{ backgroundColor: languageColors[activePronunciationLang] }"
            >
              {{ languages.find(l => l.code === activePronunciationLang)?.label }}
            </span>
          </h3>
          <button
            @click="showPronunciationModal = false"
            class="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 text-sm font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div class="space-y-1.5">
          <div class="text-xs text-gray-500 dark:text-gray-400">Word:</div>
          <div class="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <span>{{ activePronunciationItem[activePronunciationLang] || activePronunciationItem.en }}</span>
            <span class="text-xs font-normal text-gray-400">({{ activePronunciationItem.en }})</span>
          </div>
        </div>

        <form @submit.prevent="savePronunciationTip" class="space-y-4">
          <div>
            <label class="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
              Pronunciation note will show in brackets [ ]
            </label>
            <input
              ref="pronunciationInputRef"
              v-model="pronunciationInput"
              type="text"
              placeholder="e.g. bohn-zhoor or phonetic guide"
              class="w-full px-3 py-2 text-sm bg-gray-50 dark:bg-[#121824] border border-gray-200 dark:border-gray-700 rounded-xl text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
            />
          </div>

          <div class="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              @click="showPronunciationModal = false"
              class="px-3.5 py-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-xl transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              class="px-4 py-1.5 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-xl shadow-xs transition-colors cursor-pointer"
            >
              Save
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- Multilingual Comparison Modal ("C" icon) -->
    <div
      v-if="showCrossLanguageModal && activeCrossLanguageItem"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      @click.self="showCrossLanguageModal = false"
    >
      <div class="bg-white dark:bg-[#161f30] border border-gray-200 dark:border-gray-700/80 rounded-2xl p-5 w-full max-w-md shadow-2xl space-y-4">
        <!-- Top Title Bar -->
        <div class="flex items-center justify-between border-b border-gray-100 dark:border-gray-800 pb-3">
          <h3 class="text-base font-bold text-gray-900 dark:text-white">
            Multilingual Comparison
          </h3>
          <button
            @click="showCrossLanguageModal = false"
            class="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 text-sm font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>

        <!-- English Word Header with Scrolling Arrows on the Right -->
        <div class="flex items-center justify-between gap-3 pt-1 pb-1">
          <div class="space-y-0.5 min-w-0 flex-1">
            <div class="text-[11px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider">English</div>
            <div class="text-lg font-extrabold text-gray-900 dark:text-white truncate">
              {{ activeCrossLanguageItem.en }}
            </div>
          </div>

          <!-- Arrow buttons: Right side for easy mobile reach -->
          <div class="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              @click="prevCrossLanguageWord"
              class="p-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/80 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 cursor-pointer transition-colors shadow-xs"
              title="Previous word (Left arrow)"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
              </svg>
            </button>
            <button
              type="button"
              @click="nextCrossLanguageWord"
              class="p-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/80 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 cursor-pointer transition-colors shadow-xs"
              title="Next word (Right arrow)"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
              </svg>
            </button>
          </div>
        </div>

        <!-- 4 Language Rows -->
        <div class="space-y-2.5 pt-1">
          <div
            v-for="l in languages"
            :key="l.code"
            class="flex items-center justify-between p-3 rounded-xl border gap-2"
            :style="{
              borderColor: `color-mix(in srgb, ${languageColors[l.code]} 40%, transparent)`,
              backgroundColor: `color-mix(in srgb, ${languageColors[l.code]} 10%, transparent)`
            }"
          >
            <!-- Left: Language Tag -->
            <span
              class="text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded text-white shadow-xs shrink-0"
              :style="{ backgroundColor: languageColors[l.code] }"
            >
              {{ l.label }}
            </span>

            <!-- Right Side: [Icons] [Pronunciation Hint] [Word] -->
            <div class="flex items-center gap-2 min-w-0 justify-end flex-1">
              <!-- Action Icons (Star, Google Translate, P) to left of word and hint -->
              <div class="flex items-center gap-1 shrink-0">
                <!-- Star icon: example sentences -->
                <button
                  type="button"
                  class="inline-flex items-center justify-center w-5 h-5 opacity-60 hover:opacity-100 transition-opacity cursor-pointer text-gray-700 dark:text-gray-200"
                  title="Search for 3 example sentences"
                  @click="handleExampleSearchForLang(activeCrossLanguageItem, l.code, $event)"
                >
                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 6h18M3 12h18M3 18h18"/></svg>
                </button>

                <!-- Google Translate icon -->
                <button
                  type="button"
                  class="inline-flex items-center justify-center w-5 h-5 opacity-60 hover:opacity-100 transition-opacity cursor-pointer text-gray-700 dark:text-gray-200"
                  title="Look up in Google Translate"
                  @click="handleGoogleTranslateForLang(activeCrossLanguageItem, l.code, $event)"
                >
                  <svg class="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M12.87 15.07l-2.54-2.51.03-.03A17.52 17.52 0 0014.07 6H17V4h-7V2H8v2H1v2h11.17C11.5 7.92 10.44 9.75 9 11.35 8.07 10.32 7.3 9.19 6.69 8h-2c.73 1.63 1.73 3.17 2.98 4.56l-5.09 5.02L4 19l5-5 3.11 3.11.76-2.04zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7l1.62-4.33L19.12 17h-3.24z"/></svg>
                </button>

                <!-- Pronunciation 'P' button -->
                <button
                  type="button"
                  class="inline-flex items-center justify-center w-5 h-5 text-xs font-bold font-mono opacity-60 hover:opacity-100 transition-opacity rounded cursor-pointer text-gray-700 dark:text-gray-200 hover:bg-black/10 dark:hover:bg-white/10"
                  title="Add or edit pronunciation tip"
                  @click="openPronunciationModal(activeCrossLanguageItem, $event, l.code)"
                >
                  P
                </button>
              </div>

              <!-- Pronunciation Note in brackets (if exists for this language) -->
              <span
                v-if="getPronunciation(activeCrossLanguageItem.id, l.code)"
                class="text-xs font-mono font-medium text-yellow-400 shrink-0"
              >
                [<span v-html="formatPronunciationHtml(getPronunciation(activeCrossLanguageItem.id, l.code))"></span>]
              </span>

              <!-- Translated word on the right (scrollable left/right on desktop and mobile) -->
              <span
                class="text-base font-bold tracking-tight whitespace-nowrap overflow-x-auto scrollbar-none py-0.5 [-webkit-overflow-scrolling:touch]"
                :style="{ color: `color-mix(in srgb, ${languageColors[l.code]} 55%, white)` }"
              >
                {{ activeCrossLanguageItem[l.code] || '—' }}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Simple Rank Modal ("R" option) -->
    <div
      v-if="showRankModal && activeRankItem"
      class="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      @click.self="showRankModal = false"
    >
      <div class="bg-white dark:bg-[#161f30] border border-gray-200 dark:border-gray-700/80 rounded-2xl p-5 w-full max-w-sm shadow-2xl space-y-4">
        <div class="flex items-center justify-between border-b border-gray-100 dark:border-gray-800 pb-3">
          <div class="flex items-center gap-2">
            <h3 class="text-base font-bold text-gray-900 dark:text-white">
              Word Rank
            </h3>
            <span class="text-xs px-2 py-0.5 rounded font-mono font-bold bg-amber-500/10 text-amber-500 dark:text-amber-400 border border-amber-500/30">
              0 - 5
            </span>
          </div>
          <button
            @click="showRankModal = false"
            class="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 text-sm font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div class="text-center py-2 space-y-1">
          <div class="text-lg font-bold text-gray-900 dark:text-white">
            {{ activeRankItem.en }}
          </div>
          <div class="text-sm font-medium text-gray-500 dark:text-gray-400">
            {{ activeRankItem[selectedLang] || '' }}
          </div>
          <div class="pt-2 text-3xl font-extrabold font-mono text-amber-500 dark:text-amber-400">
            {{ rankSliderValue.toFixed(1) }}
          </div>
          <div class="text-xs text-gray-400 dark:text-gray-500">
            Higher rank = more essential / frequent word
          </div>
        </div>

        <!-- Slider (drag left/right from 0 to 5) -->
        <div class="space-y-1.5 px-2">
          <input
            type="range"
            min="0"
            max="5"
            step="0.1"
            v-model.number="rankSliderValue"
            class="w-full accent-amber-500 cursor-pointer"
          />
          <div class="flex justify-between text-[11px] font-mono text-gray-400">
            <span>0.0</span>
            <span>2.5</span>
            <span>5.0</span>
          </div>
        </div>

        <!-- Action Buttons -->
        <div class="flex items-center justify-end gap-2 pt-2 border-t border-gray-100 dark:border-gray-800">
          <button
            type="button"
            @click="showRankModal = false"
            class="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            @click="saveWordRank"
            class="px-4 py-1.5 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white transition-colors cursor-pointer shadow-xs"
          >
            Save Rank
          </button>
        </div>
      </div>
    </div>

    <!-- Toast Notification -->
    <Transition
      enter-active-class="transition duration-300 ease-out"
      enter-from-class="transform translate-y-2 opacity-0"
      enter-to-class="transform translate-y-0 opacity-100"
      leave-active-class="transition duration-200 ease-in"
      leave-from-class="transform translate-y-0 opacity-100"
      leave-to-class="transform translate-y-2 opacity-0"
    >
      <div
        v-if="toastMessage"
        class="fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-xl shadow-xl bg-red-600 text-white text-xs font-semibold flex items-center gap-2"
      >
        <span>{{ toastMessage }}</span>
      </div>
    </Transition>
  </div>
</template>
