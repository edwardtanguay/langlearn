<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onUnmounted } from 'vue'
import { ArrowLeftIcon, ArrowRightIcon, ArrowPathIcon, ArrowUturnLeftIcon, MagnifyingGlassIcon, XMarkIcon, ClipboardDocumentIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon } from '@heroicons/vue/24/outline'
import rawSubjunctiveItems from '../../../data-parsed/subjunctive-items.json'
import rawSpanishVerbs from '../../../data-parsed/spanish-verbs.json'

interface SubjunctiveItem {
  english: string
  spanish: string
  indicative: string
  subjunctive: string
  todo?: boolean
}

interface SpanishVerbEntry {
  verb: string
  presentSubjunctive?: string[]
}

interface StoredSubjunctiveState {
  counts: Record<string, number>
  inProgressKey: string | null
  revealStep: 0 | 1 | 2 | 3
  hasRecordedCurrentPresentation: boolean
  isTop10Only?: boolean
}

interface HighlightSegment {
  text: string
  match: boolean
}

const STORAGE_KEY = 'langlearn-spanish-subjunctive-v1'
const TOP_10_TRIGGERS = new Set([
  'espero que',
  'quiero que',
  'es importante que',
  'es necesario que',
  'dudo que',
  'temer que',
  'me gustaría que',
  'no creo que',
  'aunque',
  'ojalá que'
])

useHead({
  title: 'LangLearn - Spanish Subjunctive',
  meta: [
    { name: 'description', content: 'Practice Spanish subjunctive trigger phrases with progressive reveal.' }
  ]
})

const allItems = rawSubjunctiveItems as SubjunctiveItem[]
const todoItems = allItems.filter(item => item.todo)
const allBaseItems = allItems.filter(item => !item.todo)
const isTop10Only = ref(false)
const baseItems = computed(() =>
  isTop10Only.value
    ? allBaseItems.filter(item => TOP_10_TRIGGERS.has(item.spanish.trim().toLowerCase()))
    : allBaseItems
)
const testedCounts = ref<Record<string, number>>({})
const inProgressKey = ref<string | null>(null)
const isStatsLoading = ref(true)
const isConfirmingReset = ref(false)
let statsLoadingTimer: ReturnType<typeof setTimeout> | null = null

const uniquePresentSubjunctiveForms: string[] = Array.from(
  new Set(
    (rawSpanishVerbs as SpanishVerbEntry[])
      .flatMap(v => v.presentSubjunctive ?? [])
      .map(form => form.trim())
      .filter(Boolean)
  )
)
const randomSubjunctiveVerbs = ref<string[]>(uniquePresentSubjunctiveForms)
const randomVerbIndex = ref(0)
const currentRandomVerb = computed(() => randomSubjunctiveVerbs.value[randomVerbIndex.value] ?? '')

function shuffleStrings(list: string[]): string[] {
  const copy = [...list]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = copy[i]!
    copy[i] = copy[j]!
    copy[j] = tmp
  }
  return copy
}

function prevRandomVerb() {
  const len = randomSubjunctiveVerbs.value.length
  if (len === 0) return
  randomVerbIndex.value = (randomVerbIndex.value - 1 + len) % len
}

function nextRandomVerb() {
  const len = randomSubjunctiveVerbs.value.length
  if (len === 0) return
  randomVerbIndex.value = (randomVerbIndex.value + 1) % len
}

const history = ref<SubjunctiveItem[]>([])
const historyIndex = ref(0)
// 0 = English, 1 = +Spanish, 2 = +Indicative, 3 = +Subjunctive
const revealStep = ref<0 | 1 | 2 | 3>(0)
const hasRecordedCurrentPresentation = ref(false)

const currentItem = computed(() => history.value[historyIndex.value] || null)
const showAllTable = ref(false)
const searchQuery = ref('')
const navigableListItems = computed(() => {
  const normQuery = normalizeForSearch(searchQuery.value.trim())
  if (!normQuery) return baseItems.value
  return baseItems.value.filter(item =>
    normalizeForSearch(item.spanish).includes(normQuery) ||
    normalizeForSearch(item.english).includes(normQuery)
  )
})
const canGoPrev = computed(() =>
  historyIndex.value > 0 || (showAllTable.value && navigableListItems.value.length > 1)
)
const searchInputRef = ref<HTMLInputElement | null>(null)
const copiedPromptKey = ref<string | null>(null)
let copyPromptTimer: ReturnType<typeof setTimeout> | null = null
const copiedTextField = ref<'indicative' | 'subjunctive' | null>(null)
const copyTriggerCount = ref(0)
let copyTextTimer: ReturnType<typeof setTimeout> | null = null
const pulsingTextField = ref<'indicative' | 'subjunctive' | null>(null)
let pulseTextTimer: ReturnType<typeof setTimeout> | null = null

const IMPORT_PROMPT = 'in the file data\\bits\\es-learnbits.txt, search for the text "subjunctive trigger phrases" and every 1x indented line that has no children, e.g. if there is just a line "- quiero que" and no 2x indented line under it, then create an entry for it based on the structure of the other entries in this section under "subjunctive trigger phrases", then run the script "npm run pd" so it parsed this file again'

function getItemKey(item: SubjunctiveItem): string {
  return `${item.spanish}::${item.english}`
}

function getTestedCount(item: SubjunctiveItem): number {
  return testedCounts.value[getItemKey(item)] ?? 0
}

