<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { calculateOptimalRank } from '../../../server/utils/rank-config'
import {
  BookOpenIcon,
  CheckCircleIcon,
  ArrowRightIcon,
  ArrowPathIcon,
  ChartBarIcon,
  CalendarDaysIcon,
  ChevronDownIcon
} from '@heroicons/vue/24/outline'

useHead({
  title: 'LangLearn - Correction Journal',
  meta: [
    { name: 'description', content: 'Practice text corrections and master language patterns from your daily correction journal.' }
  ]
})

interface TextBit {
  type: 'text'
  text: string
}

interface FlashcardBit {
  type: 'flashcard'
  id: string
  incorrect: string
  correct: string
}

type SectionBit = TextBit | FlashcardBit

interface JournalSection {
  id: string
  day: string
  sectionIndex: number
  language: string
  rawText: string
  bits: SectionBit[]
  flashcardsCount: number
  wordCount: number
  isLearned: boolean
  timesTested: number
  lastTestedAt?: string | null
  learnedFlashcardIds?: string[]
}

interface DayGroup {
  date: string
  sections: JournalSection[]
  totalWords: number
  totalFlashcards: number
  learnedCount: number
}

interface JournalApiResponse {
  days: DayGroup[]
  totalSections: number
  totalWords: number
  totalFlashcards: number
  totalLearnedCount: number
}

const isLoading = ref(true)
const days = ref<DayGroup[]>([])
const totalSections = ref(0)
const totalWords = ref(0)
const totalFlashcards = ref(0)
const totalLearnedCount = ref(0)

// Active review state
const activeSectionId = ref<string | undefined>(undefined)
const toggledStates = ref<Record<string, boolean>>({}) // flashcardId -> true (shows correct) | false (shows incorrect)
const everTurnedGreenSet = ref<Set<string>>(new Set()) // tracks flashcards that turned green at least once

// Helper to keep punctuation together with preceding words (non-breaking spaces before ?, !, :, ;)
function formatFrenchText(text: string): string {
  if (!text) return ''
  return text.replace(/ ([?!:;])/g, '\u00A0$1')
}

// Ensure copied text across flashcards contains no unexpected newlines and normal spaces
function handleTextCopy(event: ClipboardEvent) {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) return
  const rawText = selection.toString()
  if (!rawText) return

  const clean = rawText
    .replace(/\r?\n+/g, ' ')
    .replace(/[ \t\u00A0]+/g, ' ')
    .trim()

  if (event.clipboardData) {
    event.clipboardData.setData('text/plain', clean)
    event.preventDefault()
  }
}

// UI controls
const showStats = ref(false)
const showAllStatsDays = ref(false)
const selectedFilter = ref<'all' | 'unlearned'>('unlearned')

async function loadData() {
  isLoading.value = true
  try {
    const res = await $fetch<JournalApiResponse>('/api/activities/correction-journal')
    if (res) {
      days.value = res.days
      totalSections.value = res.totalSections
      totalWords.value = res.totalWords
      totalFlashcards.value = res.totalFlashcards
      totalLearnedCount.value = res.totalLearnedCount

      // Ensure zero-flashcard sections are immediately marked learned
      for (const day of res.days) {
        for (const sec of day.sections) {
          if (sec.flashcardsCount === 0) {
            sec.isLearned = true
          }
        }
      }

      // Select initial active section
      pickInitialSection()
    }
  } catch (err) {
    console.error('Failed to load correction journal:', err)
  } finally {
    isLoading.value = false
  }
}

// Flat list of all sections across all days
const allSections = computed<JournalSection[]>(() => {
  const list: JournalSection[] = []
  for (const day of days.value) {
    list.push(...day.sections)
  }
  return list
})

// Queue of sections based on active filter (keeps active section visible even if completed until navigating away)
const queue = computed<JournalSection[]>(() => {
  if (selectedFilter.value === 'unlearned') {
    return allSections.value.filter(s => !s.isLearned || s.id === activeSectionId.value)
  }
  return allSections.value
})

function setFilter(filter: 'all' | 'unlearned') {
  const current = allSections.value.find(s => s.id === activeSectionId.value)
  const isCurrentUnlearned = !!current && !current.isLearned

  selectedFilter.value = filter
  if (filter === 'unlearned') {
    if (current && current.isLearned) {
      const firstUnlearned = allSections.value.find(s => !s.isLearned)
      if (firstUnlearned) {
        selectSection(firstUnlearned.id)
      } else {
        activeSectionId.value = undefined
      }
      return
    }
  } else if (filter === 'all' && isCurrentUnlearned) {
    if (queue.value.length > 0) {
      selectSection(queue.value[0]!.id)
      return
    }
  }

  if (queue.value.length > 0) {
    if (!activeSectionId.value || !queue.value.some(s => s.id === activeSectionId.value)) {
      selectSection(queue.value[0]!.id)
    }
  } else {
    activeSectionId.value = undefined
  }
}