function normalizeForSearch(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function getHighlightSegments(text: string, query: string): HighlightSegment[] {
  const trimmed = query.trim()
  if (!trimmed) {
    return [{ text, match: false }]
  }
  const normQuery = normalizeForSearch(trimmed)
  if (!normQuery) {
    return [{ text, match: false }]
  }

  let normText = ''
  const normToOrigStart: number[] = []
  const normToOrigEnd: number[] = []

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    for (let j = 0; j < base.length; j++) {
      normText += base[j]
      normToOrigStart.push(i)
      normToOrigEnd.push(i + 1)
    }
  }

  const matchedRanges: Array<[number, number]> = []
  let searchFrom = 0
  while (searchFrom <= normText.length - normQuery.length) {
    const idx = normText.indexOf(normQuery, searchFrom)
    if (idx === -1) break
    const origStart = normToOrigStart[idx]!
    const origEnd = normToOrigEnd[idx + normQuery.length - 1]!
    matchedRanges.push([origStart, origEnd])
    searchFrom = idx + normQuery.length
  }

  if (matchedRanges.length === 0) {
    return [{ text, match: false }]
  }

  const segments: HighlightSegment[] = []
  let cursor = 0
  for (const [start, end] of matchedRanges) {
    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), match: false })
    }
    segments.push({ text: text.slice(start, end), match: true })
    cursor = end
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), match: false })
  }
  return segments
}

const testedUniqueCount = computed(() =>
  baseItems.value.filter(item => getTestedCount(item) > 0).length
)

const orderedShowAllItems = computed(() => {
  const normQuery = normalizeForSearch(searchQuery.value.trim())
  const filteredTodos = isTop10Only.value
    ? []
    : (normQuery
        ? todoItems.filter(item =>
            normalizeForSearch(item.spanish).includes(normQuery) ||
            normalizeForSearch(item.english).includes(normQuery)
          )
        : todoItems)

  let orderedCards = navigableListItems.value
  if (currentItem.value && orderedCards.length > 0) {
    const activeKey = getItemKey(currentItem.value)
    const activeIdx = orderedCards.findIndex(item => getItemKey(item) === activeKey)
    if (activeIdx !== -1) {
      orderedCards = [
        ...orderedCards.slice(activeIdx),
        ...orderedCards.slice(0, activeIdx)
      ]
    }
  }
  return [...filteredTodos, ...orderedCards]
})

const mobileShowAllItems = computed(() =>
  orderedShowAllItems.value.filter(item => !item.todo)
)

const firstVisibleTodoKey = computed(() => {
  const first = orderedShowAllItems.value.find(item => item.todo)
  return first ? getItemKey(first) : null
})

function saveState() {
  if (!import.meta.client) return
  try {
    const payload: StoredSubjunctiveState = {
      counts: testedCounts.value,
      inProgressKey: currentItem.value ? getItemKey(currentItem.value) : inProgressKey.value,
      revealStep: revealStep.value,
      hasRecordedCurrentPresentation: hasRecordedCurrentPresentation.value,
      isTop10Only: isTop10Only.value
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // Ignore storage quota or private mode errors
  }
}

function loadState(): StoredSubjunctiveState {
  const defaultState: StoredSubjunctiveState = {
    counts: {},
    inProgressKey: null,
    revealStep: 0,
    hasRecordedCurrentPresentation: false
  }
  if (!import.meta.client) return defaultState
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaultState
    const parsed = JSON.parse(raw) as Partial<StoredSubjunctiveState>
    const counts: Record<string, number> = {}
    if (parsed.counts && typeof parsed.counts === 'object') {
      for (const [k, v] of Object.entries(parsed.counts)) {
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          counts[k] = Math.floor(v)
        }
      }
    }
    const resumeKey = typeof parsed.inProgressKey === 'string' ? parsed.inProgressKey : null
    const step = parsed.revealStep === 0 || parsed.revealStep === 1 || parsed.revealStep === 2 || parsed.revealStep === 3
      ? parsed.revealStep
      : 0
    const recorded = typeof parsed.hasRecordedCurrentPresentation === 'boolean'
      ? parsed.hasRecordedCurrentPresentation
      : step === 3
    return {
      counts,
      inProgressKey: resumeKey,
      revealStep: step,
      hasRecordedCurrentPresentation: recorded,
      isTop10Only: parsed.isTop10Only === true
    }
  } catch {
    return defaultState
  }
}

function pickLeastTestedItem(excludeKey?: string): SubjunctiveItem | null {
  const items = baseItems.value
  if (items.length === 0) return null
  let minCount = Infinity
  for (const item of items) {
    const c = getTestedCount(item)
    if (c < minCount) minCount = c
  }
  let candidates = items.filter(item => getTestedCount(item) === minCount)
  if (excludeKey && candidates.length > 1) {
    candidates = candidates.filter(item => getItemKey(item) !== excludeKey)
  }
  const idx = Math.floor(Math.random() * candidates.length)
  return candidates[idx] ?? null
}

function pickSameCountItem(targetCount: number, excludeKey: string): SubjunctiveItem | null {
  const sameCountCandidates = baseItems.value.filter(
    item => getTestedCount(item) === targetCount && getItemKey(item) !== excludeKey
  )
  if (sameCountCandidates.length > 0) {
    const idx = Math.floor(Math.random() * sameCountCandidates.length)
    return sameCountCandidates[idx] ?? null
  }
  return pickLeastTestedItem(excludeKey)
}

function triggerStatsLoadingBlur() {
  isStatsLoading.value = true
  if (statsLoadingTimer) {
    clearTimeout(statsLoadingTimer)
  }
  statsLoadingTimer = setTimeout(() => {
    isStatsLoading.value = false
    statsLoadingTimer = null
  }, 250)
}

function pickRandomExcluding(excludeKey: string | null): SubjunctiveItem | null {
  const items = baseItems.value
  if (items.length === 0) return null
  const candidates = excludeKey ? items.filter(item => getItemKey(item) !== excludeKey) : items
  const pool = candidates.length > 0 ? candidates : items
  return pool[Math.floor(Math.random() * pool.length)] ?? null
}

function setTop10Mode(top10: boolean) {
  isTop10Only.value = top10
  triggerStatsLoadingBlur()
  const activeKey = currentItem.value ? getItemKey(currentItem.value) : null
  // Always shuffle to a different card so the click visibly changes something
  {
    const next = pickRandomExcluding(activeKey)
    resetPresentationState()
    if (next) {
      history.value = [next]
      historyIndex.value = 0
      inProgressKey.value = getItemKey(next)
    } else {
      history.value = []
      historyIndex.value = 0
      inProgressKey.value = null
    }
  }
  saveState()
}

onMounted(() => {
  randomSubjunctiveVerbs.value = shuffleStrings(uniquePresentSubjunctiveForms)
  randomVerbIndex.value = 0

  const loaded = loadState()
  testedCounts.value = loaded.counts
  inProgressKey.value = loaded.inProgressKey
  isTop10Only.value = loaded.isTop10Only === true

  let initialItem: SubjunctiveItem | null = null
  if (loaded.inProgressKey) {
    initialItem = baseItems.value.find(item => getItemKey(item) === loaded.inProgressKey) ?? null
  }
  if (!initialItem) {
    initialItem = pickLeastTestedItem()
  }
  if (initialItem) {
    history.value = [initialItem]
    historyIndex.value = 0
    inProgressKey.value = getItemKey(initialItem)
    revealStep.value = 0
    hasRecordedCurrentPresentation.value = false
    saveState()
  }

  triggerStatsLoadingBlur()
})

onUnmounted(() => {
  if (statsLoadingTimer) {
    clearTimeout(statsLoadingTimer)
  }
  if (copyPromptTimer) {
    clearTimeout(copyPromptTimer)
  }
  if (copyTextTimer) {
    clearTimeout(copyTextTimer)
  }
  if (pulseTextTimer) {
    clearTimeout(pulseTextTimer)
  }
})

async function copyImportPrompt(item: SubjunctiveItem) {
  if (!import.meta.client || !navigator.clipboard) return
  try {
    await navigator.clipboard.writeText(IMPORT_PROMPT)
    copiedPromptKey.value = getItemKey(item)
    if (copyPromptTimer) {
      clearTimeout(copyPromptTimer)
    }
    copyPromptTimer = setTimeout(() => {
      copiedPromptKey.value = null
    }, 2000)
  } catch {
    // Ignore clipboard errors
  }
}

async function copySpanishText(field: 'indicative' | 'subjunctive', text: string) {
  if (!import.meta.client || !navigator.clipboard || !text) return
  if (typeof window !== 'undefined' && window.getSelection()?.toString().trim()) {
    return
  }
  try {
    await navigator.clipboard.writeText(text)
    pulsingTextField.value = null
    copiedTextField.value = null
    if (pulseTextTimer) {
      clearTimeout(pulseTextTimer)
      pulseTextTimer = null
    }
    if (copyTextTimer) {
      clearTimeout(copyTextTimer)
      copyTextTimer = null
    }
    await nextTick()
    requestAnimationFrame(() => {
      copyTriggerCount.value++
      pulsingTextField.value = field
      copiedTextField.value = field
      pulseTextTimer = setTimeout(() => {
        pulsingTextField.value = null
        pulseTextTimer = null
      }, 280)
      copyTextTimer = setTimeout(() => {
        copiedTextField.value = null
        copyTextTimer = null
      }, 2000)
    })
  } catch {
    // Ignore clipboard errors
  }
}

function openGoogleExamples(phrase: string) {
  if (!phrase || !import.meta.client) return
  const query = `create three Spanish example sentences using "${phrase}", each of the sentences with an English translation`
  window.open(`https://www.google.com/search?q=${encodeURIComponent(query)}`, '_blank')
}

function handleCardClick() {
  if (!currentItem.value) return
  if (typeof window !== 'undefined' && window.getSelection()?.toString().trim()) {
    return
  }
  const key = getItemKey(currentItem.value)
  inProgressKey.value = key
  if (revealStep.value === 0) {
    revealStep.value = 2
    saveState()
    return
  }
  if (revealStep.value < 3) {
    const nextStep = (revealStep.value + 1) as 0 | 1 | 2 | 3
    revealStep.value = nextStep
    if (nextStep === 3 && !hasRecordedCurrentPresentation.value) {
      testedCounts.value = {
        ...testedCounts.value,
        [key]: (testedCounts.value[key] ?? 0) + 1
      }
      hasRecordedCurrentPresentation.value = true
    }
    saveState()
  } else {
    nextItem()
  }
}

function resetPresentationState() {
  // Each time a card (re)opens, advance the bottom activity word one to the right
  nextRandomVerb()
  revealStep.value = 0
  hasRecordedCurrentPresentation.value = false
  copiedTextField.value = null
  pulsingTextField.value = null
  if (copyTextTimer) {
    clearTimeout(copyTextTimer)
    copyTextTimer = null
  }
  if (pulseTextTimer) {
    clearTimeout(pulseTextTimer)
    pulseTextTimer = null
  }
}