const currentSection = computed<JournalSection | null>(() => {
  if (!activeSectionId.value) return null
  return allSections.value.find(s => s.id === activeSectionId.value) || null
})

const currentSectionIndexInQueue = computed(() => {
  if (!activeSectionId.value) return 0
  const idx = queue.value.findIndex(s => s.id === activeSectionId.value)
  return idx !== -1 ? idx : 0
})

function pickInitialSection() {
  if (queue.value.length > 0) {
    selectSection(queue.value[0]!.id)
  }
}

function goToNextSection() {
  if (queue.value.length === 0) return
  if (import.meta.client) {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const current = currentSection.value
  if (selectedFilter.value === 'unlearned' && current?.isLearned) {
    const remainingUnlearned = allSections.value.filter(s => !s.isLearned)
    if (remainingUnlearned.length === 0) {
      activeSectionId.value = undefined
      return
    }
    const allIdx = allSections.value.findIndex(s => s.id === current.id)
    const nextUnlearned = allSections.value.slice(allIdx + 1).find(s => !s.isLearned) || remainingUnlearned[0]!
    selectSection(nextUnlearned.id)
    return
  }

  const currentIdx = queue.value.findIndex(s => s.id === activeSectionId.value)
  const nextIdx = (currentIdx + 1) % queue.value.length
  selectSection(queue.value[nextIdx]!.id)
}

function goToPreviousSection() {
  if (queue.value.length === 0) return
  if (import.meta.client) {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const current = currentSection.value
  if (selectedFilter.value === 'unlearned' && current?.isLearned) {
    const remainingUnlearned = allSections.value.filter(s => !s.isLearned)
    if (remainingUnlearned.length === 0) {
      activeSectionId.value = undefined
      return
    }
    const allIdx = allSections.value.findIndex(s => s.id === current.id)
    const prevUnlearned = allSections.value.slice(0, allIdx).reverse().find(s => !s.isLearned) || remainingUnlearned[remainingUnlearned.length - 1]!
    selectSection(prevUnlearned.id)
    return
  }

  const currentIdx = queue.value.findIndex(s => s.id === activeSectionId.value)
  const prevIdx = (currentIdx - 1 + queue.value.length) % queue.value.length
  selectSection(queue.value[prevIdx]!.id)
}

async function resetCurrentSection() {
  const sec = currentSection.value
  if (!sec || sec.flashcardsCount === 0) return

  toggledStates.value = {}
  everTurnedGreenSet.value = new Set()
  sec.learnedFlashcardIds = []
  if (sec.isLearned) {
    sec.isLearned = false
    totalLearnedCount.value = Math.max(0, totalLearnedCount.value - 1)
  }

  try {
    await $fetch('/api/activities/correction-journal', {
      method: 'POST',
      body: {
        sectionId: sec.id,
        learnedFlashcardIds: [],
        isLearned: false
      }
    })
  } catch (err) {
    console.error('Failed to reset section flashcards:', err)
  }
}

function selectSection(id: string) {
  activeSectionId.value = id
  toggledStates.value = {}
  everTurnedGreenSet.value = new Set()

  const sec = allSections.value.find(s => s.id === id)
  if (sec) {
    if (Array.isArray(sec.learnedFlashcardIds) && sec.learnedFlashcardIds.length > 0) {
      for (const fcId of sec.learnedFlashcardIds) {
        toggledStates.value[fcId] = true
        everTurnedGreenSet.value.add(fcId)
      }
    } else if (sec.isLearned) {
      // If marked learned, ensure all its flashcards are green
      for (const b of sec.bits) {
        if (b.type === 'flashcard') {
          toggledStates.value[b.id] = true
          everTurnedGreenSet.value.add(b.id)
        }
      }
    }
  }
}

function handlePillClick(fcId: string, event?: MouseEvent) {
  if (event && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    const bit = currentSection.value?.bits.find(b => b.type === 'flashcard' && b.id === fcId) as FlashcardBit | undefined
    if (bit) {
      openFlashcardModal(toggledStates.value[fcId] ? bit.correct : bit.incorrect)
    }
    return
  }
  // If user selected text across the pill, don't trigger toggle
  const sel = window.getSelection()?.toString()
  if (sel && sel.trim().length > 0) {
    return
  }
  toggleFlashcard(fcId)
}

async function toggleFlashcard(fcId: string) {
  const current = !!toggledStates.value[fcId]
  const next = !current
  toggledStates.value[fcId] = next
  if (next) {
    everTurnedGreenSet.value.add(fcId)
  }

  const sec = currentSection.value
  if (!sec) return

  const allFlashcards = sec.bits.filter((b): b is FlashcardBit => b.type === 'flashcard')
  const currentLearnedIds = allFlashcards
    .filter(b => !!toggledStates.value[b.id])
    .map(b => b.id)

  sec.learnedFlashcardIds = currentLearnedIds

  const allGreen = allFlashcards.length > 0 && currentLearnedIds.length === allFlashcards.length

  const wasLearned = sec.isLearned
  if (allGreen && !wasLearned) {
    sec.isLearned = true
    totalLearnedCount.value++
  } else if (!allGreen && wasLearned) {
    sec.isLearned = false
    totalLearnedCount.value = Math.max(0, totalLearnedCount.value - 1)
  }

  // Persist to database
  try {
    await $fetch('/api/activities/correction-journal', {
      method: 'POST',
      body: {
        sectionId: sec.id,
        learnedFlashcardIds: currentLearnedIds,
        isLearned: sec.isLearned
      }
    })
  } catch (err) {
    console.error('Failed to sync flashcard state:', err)
  }
}

const flashcardBits = computed<FlashcardBit[]>(() => {
  if (!currentSection.value) return []
  return currentSection.value.bits.filter((b): b is FlashcardBit => b.type === 'flashcard')
})

const canAdvance = computed(() => {
  if (!currentSection.value) return false
  if (flashcardBits.value.length === 0) return true
  return flashcardBits.value.every(b => !!toggledStates.value[b.id])
})

const revealedCount = computed(() => {
  return flashcardBits.value.filter(b => !!toggledStates.value[b.id]).length
})

// Format local date YYYY-MM-DD
function formatIsoDate(d: Date): string {
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

// Rolling last 7 consecutive calendar days ending on today
const rollingLast7Days = computed(() => {
  const result: Array<{
    date: string
    isToday: boolean
    hasActivity: boolean
    totalWords: number
    learnedCount: number
    sectionsCount: number
  }> = []

  const now = new Date()
  const todayStr = formatIsoDate(now)

  const dayMap = new Map<string, DayGroup>()
  for (const d of days.value) {
    dayMap.set(d.date, d)
  }

  for (let i = 6; i >= 0; i--) {
    const d = new Date()
    d.setDate(now.getDate() - i)
    const dateStr = formatIsoDate(d)
    const existing = dayMap.get(dateStr)

    if (existing && existing.totalWords > 0) {
      result.push({
        date: dateStr,
        isToday: dateStr === todayStr,
        hasActivity: true,
        totalWords: existing.totalWords,
        learnedCount: existing.learnedCount,
        sectionsCount: existing.sections.length
      })
    } else {
      result.push({
        date: dateStr,
        isToday: dateStr === todayStr,
        hasActivity: false,
        totalWords: 0,
        learnedCount: 0,
        sectionsCount: 0
      })
    }
  }

  return result
})

// Stats display: rolling 7 days or all historical recorded days
const displayStatsDays = computed(() => {
  if (showAllStatsDays.value) {
    const todayStr = formatIsoDate(new Date())
    return days.value.map(d => ({
      date: d.date,
      isToday: d.date === todayStr,
      hasActivity: d.totalWords > 0,
      totalWords: d.totalWords,
      learnedCount: d.learnedCount,
      sectionsCount: d.sections.length
    }))
  }
  return rollingLast7Days.value
})

function formatDropdownDate(dateStr: string): string {
  if (!dateStr) return ''
  const parts = dateStr.split('-').map(Number)
  if (parts.length < 3 || isNaN(parts[0]!) || isNaN(parts[1]!) || isNaN(parts[2]!)) return dateStr
  const dt = new Date(parts[0]!, parts[1]! - 1, parts[2]!)
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const dayName = days[dt.getDay()]
  const monthName = months[dt.getMonth()]
  return `${dayName} ${monthName} ${parts[2]}`
}

// Standard language text colors per AGENTS.md with dark-mode contrast adaptations
const languageTextColors: Record<string, string> = {
  fr: 'text-[#333388] dark:text-blue-400',
  es: 'text-[#e11d48] dark:text-red-500',
  it: 'text-[#194d19] dark:text-emerald-400',
  nl: 'text-[#d97706] dark:text-amber-400',
  pl: 'text-gray-600 dark:text-gray-300',
  de: 'text-[#ea580c] dark:text-orange-400',
  ru: 'text-[#3f3f46] dark:text-zinc-400',
  is: 'text-[#0891b2] dark:text-cyan-400',
  da: 'text-[#ff1493] dark:text-pink-400',
  en: 'text-[#9333ea] dark:text-purple-400',
  el: 'text-[#0d9488] dark:text-teal-400'
}

function getLanguageTextColor(langCode: string): string {
  const code = (langCode || 'fr').toLowerCase()
  return languageTextColors[code] || 'text-[#333388] dark:text-blue-400'
}

const languageHexColors: Record<string, string> = {
  fr: '#333388',
  es: '#be185d',
  it: '#194d19',
  nl: '#d97706',
  pl: '#b8b8b8',
  de: '#7e4402',
  ru: '#3f3f46',
  is: '#06b6d4',
  da: '#ff1493',
  en: '#9333ea',
  el: '#0d9488'
}

const languageBrightColors: Record<string, string> = {
  fr: '#6366f1',
  es: '#f43f5e',
  it: '#22c55e',
  nl: '#f59e0b',
  pl: '#d4d4d8',
  de: '#f97316',
  ru: '#a1a1aa',
  is: '#22d3ee',
  da: '#f472b6',
  en: '#a855f7',
  el: '#14b8a6'
}

function getLanguageHexColor(langCode: string): string {
  const code = (langCode || 'fr').toLowerCase()
  return languageHexColors[code] || '#333388'
}

function getLanguageBrightColor(langCode: string): string {
  const code = (langCode || 'fr').toLowerCase()
  return languageBrightColors[code] || '#6366f1'
}

// Dropdown options showing: "Wed Sep 23 --> FR --> 5 of 20 completed"
const sectionSelectItems = computed(() => {
  return queue.value.map(sec => {
    const learned = sec.learnedFlashcardIds?.length ?? (sec.isLearned ? sec.flashcardsCount : 0)
    const total = sec.flashcardsCount
    const unlearned = Math.max(0, total - learned)
    const percent = total > 0 ? Math.round((learned / total) * 100) : 0
    const lang = (sec.language || 'fr').toUpperCase()
    const langColorClass = getLanguageTextColor(sec.language)
    const langHexColor = getLanguageHexColor(sec.language)
    const langBrightColor = getLanguageBrightColor(sec.language)
    const dateFormatted = formatDropdownDate(sec.day)
    const isAllLearned = total > 0 && unlearned === 0
    const statusText = total === 0
      ? '(no flashcards)'
      : `${learned} of ${total} completed`
    return {
      id: sec.id,
      isLearned: sec.isLearned,
      dateFormatted,
      lang,
      langColorClass,
      langHexColor,
      langBrightColor,
      learned,
      total,
      unlearned,
      percent,
      isAllLearned,
      statusText,
      label: `${dateFormatted} → ${lang} → ${statusText}`,
      class: 'p-0.5'
    }
  })
})

const currentSectionSelectItem = computed(() => {
  return sectionSelectItems.value.find(item => item.id === activeSectionId.value) || null
})

const currentSectionIndex = computed(() => {
  const idx = sectionSelectItems.value.findIndex(item => item.id === activeSectionId.value)
  return idx !== -1 ? idx + 1 : 1
})

// Create-flashcard modal state (Ctrl-click a phrase)
const showCardModal = ref(false)
const cardFront = ref('')
const cardBack = ref('')
const cardRank = ref<number>(3.5)
const cardLanguage = ref('fr')
const isSavingCard = ref(false)
const cardError = ref('')
const cardCreatedNote = ref('')
let cardNoteTimer: ReturnType<typeof setTimeout> | null = null

function openFlashcardModal(phrase: string) {
  const targetPhrase = (phrase || '').replace(/\u00A0/g, ' ').trim()
  if (!targetPhrase) return
  // In this app, front is source language (English) and back is target language
  cardFront.value = ''
  cardBack.value = targetPhrase
  cardLanguage.value = (currentSection.value?.language || 'fr').toLowerCase()
  cardRank.value = calculateOptimalRank(targetPhrase)
  cardError.value = ''
  isSavingCard.value = false
  showCardModal.value = true
}

function closeFlashcardModal() {
  if (isSavingCard.value) return
  showCardModal.value = false
}

async function saveFlashcardFromPhrase() {
  if (isSavingCard.value) return
  const front = cardFront.value.trim()
  const back = cardBack.value.trim()
  if (!front || !back) {
    cardError.value = 'Front and back are required.'
    return
  }
  isSavingCard.value = true
  cardError.value = ''
  try {
    await $fetch('/api/activities/correction-journal-flashcard', {
      method: 'POST',
      body: {
        front,
        back,
        language: cardLanguage.value,
        frontLanguage: 'en',
        rank: cardRank.value
      }
    })
    showCardModal.value = false
    cardCreatedNote.value = `Flashcard created: ${back}`
    if (cardNoteTimer) clearTimeout(cardNoteTimer)
    cardNoteTimer = setTimeout(() => { cardCreatedNote.value = '' }, 3000)
  } catch (err: any) {
    cardError.value = err?.data?.statusMessage || err?.statusMessage || 'Failed to create flashcard.'
  } finally {
    isSavingCard.value = false
  }
}

// Reset modal state
const showResetModal = ref(false)

function promptResetCurrentSection() {
  showResetModal.value = true
}

function confirmResetSection() {
  showResetModal.value = false
  resetCurrentSection()
}

// 7-day activity word count color: 100+ green, 50+ yellow, 1+ gray, 0 red
function getWordCountColor(words: number): string {
  if (words >= 100) return 'text-emerald-500 dark:text-emerald-400'
  if (words >= 50) return 'text-amber-500 dark:text-amber-400'
  if (words >= 1) return 'text-gray-500 dark:text-gray-400'
  return 'text-red-500 dark:text-red-400'
}

function onSelectSectionChange(val: any) {
  if (!val) return
  const id = typeof val === 'object' ? val.id : val
  if (id) {
    selectSection(id)
  }
}

onMounted(() => {
  loadData()
})
</script>

<template>
  <div class="max-w-4xl mx-auto px-4 py-6 sm:py-8 space-y-6">
    <!-- Header -->
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-gray-200 dark:border-gray-800 pb-5">
      <div>
        <div class="flex items-center gap-2">
          <NuxtLink
            to="/activities"
            class="text-xs font-semibold text-gray-400 hover:text-amber-500 transition-colors uppercase tracking-wider flex items-center gap-1"
          >
            ← Activities
          </NuxtLink>
        </div>
        <h1 class="text-2xl sm:text-3xl font-extrabold text-gray-900 dark:text-white tracking-tight flex items-center gap-2.5 mt-1">
          <span class="p-2 rounded-xl bg-amber-500/10 text-amber-500 border border-amber-500/20">
            <BookOpenIcon class="w-6 h-6" />
          </span>
          Correction Journal
        </h1>
        <p class="text-sm text-gray-600 dark:text-gray-400 mt-1">
          Interactive daily corrections. Click red text to reveal corrections, then master each entry.
        </p>
        <p class="text-xs text-gray-500 dark:text-gray-400 mt-1">
          Tip: Ctrl-click a phrase to make it a flashcard.
        </p>
      </div>

      <!-- Action buttons in header -->
      <div class="flex items-center justify-end w-full sm:w-auto gap-2 self-start sm:self-auto">
        <!-- Filter toggle -->
        <div class="inline-flex rounded-xl p-0.5 bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs">
          <button
            @click="setFilter('unlearned')"
            class="px-2.5 py-1.5 rounded-lg font-medium transition-all cursor-pointer"
            :class="selectedFilter === 'unlearned' 
              ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-xs font-bold' 
              : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'"
          >
            Unlearned
          </button>
          <button
            @click="setFilter('all')"
            class="px-2.5 py-1.5 rounded-lg font-medium transition-all cursor-pointer"
            :class="selectedFilter === 'all' 
              ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-xs font-bold' 
              : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'"
          >
            All
          </button>
        </div>
      </div>
    </div>

    <!-- Stats Drawer / Panel -->
    <Transition
      enter-active-class="transition duration-200 ease-out"
      enter-from-class="opacity-0 -translate-y-2"
      enter-to-class="opacity-100 translate-y-0"
      leave-active-class="transition duration-150 ease-in"
      leave-from-class="opacity-100 translate-y-0"
      leave-to-class="opacity-0 -translate-y-2"
    >
      <div
        v-if="showStats"
        class="p-5 rounded-2xl bg-white dark:bg-[#182030] border border-amber-200/60 dark:border-amber-900/40 shadow-sm space-y-4"
      >
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <CalendarDaysIcon class="w-5 h-5 text-amber-500" />
            <h3 class="text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider">
              {{ showAllStatsDays ? 'All Days Word Count & Progress' : 'Last 7 Days Activity' }}
            </h3>
          </div>
          <!-- Show all / Show last 7 days link: only show if total days in history > 7 -->
          <button
            v-if="days.length > 7"
            @click="showAllStatsDays = !showAllStatsDays"
            class="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
          >
            {{ showAllStatsDays ? 'Show last 7 days' : 'Show all' }}
          </button>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2.5">
          <div
            v-for="d in displayStatsDays"
            :key="d.date"
            class="p-3 rounded-xl border text-center space-y-1 transition-all relative overflow-hidden"
            :class="[
              d.hasActivity 
                ? 'bg-gray-50 dark:bg-gray-900/70 border-gray-200 dark:border-gray-800 hover:border-amber-400/50' 
                : 'bg-gray-100/70 dark:bg-gray-900/40 border-gray-200/70 dark:border-gray-800/60 opacity-80',
              d.isToday ? 'ring-2 ring-gray-900 border-gray-900 dark:ring-white dark:border-white' : ''
            ]"
          >
            <!-- Date at top (a bit larger) -->
            <div class="text-xs sm:text-sm font-mono text-gray-500 dark:text-gray-400 font-bold truncate">
              {{ d.date }}
            </div>

            <div
              class="text-2xl sm:text-3xl font-extrabold leading-tight"
              :class="getWordCountColor(d.totalWords)"
            >
              {{ d.totalWords }}
            </div>
            <div class="text-xs text-gray-400 dark:text-gray-500 font-medium">
              words
            </div>
          </div>
        </div>
      </div>
    </Transition>

    <!-- Main Content Area -->
    <div v-if="isLoading" class="py-20 flex flex-col items-center justify-center text-center space-y-3">
      <ArrowPathIcon class="w-8 h-8 text-amber-500 animate-spin" />
      <span class="text-sm font-medium text-gray-500">Loading Correction Journal...</span>
    </div>

    <div v-else-if="!currentSection" class="p-12 text-center bg-white dark:bg-gray-900 rounded-3xl border border-gray-200 dark:border-gray-800 space-y-3">
      <CheckCircleIcon class="w-12 h-12 text-emerald-500 mx-auto" />
      <h3 class="text-lg font-bold text-gray-900 dark:text-white">All Caught Up!</h3>
      <p class="text-sm text-gray-500 dark:text-gray-400 max-w-sm mx-auto">
        You've completed all sections in this view. Switch to "All" to review previous sections or check back later!
      </p>
      <button
        @click="setFilter('all'); pickInitialSection()"
        class="mt-2 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
      >
        Review All Sections
      </button>
    </div>

    <div v-else class="space-y-4">
      <!-- Section Navigation Bar -->
      <div class="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-gray-900 p-3.5 rounded-2xl border border-gray-200 dark:border-gray-800 shadow-xs">
        <div class="flex items-center gap-2 flex-wrap w-full sm:w-auto">
          <!-- Nuxt UI Select Menu for clean desktop & mobile appearance -->
          <USelectMenu
            :items="sectionSelectItems"
            :model-value="activeSectionId"
            @update:model-value="onSelectSectionChange"
            label-key="label"
            value-key="id"
            :ui="{
              item: 'p-0.5 data-[highlighted]:bg-gray-100 dark:data-[highlighted]:bg-gray-800/80 data-[state=checked]:ring-1 data-[state=checked]:ring-gray-400/60 dark:data-[state=checked]:ring-white/40',
              itemTrailing: 'hidden'
            }"
            class="w-full sm:w-[27rem] text-xs font-bold"
          >
            <template #default>
              <span
                v-if="currentSectionSelectItem"
                class="flex items-center justify-between gap-2 w-full min-w-0 pr-1"
                :class="currentSectionSelectItem.langColorClass"
              >
                <span class="flex items-center gap-1.5 truncate">
                  <span class="font-medium">{{ currentSectionSelectItem.dateFormatted }}</span>
                  <ArrowRightIcon class="w-3.5 h-3.5 opacity-70 shrink-0" />
                  <span class="font-bold">{{ currentSectionSelectItem.lang }}</span>
                </span>
                <span
                  v-if="currentSectionSelectItem.total === 0"
                  class="text-[11px] font-medium text-gray-500 dark:text-gray-400 shrink-0"
                >
                  (no flashcards)
                </span>
                <span
                  v-else-if="currentSectionSelectItem.isAllLearned"
                  class="inline-flex items-center justify-center gap-1 px-2.5 h-5 min-w-[8.5rem] rounded-full font-black text-[10px] font-mono shrink-0 shadow-xs border border-white/20"
                  :style="{ backgroundColor: currentSectionSelectItem.langHexColor }"
                >
                  <span class="text-white drop-shadow-xs">{{ currentSectionSelectItem.learned }} of {{ currentSectionSelectItem.total }} completed</span>
                  <svg class="w-3 h-3 text-white shrink-0 drop-shadow-xs" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2" />
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M8 12l2.5 2.5 5.5-5.5" />
                  </svg>
                </span>
                <span
                  v-else
                  class="relative inline-flex items-center justify-center px-2.5 h-5 min-w-[8.5rem] bg-gray-200 dark:bg-gray-800 rounded-full overflow-hidden border border-gray-300/70 dark:border-gray-700/70 shrink-0"
                >
                  <span
                    class="absolute inset-y-0 left-0 rounded-full transition-all duration-300 ease-out"
                    :style="{
                      width: `${currentSectionSelectItem.percent}%`,
                      backgroundColor: `color-mix(in srgb, ${currentSectionSelectItem.langBrightColor} 35%, transparent)`
                    }"
                  ></span>
                  <span
                    class="relative z-10 text-[10px] font-mono font-bold drop-shadow-xs pointer-events-none"
                    :class="currentSectionSelectItem.learned === 0 ? 'text-gray-700 dark:text-white' : 'text-yellow-600 dark:text-yellow-400'"
                  >
                    {{ currentSectionSelectItem.learned }} of {{ currentSectionSelectItem.total }} completed
                  </span>
                </span>
              </span>
            </template>
            <template #item-label="{ item }">
              <span
                class="flex items-center justify-between gap-2 w-full px-2 py-1.5 -mx-1 rounded-md transition-colors"
                :class="[
                  item.langColorClass,
                  selectedFilter === 'all' && item.isAllLearned && item.total > 0
                    ? 'opacity-60 bg-gray-200/60 dark:bg-black/35'
                    : ''
                ]"
              >
                <span class="flex items-center gap-1.5 truncate">
                  <span class="font-medium">{{ item.dateFormatted }}</span>
                  <ArrowRightIcon class="w-3.5 h-3.5 opacity-70 shrink-0" />
                  <span class="font-bold">{{ item.lang }}</span>
                </span>
                <span
                  v-if="item.total === 0"
                  class="text-[11px] font-medium text-gray-500 dark:text-gray-400 shrink-0"
                >
                  (no flashcards)
                </span>
                <span
                  v-else-if="item.isAllLearned"
                  class="inline-flex items-center justify-center gap-1 px-2.5 h-5 min-w-[8.5rem] rounded-full font-black text-[10px] font-mono shrink-0 shadow-xs border border-white/20"
                  :style="{ backgroundColor: item.langHexColor }"
                >
                  <span class="text-white drop-shadow-xs">{{ item.learned }} of {{ item.total }} completed</span>
                  <svg class="w-3 h-3 text-white shrink-0 drop-shadow-xs" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2" />
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M8 12l2.5 2.5 5.5-5.5" />
                  </svg>
                </span>
                <span
                  v-else
                  class="relative inline-flex items-center justify-center px-2.5 h-5 min-w-[8.5rem] bg-gray-200 dark:bg-gray-800 rounded-full overflow-hidden border border-gray-300/70 dark:border-gray-700/70 shrink-0"
                >
                  <span
                    class="absolute inset-y-0 left-0 rounded-full transition-all duration-300 ease-out"
                    :style="{
                      width: `${item.percent}%`,
                      backgroundColor: `color-mix(in srgb, ${item.langBrightColor} 35%, transparent)`
                    }"
                  ></span>
                  <span
                    class="relative z-10 text-[10px] font-mono font-bold drop-shadow-xs pointer-events-none"
                    :class="item.learned === 0 ? 'text-gray-700 dark:text-white' : 'text-yellow-600 dark:text-yellow-400'"
                  >
                    {{ item.learned }} of {{ item.total }} completed
                  </span>
                </span>
              </span>
            </template>
          </USelectMenu>

          <!-- Desktop note to the right of the dropdown -->
          <span v-if="sectionSelectItems.length > 0" class="hidden sm:inline-block text-xs font-semibold text-gray-500 dark:text-gray-400 ml-2 select-none">
            Text {{ currentSectionIndex }} of {{ sectionSelectItems.length }}
          </span>
        </div>
      </div>

      <!-- Mobile centered note between the dropdown and the text card -->
      <div v-if="sectionSelectItems.length > 0" class="sm:hidden text-center text-xs font-semibold text-gray-500 dark:text-gray-400 -my-1 select-none">
        Text {{ currentSectionIndex }} of {{ sectionSelectItems.length }}
      </div>

      <!-- Section Text Card -->
      <div
        class="p-6 sm:p-8 bg-white dark:bg-[#182030] rounded-3xl shadow-md space-y-6 transition-colors duration-200"
        :class="canAdvance ? 'border-2 border-emerald-500/80 dark:border-emerald-500/80' : 'border-2 border-gray-200 dark:border-gray-800'"
      >
        <!-- Interactive Text Display: User can select text smoothly across plain text and pills -->
        <div
          @copy="handleTextCopy"
          class="text-base sm:text-lg leading-[2rem] sm:leading-[2.2rem] text-gray-800 dark:text-gray-200 font-sans whitespace-pre-wrap select-text"
        >
          <template v-for="(bit, bIdx) in currentSection.bits" :key="bIdx">
            <!-- Plain Text Segment -->
            <span v-if="bit.type === 'text'">{{ formatFrenchText(bit.text) }}</span>

            <!-- Flashcard Interactive Pill (No margin, natural inline flow) -->
            <span
              v-else-if="bit.type === 'flashcard'"
              role="button"
              tabindex="0"
              @click="handlePillClick(bit.id, $event)"
              @keydown.enter.prevent="toggleFlashcard(bit.id)"
              @keydown.space.prevent="toggleFlashcard(bit.id)"
              class="inline px-1 py-0 rounded font-bold transition-all duration-150 cursor-pointer select-text align-baseline border"
              :class="toggledStates[bit.id]
                ? 'bg-emerald-100 dark:bg-emerald-950/70 border-emerald-400 dark:border-emerald-600 text-emerald-800 dark:text-emerald-300 hover:brightness-110 hover:bg-emerald-200/90 dark:hover:bg-emerald-900/90'
                : 'bg-red-100 dark:bg-red-950/70 border-red-400 dark:border-red-600 text-red-700 dark:text-red-300 hover:brightness-110 hover:bg-red-200/90 dark:hover:bg-red-900/90'"
            >{{ formatFrenchText(toggledStates[bit.id] ? bit.correct : bit.incorrect) }}</span>
          </template>
        </div>

        <!-- Card Footer Actions: Previous (left), Reset (middle), and Next (right) -->
        <div class="flex items-center justify-between pt-4 border-t border-gray-100 dark:border-gray-800/80">
          <div>
            <!-- Yellow Previous button: goes to previous text, wraps to last -->
            <button
              @click="goToPreviousSection"
              class="px-3.5 py-1.5 sm:px-4 sm:py-2 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/60 text-amber-700 dark:text-amber-300 border border-amber-300/80 dark:border-amber-700/80 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center gap-1.5"
              title="Previous text"
            >
              <span class="text-sm font-bold inline-block rotate-180">➔</span>
              <span>Previous</span>
            </button>
          </div>
          <div>
            <!-- Gray Reset button in the middle: only shown on texts that have flashcards -->
            <button
              v-if="currentSection.flashcardsCount > 0"
              @click="promptResetCurrentSection"
              class="px-3.5 py-1.5 sm:px-4 sm:py-2 bg-gray-100 hover:bg-gray-200/80 dark:bg-gray-800/60 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-300 dark:border-gray-700 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center gap-1.5"
              title="Reset all flashcards in this text to unlearned"
            >
              Reset
            </button>
          </div>
          <div>
            <!-- Yellow Next button: goes to next text, last goes to first -->
            <button
              @click="goToNextSection"
              class="px-3.5 py-1.5 sm:px-4 sm:py-2 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/60 text-amber-700 dark:text-amber-300 border border-amber-300/80 dark:border-amber-700/80 rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center gap-1.5"
              title="Next text"
            >
              <span>Next</span>
              <span class="text-sm font-bold">➔</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Success note -->
    <div
      v-if="cardCreatedNote"
      class="fixed bottom-4 left-1/2 -translate-x-1/2 z-[70] px-4 py-2 rounded-xl bg-gray-900 text-white text-xs font-semibold border border-gray-700 shadow-lg"
    >
      {{ cardCreatedNote }}
    </div>

    <!-- Create Flashcard Modal (Ctrl-click a phrase) -->
    <div
      v-if="showCardModal"
      class="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      @click.self="closeFlashcardModal"
    >
      <form
        class="bg-white dark:bg-[#182030] border border-gray-200 dark:border-gray-700 rounded-2xl p-5 w-full max-w-md shadow-2xl space-y-4"
        @submit.prevent="saveFlashcardFromPhrase"
      >
        <h3 class="text-base font-bold text-gray-900 dark:text-white">Create flashcard</h3>
        <label class="block space-y-1">
          <span class="text-xs font-semibold text-gray-500 dark:text-gray-400">Front (English)</span>
          <input
            v-model="cardFront"
            :disabled="isSavingCard"
            type="text"
            autofocus
            placeholder="English translation..."
            class="w-full px-3 py-2 rounded-lg bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-sm text-gray-900 dark:text-white disabled:opacity-50"
          />
        </label>
        <label class="block space-y-1">
          <span class="text-xs font-semibold text-gray-500 dark:text-gray-400">Back ({{ cardLanguage.toUpperCase() }})</span>
          <input
            v-model="cardBack"
            :disabled="isSavingCard"
            type="text"
            class="w-full px-3 py-2 rounded-lg bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-sm text-gray-900 dark:text-white disabled:opacity-50"
          />
        </label>
        <label class="block space-y-1">
          <span class="text-xs font-semibold text-gray-500 dark:text-gray-400">Rank</span>
          <input
            v-model.number="cardRank"
            :disabled="isSavingCard"
            type="number"
            step="any"
            min="0"
            class="w-full px-3 py-2 rounded-lg bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-sm text-gray-900 dark:text-white disabled:opacity-50"
          />
        </label>
        <p v-if="cardError" class="text-xs text-red-500">{{ cardError }}</p>
        <div class="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            :disabled="isSavingCard"
            @click="closeFlashcardModal"
            class="px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            :disabled="isSavingCard"
            class="px-3.5 py-1.5 rounded-lg text-xs font-bold text-white bg-gray-700 hover:bg-gray-600 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowPathIcon v-if="isSavingCard" class="w-3.5 h-3.5 animate-spin" />
            <span>{{ isSavingCard ? 'Saving...' : 'Save' }}</span>
          </button>
        </div>
      </form>
    </div>

    <!-- Dark Red Reset Confirmation Modal -->
    <div
      v-if="showResetModal"
      class="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      @click.self="showResetModal = false"
    >
      <div class="bg-white dark:bg-[#1a0f12] border-2 border-red-300 dark:border-red-900/80 rounded-2xl p-5 w-full max-w-sm shadow-2xl space-y-4">
        <div class="flex items-center gap-2.5 text-red-600 dark:text-red-400 border-b border-red-100 dark:border-red-950/80 pb-3">
          <div class="p-2 rounded-xl bg-red-100 dark:bg-red-950/80 text-red-600 dark:text-red-400">
            <ArrowPathIcon class="w-5 h-5" />
          </div>
          <div>
            <h3 class="text-base font-bold text-gray-900 dark:text-white">Reset this text?</h3>
            <p class="text-xs text-red-600 dark:text-red-400 font-medium">Are you sure?</p>
          </div>
        </div>
        <p class="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
          All flashcards in this text will be marked as unlearned so you can practice them again.
        </p>
        <div class="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            @click="showResetModal = false"
            class="px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            @click="confirmResetSection"
            class="px-3.5 py-1.5 rounded-lg text-xs font-bold text-white bg-red-600 hover:bg-red-700 active:bg-red-800 transition-colors shadow-xs cursor-pointer"
          >
            Reset Text
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
</style>