function stepInList(direction: 1 | -1) {
  const list = navigableListItems.value
  if (list.length === 0) return
  const activeKey = currentItem.value ? getItemKey(currentItem.value) : null
  const activeIdx = activeKey ? list.findIndex(item => getItemKey(item) === activeKey) : -1
  let targetIdx: number
  if (activeIdx === -1) {
    targetIdx = direction === 1 ? 0 : list.length - 1
  } else {
    targetIdx = (activeIdx + direction + list.length) % list.length
  }
  const target = list[targetIdx]
  if (!target) return
  resetPresentationState()
  history.value = [...history.value.slice(0, historyIndex.value + 1), target]
  historyIndex.value = history.value.length - 1
  inProgressKey.value = getItemKey(target)
  saveState()
}

function nextItem() {
  if (baseItems.value.length === 0) return
  if (showAllTable.value) {
    stepInList(1)
    return
  }
  resetPresentationState()
  if (historyIndex.value < history.value.length - 1) {
    historyIndex.value++
  } else {
    const excludeKey = currentItem.value ? getItemKey(currentItem.value) : undefined
    const next = pickLeastTestedItem(excludeKey)
    if (next) {
      history.value.push(next)
      historyIndex.value = history.value.length - 1
    }
  }
  if (currentItem.value) {
    inProgressKey.value = getItemKey(currentItem.value)
  }
  saveState()
}

function prevItem() {
  if (!canGoPrev.value) return
  if (showAllTable.value) {
    stepInList(-1)
    return
  }
  resetPresentationState()
  historyIndex.value--
  if (currentItem.value) {
    inProgressKey.value = getItemKey(currentItem.value)
  }
  saveState()
}

function reshuffleItem() {
  if (!currentItem.value || baseItems.value.length <= 1) return
  const currentKey = getItemKey(currentItem.value)
  const targetCount = getTestedCount(currentItem.value)
  const replacement = pickSameCountItem(targetCount, currentKey)
  if (!replacement || getItemKey(replacement) === currentKey) return
  resetPresentationState()
  history.value[historyIndex.value] = replacement
  inProgressKey.value = getItemKey(replacement)
  saveState()
}

function selectFromList(item: SubjunctiveItem) {
  if (item.todo) return
  resetPresentationState()
  if (!currentItem.value || getItemKey(currentItem.value) !== getItemKey(item)) {
    history.value = [...history.value.slice(0, historyIndex.value + 1), item]
    historyIndex.value = history.value.length - 1
  }
  inProgressKey.value = getItemKey(item)
  saveState()
  if (import.meta.client) {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
}

async function toggleShowAllTable() {
  showAllTable.value = !showAllTable.value
  if (!showAllTable.value) {
    searchQuery.value = ''
    return
  }
  if (import.meta.client && window.innerWidth >= 640) {
    await nextTick()
    searchInputRef.value?.focus()
  }
}

function confirmResetAll() {
  testedCounts.value = {}
  hasRecordedCurrentPresentation.value = false
  isConfirmingReset.value = false
  saveState()
}
</script>

<template>
  <div class="max-w-3xl mx-auto px-4 py-6 sm:py-10 space-y-6">
    <!-- Top Header -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-3">
        <NuxtLink
          to="/activities"
          class="inline-flex items-center gap-1.5 text-sm font-semibold text-white hover:underline"
        >
          <ArrowLeftIcon class="w-4 h-4" />
          <span>Activities</span>
        </NuxtLink>
        <span class="text-gray-500">/</span>
        <div class="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h1 class="text-lg sm:text-2xl font-black text-[#be185d] dark:text-[#f43f5e] tracking-tight">
            Spanish Subjunctive
          </h1>
        </div>
      </div>

      <div class="hidden sm:flex items-center gap-2.5">
        <div
          role="group"
          aria-label="Filter trigger phrases"
          class="inline-flex items-center gap-0.5 bg-gray-800/90 p-0.5 rounded-lg border border-gray-700"
        >
          <button
            type="button"
            @click="setTop10Mode(false)"
            :aria-pressed="!isTop10Only"
            class="px-2.5 py-1 rounded-md text-xs font-mono font-bold transition-all cursor-pointer select-none"
            :class="!isTop10Only
              ? 'bg-[#be185d] text-white shadow-xs'
              : 'text-gray-400 hover:text-white'"
          >
            All
          </button>
          <button
            type="button"
            @click="setTop10Mode(true)"
            :aria-pressed="isTop10Only"
            title="Focus on the 10 most important subjunctive trigger phrases"
            class="px-2.5 py-1 rounded-md text-xs font-mono font-bold transition-all cursor-pointer select-none"
            :class="isTop10Only
              ? 'bg-[#be185d] text-white shadow-xs'
              : 'text-gray-400 hover:text-white'"
          >
            Top 10
          </button>
        </div>

        <span
          class="text-xs font-mono font-bold text-gray-400 transition-all duration-300"
          :class="isStatsLoading ? 'blur-[4px] opacity-40 select-none' : ''"
        >
          {{ isStatsLoading ? `--/${baseItems.length} tested` : `${testedUniqueCount}/${baseItems.length} tested` }}
        </span>

        <template v-if="!isConfirmingReset">
          <button
            type="button"
            @click="isConfirmingReset = true"
            title="Reset testing status for all cards"
            aria-label="Reset testing status for all cards"
            class="p-1.5 rounded-lg text-gray-500 hover:text-red-400 hover:bg-gray-800/80 border border-transparent hover:border-gray-700 transition-colors cursor-pointer"
          >
            <ArrowUturnLeftIcon class="w-3.5 h-3.5" />
          </button>
        </template>
        <div
          v-else
          class="flex items-center gap-2 text-xs bg-gray-900/90 border border-red-900/60 px-2.5 py-1 rounded-lg"
        >
          <span class="text-gray-300">Are you sure?</span>
          <button
            type="button"
            @click="confirmResetAll"
            class="text-red-400 hover:text-red-300 font-semibold underline cursor-pointer"
          >
            Yes
          </button>
          <button
            type="button"
            @click="isConfirmingReset = false"
            class="text-gray-400 hover:text-white cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>

    <!-- Main Interactive Card -->
    <div>
      <div class="sm:hidden flex items-center justify-between gap-2 mb-1.5 px-1">
        <div
          role="group"
          aria-label="Filter trigger phrases"
          class="inline-flex items-center gap-0.5 bg-gray-800/90 p-0.5 rounded-lg border border-gray-700"
        >
          <button
            type="button"
            @click="setTop10Mode(false)"
            :aria-pressed="!isTop10Only"
            class="px-2.5 py-1 rounded-md text-xs font-mono font-bold transition-all cursor-pointer select-none"
            :class="!isTop10Only
              ? 'bg-[#be185d] text-white shadow-xs'
              : 'text-gray-400 hover:text-white'"
          >
            All
          </button>
          <button
            type="button"
            @click="setTop10Mode(true)"
            :aria-pressed="isTop10Only"
            title="Focus on the 10 most important subjunctive trigger phrases"
            class="px-2.5 py-1 rounded-md text-xs font-mono font-bold transition-all cursor-pointer select-none"
            :class="isTop10Only
              ? 'bg-[#be185d] text-white shadow-xs'
              : 'text-gray-400 hover:text-white'"
          >
            Top 10
          </button>
        </div>

        <div class="flex items-center gap-2">
          <span
            class="text-xs font-mono font-bold text-gray-400 transition-all duration-300"
            :class="isStatsLoading ? 'blur-[4px] opacity-40 select-none' : ''"
          >
            {{ isStatsLoading ? `--/${baseItems.length} tested` : `${testedUniqueCount}/${baseItems.length} tested` }}
          </span>

          <template v-if="!isConfirmingReset">
            <button
              type="button"
              @click="isConfirmingReset = true"
              title="Reset testing status for all cards"
              aria-label="Reset testing status for all cards"
              class="p-1 rounded-lg text-gray-500 hover:text-red-400 hover:bg-gray-800/80 border border-transparent hover:border-gray-700 transition-colors cursor-pointer"
            >
              <ArrowUturnLeftIcon class="w-3.5 h-3.5" />
            </button>
          </template>
          <div
            v-else
            class="flex items-center gap-2 text-xs bg-gray-900/90 border border-red-900/60 px-2.5 py-1 rounded-lg"
          >
            <span class="text-gray-300">Are you sure?</span>
            <button
              type="button"
              @click="confirmResetAll"
              class="text-red-400 hover:text-red-300 font-semibold underline cursor-pointer"
            >
              Yes
            </button>
            <button
              type="button"
              @click="isConfirmingReset = false"
              class="text-gray-400 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>

      <div
        v-if="currentItem"
        @click="handleCardClick"
        class="relative min-h-[280px] sm:min-h-[320px] rounded-2xl border-2 p-6 sm:p-10 flex flex-col justify-center items-center text-center cursor-pointer transition-all duration-300"
        :class="isTop10Only
          ? 'bg-[#121826] border-[#be185d] shadow-[0_0_28px_-6px_rgba(190,24,93,0.45)] ring-1 ring-[#be185d]/30'
          : 'bg-[#182030] border-[#be185d]/60 hover:border-[#be185d] shadow-lg'"
      >
        <div
          v-if="isTop10Only"
          class="mb-4 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#be185d]/15 border border-[#be185d]/40 text-[10px] font-mono uppercase tracking-[0.18em] text-[#f43f5e]/90"
        >
          <span class="w-1.5 h-1.5 rounded-full bg-[#f43f5e]" />
          <span>Top 10 Focus</span>
        </div>
      <div class="w-full max-w-xl space-y-5">
        <!-- 1. English (always visible) -->
        <div class="space-y-1">
          <div class="text-[11px] font-mono uppercase tracking-widest text-gray-400">
            English
          </div>
          <div class="text-2xl sm:text-3xl font-black text-white leading-snug">
            {{ currentItem.english }}
          </div>
        </div>

        <!-- 2. Spanish (revealed at step 1+) -->
        <div
          class="pt-4 border-t border-gray-700/80 space-y-1 transition-all duration-150"
          :class="revealStep >= 1 ? 'blur-0 opacity-100' : 'blur-[5px] opacity-50 pointer-events-none select-none'"
          :aria-hidden="revealStep < 1"
        >
          <div class="flex items-center gap-2">
            <span class="text-[11px] font-mono uppercase tracking-widest text-white">
              Spanish
            </span>
            <button
              type="button"
              :tabindex="revealStep >= 1 ? 0 : -1"
              @click.stop="openGoogleExamples(currentItem.spanish)"
              title="Look up 3 examples in Google Search"
              class="ml-auto inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white border border-gray-700 text-[10px] font-mono transition-colors cursor-pointer"
            >
              <MagnifyingGlassIcon class="w-3 h-3" />
              <span>3 examples</span>
            </button>
          </div>
          <div class="text-2xl sm:text-3xl font-black text-[#f43f5e] leading-snug">
            {{ currentItem.spanish }}
          </div>
        </div>

        <!-- 3. Indicative (revealed at step 2+) -->
        <div
          class="pt-4 border-t border-gray-700/80 text-left space-y-1.5 transition-all duration-150"
          :class="revealStep >= 2 ? 'blur-0 opacity-100' : 'blur-[5px] opacity-50 pointer-events-none select-none'"
          :aria-hidden="revealStep < 2"
        >
          <div class="flex items-center gap-2">
            <span class="text-xs font-mono uppercase tracking-wider text-gray-400">
              Indicative:
            </span>
            <span
              :key="copiedTextField === 'indicative' ? `ind-${copyTriggerCount}` : 'ind-idle'"
              class="text-[11px] font-mono font-semibold text-white"
              :class="copiedTextField === 'indicative' ? 'animate-copied-fade' : 'opacity-0 pointer-events-none'"
              aria-live="polite"
            >
              text copied
            </span>
            <button
              type="button"
              :tabindex="revealStep >= 2 ? 0 : -1"
              @click.stop="openGoogleExamples(currentItem.indicative)"
              title="Look up 3 examples in Google Search"
              class="ml-auto inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white border border-gray-700 text-[10px] font-mono transition-colors cursor-pointer"
            >
              <MagnifyingGlassIcon class="w-3 h-3" />
              <span>3 examples</span>
            </button>
          </div>
          <div
            @click.stop="copySpanishText('indicative', currentItem.indicative)"
            title="Click to copy"
            class="text-base sm:text-lg font-semibold text-[#f43f5e] bg-gray-800/80 hover:bg-gray-800 px-3.5 py-2 rounded-lg transition-colors cursor-pointer"
            :class="[
              pulsingTextField === 'indicative' ? 'animate-copy-pulse' : '',
              revealStep < 2 ? 'truncate' : ''
            ]"
          >
            {{ currentItem.indicative }}
          </div>
        </div>

        <!-- 4. Subjunctive (revealed at step 3) -->
        <div
          class="pt-2 text-left space-y-1.5 transition-all duration-150"
          :class="revealStep >= 3 ? 'blur-0 opacity-100' : 'blur-[5px] opacity-50 pointer-events-none select-none'"
          :aria-hidden="revealStep < 3"
        >
          <div class="flex items-center gap-2">
            <span class="text-xs font-mono uppercase tracking-wider text-white">
              Subjunctive:
            </span>
            <span
              :key="copiedTextField === 'subjunctive' ? `sub-${copyTriggerCount}` : 'sub-idle'"
              class="text-[11px] font-mono font-semibold text-white"
              :class="copiedTextField === 'subjunctive' ? 'animate-copied-fade' : 'opacity-0 pointer-events-none'"
              aria-live="polite"
            >
              text copied
            </span>
            <button
              type="button"
              :tabindex="revealStep >= 3 ? 0 : -1"
              @click.stop="openGoogleExamples(currentItem.subjunctive)"
              title="Look up 3 examples in Google Search"
              class="ml-auto inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-gray-800 hover:bg-gray-700 text-white border border-gray-700 text-[10px] font-mono transition-colors cursor-pointer"
            >
              <MagnifyingGlassIcon class="w-3 h-3" />
              <span>3 examples</span>
            </button>
          </div>
          <div
            @click.stop="copySpanishText('subjunctive', currentItem.subjunctive)"
            title="Click to copy"
            class="text-base sm:text-lg font-bold text-[#f43f5e] bg-gray-700/40 hover:bg-gray-700/55 px-3.5 py-2 rounded-lg transition-colors cursor-pointer"
            :class="[
              pulsingTextField === 'subjunctive' ? 'animate-copy-pulse' : '',
              revealStep < 3 ? 'truncate' : ''
            ]"
          >
            {{ currentItem.subjunctive }}
          </div>
        </div>
        <!-- Random Subjunctive Verb Browser (visible at level 4) -->
        <div
          v-if="revealStep >= 3 && currentRandomVerb"
          @click.stop
          class="pt-6 mt-2 border-t border-gray-700/50 flex items-center justify-center gap-2 flex-wrap"
        >
          <div class="inline-flex items-stretch rounded-md border border-gray-700/70 bg-gray-800/50 overflow-hidden">
            <button
              type="button"
              @click.stop="prevRandomVerb"
              aria-label="Previous random subjunctive verb"
              class="flex items-center justify-center px-2 py-1 text-gray-400 hover:text-white hover:bg-gray-700/70 transition-colors cursor-pointer"
            >
              <ChevronLeftIcon class="w-3 h-3" />
            </button>

            <span class="min-w-[5.25rem] px-2.5 py-1 bg-white/[0.05] border-x border-gray-700/60 flex items-center justify-center text-center text-xs sm:text-sm font-normal text-[#f43f5e] select-text">
              {{ currentRandomVerb }}
            </span>

            <button
              type="button"
              @click.stop="nextRandomVerb"
              aria-label="Next random subjunctive verb"
              class="flex items-center justify-center px-2 py-1 text-gray-400 hover:text-white hover:bg-gray-700/70 transition-colors cursor-pointer"
            >
              <ChevronRightIcon class="w-3 h-3" />
            </button>
          </div>

          <button
            type="button"
            @click.stop="openGoogleExamples(currentRandomVerb)"
            title="Look up 3 examples in Google Search"
            class="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-gray-800/70 hover:bg-gray-700 text-gray-300 hover:text-white border border-gray-700/70 text-[10px] font-mono transition-colors cursor-pointer"
          >
            <MagnifyingGlassIcon class="w-3 h-3" />
            <span>3 examples</span>
          </button>
        </div>
      </div>
    </div>

      <div
        v-else
        class="min-h-[280px] sm:min-h-[320px] rounded-2xl bg-[#182030] border-2 border-[#be185d]/30 p-6 sm:p-10 shadow-lg"
      />
    </div>

    <!-- Navigation Buttons -->
    <div class="flex items-center justify-between gap-3">
      <button
        type="button"
        @click="prevItem"
        :disabled="!canGoPrev"
        class="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold bg-gray-800 text-white border border-gray-700 transition-all"
        :class="canGoPrev ? 'hover:bg-gray-700 cursor-pointer' : 'opacity-40 cursor-not-allowed'"
      >
        <ArrowLeftIcon class="w-4 h-4" />
        <span>Previous</span>
      </button>

      <button
        type="button"
        @click="reshuffleItem"
        :disabled="baseItems.length <= 1"
        title="Pick another card tested the same number of times"
        class="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold bg-gray-800 text-white border border-gray-700 transition-all"
        :class="baseItems.length > 1 ? 'hover:bg-gray-700 cursor-pointer' : 'opacity-40 cursor-not-allowed'"
      >
        <ArrowPathIcon class="w-4 h-4" />
        <span>Reshuffle</span>
      </button>

      <button
        type="button"
        @click="nextItem"
        class="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold bg-[#be185d] hover:bg-[#9d174d] text-white transition-all cursor-pointer"
      >
        <span>Next</span>
        <ArrowRightIcon class="w-4 h-4" />
      </button>
    </div>

    <!-- Show List Link & Table -->
    <div class="pt-2 space-y-4">
      <div class="flex justify-center">
        <button
          type="button"
          @click="toggleShowAllTable"
          class="text-sm font-semibold text-white/80 hover:text-white underline underline-offset-4 cursor-pointer transition-colors"
        >
          {{ showAllTable ? 'hide list of upcoming cards' : 'show list of upcoming cards' }}
        </button>
      </div>

      <div
        v-if="showAllTable"
        class="overflow-hidden rounded-2xl border border-gray-700/80 bg-[#182030] shadow-lg"
      >
        <!-- Search bar -->
        <div class="p-3 sm:p-4 border-b border-gray-700/80 bg-gray-900/40">
          <div class="relative flex items-center">
            <MagnifyingGlassIcon class="w-4 h-4 text-gray-400 absolute left-3 pointer-events-none" />
            <input
              ref="searchInputRef"
              v-model="searchQuery"
              type="text"
              placeholder="Search Spanish or English triggers (e.g. a menos que)..."
              class="w-full pl-9 pr-11 py-2 rounded-lg bg-gray-900/80 border border-gray-700 text-sm text-white placeholder-gray-400 focus:outline-none focus:border-[#be185d]"
            />
            <button
              v-if="searchQuery"
              type="button"
              @click="searchQuery = ''"
              aria-label="Clear search"
              class="absolute right-2 w-6 h-6 flex items-center justify-center rounded bg-gray-600/80 hover:bg-gray-500 text-gray-100 hover:text-white transition-colors cursor-pointer"
            >
              <XMarkIcon class="w-4 h-4" />
            </button>
          </div>
        </div>

        <div
          v-if="orderedShowAllItems.length === 0"
          class="hidden sm:block px-5 py-8 text-center text-sm text-gray-400"
        >
          No matching cards found.
        </div>

        <!-- Desktop table -->
        <table v-else class="hidden sm:table w-full text-left border-collapse">
          <thead>
            <tr class="border-b border-gray-700/80 bg-gray-900/50 text-[11px] font-mono uppercase tracking-wider text-gray-400">
              <th class="px-5 py-3">Spanish</th>
              <th class="px-5 py-3">English</th>
              <th class="px-5 py-3 text-right">Tested</th>
              <th class="px-5 py-3 text-right">Examples</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-800/80">
            <tr
              v-for="item in orderedShowAllItems"
              :key="getItemKey(item)"
              @click="!item.todo && selectFromList(item)"
              class="transition-colors"
              :class="item.todo
                ? 'bg-amber-500/5 cursor-default'
                : currentItem && getItemKey(item) === getItemKey(currentItem)
                  ? 'bg-[#be185d]/20 border-l-4 border-l-[#be185d] cursor-pointer'
                  : 'hover:bg-gray-800/60 cursor-pointer'"
            >
              <td class="px-5 py-3 text-sm sm:text-base font-normal">
                <template v-if="searchQuery.trim()">
                  <span
                    v-for="(seg, sIdx) in getHighlightSegments(item.spanish, searchQuery)"
                    :key="sIdx"
                    :class="seg.match ? 'font-medium text-white bg-white/15 rounded' : 'text-white/50'"
                  >{{ seg.text }}</span>
                </template>
                <span v-else class="text-gray-300">{{ item.spanish }}</span>
              </td>
              <td class="px-5 py-3 text-sm sm:text-base font-normal">
                <span
                  v-if="item.todo"
                  class="inline-block px-2 py-0.5 text-[11px] font-mono uppercase tracking-wider rounded bg-amber-500/20 text-amber-300"
                >
                  to import
                </span>
                <template v-else-if="searchQuery.trim()">
                  <span
                    v-for="(seg, sIdx) in getHighlightSegments(item.english, searchQuery)"
                    :key="sIdx"
                    :class="seg.match ? 'font-medium text-white bg-white/15 rounded' : 'text-white/50'"
                  >{{ seg.text }}</span>
                </template>
                <span v-else class="text-gray-300">{{ item.english }}</span>
              </td>
              <td v-if="item.todo" colspan="2" class="px-5 py-3 text-right whitespace-nowrap">
                <button
                  v-if="firstVisibleTodoKey === getItemKey(item)"
                  type="button"
                  @click.stop="copyImportPrompt(item)"
                  title="Copy import prompt to clipboard"
                  class="inline-flex items-center gap-1 px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white border border-gray-700 text-[10px] font-mono transition-colors cursor-pointer"
                >
                  <CheckIcon v-if="copiedPromptKey === getItemKey(item)" class="w-3 h-3 text-emerald-400" />
                  <ClipboardDocumentIcon v-else class="w-3 h-3" />
                  <span>{{ copiedPromptKey === getItemKey(item) ? 'Copied!' : 'copy import prompt' }}</span>
                </button>
              </td>
              <template v-else>
                <td class="px-5 py-3 text-right whitespace-nowrap">
                  <span
                    class="text-xs font-mono text-gray-400/70 transition-all duration-300"
                    :class="isStatsLoading ? 'blur-[4px] opacity-40 select-none' : ''"
                  >
                    {{ isStatsLoading ? '--×' : `${getTestedCount(item)}×` }}
                  </span>
                </td>
                <td class="px-5 py-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    @click.stop="openGoogleExamples(item.spanish)"
                    title="Look up 3 examples in Google Search"
                    class="inline-flex items-center gap-1 px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white border border-gray-700 text-[10px] font-mono transition-colors cursor-pointer"
                  >
                    <MagnifyingGlassIcon class="w-3 h-3" />
                    <span>3 examples</span>
                  </button>
                </td>
              </template>
            </tr>
          </tbody>
        </table>

        <!-- Mobile stacked layout -->
        <div
          v-if="mobileShowAllItems.length === 0"
          class="sm:hidden px-5 py-8 text-center text-sm text-gray-400"
        >
          No matching cards found.
        </div>
        <div
          v-else
          class="sm:hidden divide-y divide-gray-800/80"
        >
          <div
            v-for="item in mobileShowAllItems"
            :key="getItemKey(item)"
            @click="selectFromList(item)"
            class="px-4 py-3 space-y-1.5 transition-colors cursor-pointer"
            :class="currentItem && getItemKey(item) === getItemKey(currentItem)
              ? 'bg-[#be185d]/20 border-l-4 border-l-[#be185d]'
              : 'hover:bg-gray-800/60'"
          >
            <div class="flex items-start justify-between gap-2">
              <div class="text-sm font-normal leading-snug">
                <template v-if="searchQuery.trim()">
                  <span
                    v-for="(seg, sIdx) in getHighlightSegments(item.spanish, searchQuery)"
                    :key="sIdx"
                    :class="seg.match ? 'font-medium text-white bg-white/15 rounded' : 'text-white/50'"
                  >{{ seg.text }}</span>
                </template>
                <span v-else class="text-gray-300">{{ item.spanish }}</span>
              </div>
              <div class="shrink-0 flex items-center gap-2">
                <span
                  class="text-[11px] font-mono text-gray-400/70 transition-all duration-300"
                  :class="isStatsLoading ? 'blur-[4px] opacity-40 select-none' : ''"
                >
                  {{ isStatsLoading ? '--×' : `${getTestedCount(item)}×` }}
                </span>
                <button
                  type="button"
                  @click.stop="openGoogleExamples(item.spanish)"
                  title="Look up 3 examples in Google Search"
                  class="inline-flex items-center gap-1 px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white border border-gray-700 text-[10px] font-mono transition-colors cursor-pointer"
                >
                  <MagnifyingGlassIcon class="w-3 h-3" />
                  <span>3 examples</span>
                </button>
              </div>
            </div>
            <div class="text-xs font-normal italic leading-snug text-white/60">
              <template v-if="searchQuery.trim()">
                <span
                  v-for="(seg, sIdx) in getHighlightSegments(item.english, searchQuery)"
                  :key="sIdx"
                  :class="seg.match ? 'font-medium text-white bg-white/15 rounded not-italic' : 'text-white/40'"
                >{{ seg.text }}</span>
              </template>
              <span v-else class="text-white/60">{{ item.english }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
@keyframes copy-area-pulse {
  0% {
    box-shadow: 0 0 0 rgba(255, 255, 255, 0);
  }
  25% {
    box-shadow: 0 0 12px rgba(255, 255, 255, 0.35);
  }
  100% {
    box-shadow: 0 0 0 rgba(255, 255, 255, 0);
  }
}

.animate-copy-pulse {
  animation: copy-area-pulse 0.28s ease-out both;
}

@keyframes copied-fade-out {
  0% {
    opacity: 1;
  }
  100% {
    opacity: 0;
  }
}

.animate-copied-fade {
  animation: copied-fade-out 2s ease-out forwards;
}
</style>
