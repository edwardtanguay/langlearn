<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { languageColors, getLanguageColor, getLanguageContrastTextColor } from '~/utils/languageColors'
import { getAllowedLanguages, isActivityVisible } from '~/utils/allowedLanguages'
import { DEFAULT_POPULAR_PAGES } from '~/utils/pageCatalog'

useHead({
  title: 'LangLearn - Flashcards Practice',
  meta: [
    { name: 'description', content: 'Practice and test your language flashcards with high-precision ranking.' }
  ]
})

const route = useRoute()
const router = useRouter()
const fromPronunciation = ref(route.query.from === 'pronunciation')

const config = useRuntimeConfig()
const isBypass = config.public.bypassAuth

const auth = !isBypass ? useAuth() : null
const loggedIn = computed(() => isBypass ? true : (auth?.loggedIn ?? false))
const { userPoints } = useCurrentUser()
const user = computed(() => isBypass ? { given_name: 'Local', family_name: 'Developer', email: 'local.developer@example.com', picture: null } : (auth?.user ?? null))

interface Tag {
  id: string
  abbreviation: string
  description?: string
  _count?: {
    flashcards: number
  }
}

interface FlashcardTag {
  tag: Tag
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
  memoryHook: string | null
  nextTestTime?: string | Date | null
  createdAt?: string | Date | null
  tags: FlashcardTag[]
}

// State
const searchQuery = ref('')
const isSearching = ref(false)
const testQueue = ref<Flashcard[]>([])
const nextPrefetchedCards = ref<Flashcard[]>([])
const searchResults = ref<Flashcard[]>([])
const allTags = ref<Tag[]>([])
const isLoadingQueue = ref(true)
const isSearchPending = ref(false)
const isInitialLoading = useState('isInitialLoading', () => true)

// Submenu tab: Learn vs Manage
const SUBTAB_STORAGE_KEY = 'langlearn_flashcards_subtab'
const activeSubTab = ref<'learn' | 'browse'>(
  route.query.tab === 'browse' || route.query.tab === 'manage'
    ? 'browse'
    : route.query.tab === 'learn'
      ? 'learn'
      : 'learn'
)

function setActiveSubTab(tab: 'learn' | 'browse') {
  activeSubTab.value = tab
  if (import.meta.client) {
    try {
      localStorage.setItem(SUBTAB_STORAGE_KEY, tab)
    } catch {
      // Ignore storage errors
    }
  }
}

// Batch Testing State & Strategies
type StrategyId = 'all' | 'last_imported' | 'most_important' | 'review_learned'

interface BatchSlot {
  id: string
  slotIndex: number
  unsuccessfulCount: number
  status: 'untested' | 'testing' | 'learned' | 'parked' | 'deleted'
  language?: string
}

interface BatchLanguageItem {
  code: string
  name: string
  count: number
  isPartial?: boolean
}

const batchSlots = ref<BatchSlot[]>([])
const selectedStrategy = ref<StrategyId>('last_imported')
const selectedLanguage = ref<string>('all')
const availableLanguages = ref<BatchLanguageItem[]>([])
const isLoadingLanguages = ref(true)
const userGroupSize = ref(7)
const totalAvailableMatching = ref(0)
const learnedInBatchCount = ref(0)
const totalInBatch = ref(7)
const isBatchComplete = ref(false)
const currentBatchAllCards = ref<Flashcard[]>([])
const lastCompletedBatchCardIds = ref<string[]>([])
let activeBatchRequestId = 0

// Random activities & Daily goal
const allActivities = [
  { title: 'French Verbs', path: '/activities/french-verbs' },
  { title: 'Spanish Verbs', path: '/activities/spanish-verbs' },
  { title: 'Italian Verbs', path: '/activities/italian-verbs' },
  { title: 'Language Basics', path: '/activities/language-basics' },
  { title: 'Pronunciation Practice', path: '/activities/pronunciation-practice' },
  { title: 'Correction Journal', path: '/activities/correction-journal' },
  { title: 'Drag/Drop Highlighted Words', path: '/activities/starred-texts' },
  { title: 'Learn à/de', path: '/activities/learn-a-de' },
  { title: 'Gemini Quiz Prompts', path: '/activities/gemini-quiz' }
]
const allowedUserLanguages = ref<Set<string> | null>(null)
const currentBatchRandomActivities = ref<Array<{ title: string; path: string }>>([])
const batchCompleteRandomActivities = ref<Array<{ title: string; path: string }>>([])
const topVisitedPages = ref<Array<{ path: string; title: string; count?: number }>>([])
const userDailyGoal = ref(50)

async function fetchTopVisitedPages() {
  if (!loggedIn.value) return
  try {
    const res = await $fetch<{ pages: Array<{ path: string; title: string; count: number }> }>('/api/page-visits/top?limit=6')
    topVisitedPages.value = res?.pages || []
  } catch {
    // Ignore errors, fallback defaults will be used
  }
}

const EXCLUDED_BOTTOM_LINK_PATHS = new Set(['/about', '/import'])

const topSixPopularLinks = computed(() => {
  const result: Array<{ path: string; title: string }> = []
  const seen = new Set<string>()
  const isExcluded = (path: string) =>
    EXCLUDED_BOTTOM_LINK_PATHS.has(path) || path.startsWith('/about/') || path.startsWith('/import/')
  for (const p of topVisitedPages.value) {
    if (!isExcluded(p.path) && !seen.has(p.path) && isActivityVisible(p.path, allowedUserLanguages.value)) {
      seen.add(p.path)
      result.push({ path: p.path, title: p.title })
      if (result.length >= 6) return result
    }
  }
  for (const fallback of DEFAULT_POPULAR_PAGES) {
    if (!isExcluded(fallback.path) && !seen.has(fallback.path) && isActivityVisible(fallback.path, allowedUserLanguages.value)) {
      seen.add(fallback.path)
      result.push(fallback)
      if (result.length >= 6) return result
    }
  }
  return result
})

function pickRandomActivitiesForBatch() {
  const eligible = allActivities.filter(act => isActivityVisible(act.path, allowedUserLanguages.value))
  const shuffled = [...eligible].sort(() => Math.random() - 0.5)
  currentBatchRandomActivities.value = shuffled.slice(0, 3)
  batchCompleteRandomActivities.value = [shuffled[0]!, shuffled[1]!]
}

const allowedActivities = computed(() =>
  allActivities.filter(act => isActivityVisible(act.path, allowedUserLanguages.value))
)

interface TagSummary {
  id: string
  abbreviation: string
  _count?: { flashcards: number }
}
const availableTags = ref<TagSummary[]>([])
const isLoadingTags = ref(false)
const selectedTag = ref<string | null>(null)
const tagFilter = ref<'unlearned' | 'all'>('unlearned')

function setTagFilter(mode: 'unlearned' | 'all') {
  if (tagFilter.value === mode) return
  tagFilter.value = mode
  if (selectedTag.value && !isBatchComplete.value) {
    onStrategyChange()
  } else if (selectedTag.value) {
    fetchBatchLanguages()
  }
}

async function fetchAvailableTags() {
  if (availableTags.value.length === 0) isLoadingTags.value = true
  try {
    const tags = await $fetch<TagSummary[]>('/api/tags')
    availableTags.value = (tags || []).filter(t => (t._count?.flashcards ?? 0) > 0)
  } catch (err) {
    console.error('Failed to fetch tags for batch complete:', err)
  } finally {
    isLoadingTags.value = false
  }
}

const hasReachedDailyGoal = computed(() => {
  const reviewed = cardStats.value?.todayReviewedCount ?? 0
  return reviewed >= userDailyGoal.value
})

const dailyGoalPercentage = computed(() => {
  const reviewed = cardStats.value?.todayReviewedCount ?? 0
  if (userDailyGoal.value <= 0) return 0
  return Math.min(100, Math.round((reviewed / userDailyGoal.value) * 100))
})

const sortedTagGroups = computed(() =>
  availableTags.value
    .filter(t => (t._count?.flashcards ?? 0) > 0)
    .sort((a, b) => a.abbreviation.localeCompare(b.abbreviation, undefined, { sensitivity: 'base' }))
)

const batchCompleteTags = computed(() =>
  sortedTagGroups.value.filter(t => (t._count?.flashcards ?? 0) > 3)
)

const effectiveStrategyKey = computed(() =>
  selectedTag.value ? `tag:${selectedTag.value}:${tagFilter.value}` : selectedStrategy.value
)

const batchCompleteDestinations = computed(() => [
  ...allowedActivities.value,
  { title: 'Links', path: '/links' },
  { title: 'Import', path: '/import' },
  { title: 'Profile', path: '/profile' }
])

const batchCompleteSelection = ref<string>('last_imported')
const isBatchCompleteGroupDropdownOpen = ref(false)
const batchCompleteGroupDropdownRef = ref<HTMLElement | null>(null)
const batchCompleteLanguage = ref<string>('all')
const isBatchCompleteLanguageDropdownOpen = ref(false)
const batchCompleteLanguageDropdownRef = ref<HTMLElement | null>(null)
const batchCompleteActivityPath = ref<string>('')
const batchCompleteGroupSize = ref<number>(7)
const isStartingNextBatch = ref(false)

function stepBatchCompleteGroupSize(delta: number) {
  const current = Number(batchCompleteGroupSize.value) || 7
  batchCompleteGroupSize.value = Math.max(1, Math.min(7, current + delta))
}

const selectedBatchCompleteGroupLabel = computed(() => {
  const sel = batchCompleteSelection.value
  if (sel.startsWith('tag:')) {
    const abbr = sel.slice(4)
    const tag = sortedTagGroups.value.find(t => t.abbreviation === abbr)
      || availableTags.value.find(t => t.abbreviation === abbr)
    return tag ? `TAG: ${tag.abbreviation} (${tag._count?.flashcards ?? 0})` : `TAG: ${abbr}`
  }
  const strat = strategyOptions.find(opt => opt.id === sel)
  return strat ? strat.label : 'Newly imported untested'
})

function selectBatchCompleteGroup(value: string) {
  batchCompleteSelection.value = value
  isBatchCompleteGroupDropdownOpen.value = false
}

function selectBatchCompleteLanguage(code: string) {
  batchCompleteLanguage.value = code
  isBatchCompleteLanguageDropdownOpen.value = false
}

const selectedBatchCompleteLanguageLabel = computed(() => {
  if (batchCompleteLanguage.value === 'all') {
    const countStr = totalAvailableMatching.value < userGroupSize.value
      ? `${totalAvailableMatching.value} of ${userGroupSize.value} cards`
      : `${totalAvailableMatching.value}`
    return `All languages (${countStr})`
  }
  const item = availableLanguages.value.find(l => l.code === batchCompleteLanguage.value)
  if (!item) return batchCompleteLanguage.value.toUpperCase()
  const countStr = item.isPartial ? `${item.count} of ${userGroupSize.value} cards` : `${item.count}`
  return `${item.name} (${countStr})`
})

function onBatchCompleteActivitySelect() {
  if (!batchCompleteActivityPath.value) return
  const target = batchCompleteActivityPath.value
  batchCompleteActivityPath.value = ''
  navigateTo(target)
}

async function startBatchFromComplete() {
  if (isStartingNextBatch.value) return
  isStartingNextBatch.value = true
  isLoadingQueue.value = true
  isBatchComplete.value = false
  learnedInBatchCount.value = 0
  // Keep existing slots until new batch loads to prevent layout jump
  const selection = batchCompleteSelection.value
  selectedLanguage.value = batchCompleteLanguage.value
  if (selection.startsWith('tag:')) {
    selectedTag.value = selection.slice(4)
  } else {
    selectedTag.value = null
    selectedStrategy.value = selection as StrategyId
  }
  const newGroupSize = Math.max(1, Math.min(7, Number(batchCompleteGroupSize.value) || 7))
  batchCompleteGroupSize.value = newGroupSize

  const reqId = ++activeBatchRequestId
  try {
    if (newGroupSize !== userGroupSize.value) {
      userGroupSize.value = newGroupSize
      try {
        await $fetch('/api/user/profile', {
          method: 'POST',
          body: { testingGroupSize: newGroupSize }
        })
      } catch (err) {
        console.error('Failed to save testingGroupSize:', err)
      }
    }

    await Promise.all([
      fetchBatchLanguages(reqId),
      fetchBatch(true, true, reqId)
    ])
  } finally {
    isStartingNextBatch.value = false
  }
}

const strategyOptions = [
  { id: 'all', label: 'All' },
  { id: 'last_imported', label: 'Newly imported untested' },
  { id: 'most_important', label: 'Most important unlearned' },
  { id: 'review_learned', label: 'Most important learned' }
] as const

const currentStrategyExplainer = computed(() => {
  if (selectedTag.value) {
    return `Practicing flashcards tagged with "${selectedTag.value}".`
  }
  switch (selectedStrategy.value) {
    case 'all':
      return "Practicing all of your active flashcards regardless of status."
    case 'last_imported':
      return "Testing newly imported cards that haven't been tested yet."
    case 'most_important':
      return "Practicing your highest-ranked unlearned flashcards."
    case 'review_learned':
      return "Refreshing flashcards you previously marked as learned."
    default:
      return "Practicing your flashcards in focused batches."
  }
})

// Search & Controls toggle: collapsed by default on both desktop and mobile
const showControls = ref(false)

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

const cardStatusLabel = computed(() => {
  if (!currentCard.value) return ''
  const slot = batchSlots.value.find(s => s.id === currentCard.value?.id)
  let label = ''
  if (slot) {
    if (slot.status === 'learned') label = 'learned'
    else if (slot.status === 'testing') label = 'currently testing'
    else if (slot.status === 'parked') label = 'parked'
    else if (slot.status === 'untested') {
      const cardSt = currentCard.value.status?.toLowerCase() || ''
      label = cardSt === 'learned' ? 'learned' : 'untested'
    }
  }
  if (!label) {
    const st = currentCard.value.status?.toLowerCase() || ''
    if (st === 'learned') label = 'learned'
    else if (st === 'learning') label = 'currently testing'
    else label = st
  }
  return label.toUpperCase()
})

function handleCardFlip() {
  if (isEditing.value) return
  const selection = window.getSelection()?.toString().trim()
  if (selection) return
  isFlipped.value = !isFlipped.value
}

function toggleFirstLetter(text: string): string {
  if (!text) return text
  const match = text.match(/\p{L}/u)
  if (!match || match.index === undefined) return text
  const idx = match.index
  const char = text[idx]
  if (!char) return text
  const isUpper = char === char.toUpperCase() && char !== char.toLowerCase()
  const toggled = isUpper ? char.toLowerCase() : char.toUpperCase()
  return text.slice(0, idx) + toggled + text.slice(idx + 1)
}

const frontActionMessage = ref<string | null>(null)
let frontActionTimeout: ReturnType<typeof setTimeout> | null = null

function showFrontActionNote(msg: string) {
  frontActionMessage.value = msg
  if (frontActionTimeout) clearTimeout(frontActionTimeout)
  frontActionTimeout = setTimeout(() => {
    frontActionMessage.value = null
  }, 2000)
}

const backActionMessage = ref<string | null>(null)
let backActionTimeout: ReturnType<typeof setTimeout> | null = null

function showBackActionNote(msg: string) {
  backActionMessage.value = msg
  if (backActionTimeout) clearTimeout(backActionTimeout)
  backActionTimeout = setTimeout(() => {
    backActionMessage.value = null
  }, 2000)
}

function cleanPunctuationFromEnds(text: string): string {
  if (!text) return ''
  return text.replace(/;/g, ',').replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, '').trim()
}

async function cleanCurrentCardFront() {
  if (!currentCard.value) return
  showFrontActionNote('removes punctuation on either side of text')
  const original = currentCard.value.front
  const cleaned = cleanPunctuationFromEnds(original)
  if (cleaned === original) {
    return
  }
  currentCard.value.front = cleaned
  editFront.value = cleaned

  try {
    await $fetch(`/api/flashcards/${currentCard.value.id}`, {
      method: 'PUT',
      body: {
        front: currentCard.value.front,
        back: currentCard.value.back,
        pronunciation: currentCard.value.pronunciation,
        memoryHook: currentCard.value.memoryHook
      }
    })
  } catch (err) {
    console.error('Failed to save cleaned front text:', err)
  }
}

async function toggleCurrentCardFirstLetter() {
  if (!currentCard.value) return
  if (!isFlipped.value) {
    const updated = toggleFirstLetter(currentCard.value.front)
    currentCard.value.front = updated
    editFront.value = updated
    showFrontActionNote('toggles first letter lowercase/uppercase')
  } else {
    const updated = toggleFirstLetter(currentCard.value.back)
    currentCard.value.back = updated
    editBack.value = updated
    showBackActionNote('toggles first letter lowercase/uppercase')
  }
  try {
    await $fetch(`/api/flashcards/${currentCard.value.id}`, {
      method: 'PUT',
      body: {
        front: currentCard.value.front,
        back: currentCard.value.back,
        pronunciation: currentCard.value.pronunciation,
        memoryHook: currentCard.value.memoryHook
      }
    })
  } catch (err) {
    console.error('Failed to toggle first letter:', err)
  }
}

function handleOpenExamplesFromWord(word: string) {
  if (!currentCard.value) return
  const targetCode = currentCard.value.backLanguage || 'fr'
  const sourceCode = currentCard.value.frontLanguage || 'en'
  const targetName = (languageNames[targetCode] || targetCode).toLowerCase()
  const sourceName = (languageNames[sourceCode] || sourceCode).toLowerCase()
  const query = `create 3 examples in ${targetName} with "${word}", give translation in ${sourceName}, but all explanations and meta-language is in ${targetName}`
  const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`
  window.open(url, '_blank')
}

const isLanguageDropdownOpen = ref(false)
const languageDropdownRef = ref<HTMLElement | null>(null)

const isStrategyDropdownOpen = ref(false)
const strategyDropdownRef = ref<HTMLElement | null>(null)

function toggleLanguageDropdown() {
  if (isLoadingLanguages.value) return
  isStrategyDropdownOpen.value = false
  isLanguageDropdownOpen.value = !isLanguageDropdownOpen.value
}

function selectLanguageOption(code: string) {
  selectedLanguage.value = code
  isLanguageDropdownOpen.value = false
  onLanguageChange()
}

function toggleStrategyDropdown() {
  isLanguageDropdownOpen.value = false
  isStrategyDropdownOpen.value = !isStrategyDropdownOpen.value
}

function selectStrategyOption(strategyId: StrategyId) {
  selectedTag.value = null
  selectedStrategy.value = strategyId
  isStrategyDropdownOpen.value = false
  onStrategyChange()
}

function selectTagOption(tagAbbreviation: string) {
  selectedTag.value = tagAbbreviation
  isStrategyDropdownOpen.value = false
  onStrategyChange()
}

const selectedStrategyLabel = computed(() => {
  if (selectedTag.value) {
    const tag = sortedTagGroups.value.find(t => t.abbreviation === selectedTag.value)
      || availableTags.value.find(t => t.abbreviation === selectedTag.value)
    const count = tag?._count?.flashcards
    return count !== undefined ? `TAG: ${selectedTag.value} (${count})` : `TAG: ${selectedTag.value}`
  }
  const item = strategyOptions.find(opt => opt.id === selectedStrategy.value)
  return item ? item.label : 'Newly imported untested'
})

function handleClickOutsideDropdowns(e: MouseEvent) {
  const target = e.target as Node
  if (languageDropdownRef.value && !languageDropdownRef.value.contains(target)) {
    isLanguageDropdownOpen.value = false
  }
  if (strategyDropdownRef.value && !strategyDropdownRef.value.contains(target)) {
    isStrategyDropdownOpen.value = false
  }
  if (batchCompleteGroupDropdownRef.value && !batchCompleteGroupDropdownRef.value.contains(target)) {
    isBatchCompleteGroupDropdownOpen.value = false
  }
  if (batchCompleteLanguageDropdownRef.value && !batchCompleteLanguageDropdownRef.value.contains(target)) {
    isBatchCompleteLanguageDropdownOpen.value = false
  }
}

const selectedLanguageLabel = computed(() => {
  if (selectedLanguage.value === 'all') {
    const countStr = totalAvailableMatching.value < userGroupSize.value
      ? `${totalAvailableMatching.value} of ${userGroupSize.value} cards`
      : `${totalAvailableMatching.value}`
    return `All languages (${countStr})`
  }
  const item = availableLanguages.value.find(l => l.code === selectedLanguage.value)
  if (!item) return 'All languages'
  const countStr = item.isPartial ? `${item.count} of ${userGroupSize.value} cards` : `${item.count}`
  return `${item.name} (${countStr})`
})

const languageNames: Record<string, string> = {
  en: 'ENGLISH',
  fr: 'FRENCH',
  de: 'GERMAN',
  es: 'SPANISH',
  it: 'ITALIAN',
  nl: 'DUTCH',
  pl: 'POLISH',
  ru: 'RUSSIAN',
  is: 'ICELANDIC',
  da: 'DANISH',
  el: 'GREEK'
}

const currentQueueIndex = ref(0)
const isFlipped = ref(false)
const sliderValue = ref(2.5)
const cardAnimState = ref<'idle' | 'exiting' | 'entering'>('idle')
const isEditing = ref(false)
const editFront = ref('')
const editBack = ref('')
const editPronunciation = ref('')
const editMemoryHook = ref('')
const isSavingEdit = ref(false)
const isAddingTag = ref(false)
const newTagValue = ref('')
let rankDebounceTimer: ReturnType<typeof setTimeout> | null = null
let tagsDebounceTimer: ReturnType<typeof setTimeout> | null = null
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null
let headerDebounceTimer: ReturnType<typeof setTimeout> | null = null
let currentSearchId = 0

const savingFields = ref<Record<string, boolean>>({})

// Fetch all available tags
async function fetchTags() {
  try {
    const tags = await $fetch<Tag[]>('/api/tags')
    allTags.value = tags
    availableTags.value = (tags || []).filter((t: any) => (t._count?.flashcards ?? 0) > 0)
  } catch (err) {
    console.error('Failed to load tags:', err)
  }
}

// Fetch available languages that have >= userGroupSize cards for the active strategy
async function fetchBatchLanguages(reqId?: number) {
  const thisReqId = reqId ?? activeBatchRequestId
  isLoadingLanguages.value = true
  try {
    const tagQuery = selectedTag.value ? `&tag=${encodeURIComponent(selectedTag.value)}&tagFilter=${tagFilter.value}` : ''
    const res = await $fetch<{
      languages: BatchLanguageItem[]
      threshold: number
      totalAvailable: number
    }>(`/api/flashcards/batch-languages?strategy=${selectedStrategy.value}${tagQuery}`)

    if (thisReqId !== activeBatchRequestId) return

    availableLanguages.value = res.languages || []
    if (res.threshold) userGroupSize.value = res.threshold === 10 ? 7 : res.threshold
    totalAvailableMatching.value = res.totalAvailable || 0

    // If current selected language is not in available languages and not 'all', fallback to 'all'
    if (selectedLanguage.value !== 'all' && !availableLanguages.value.some(l => l.code === selectedLanguage.value)) {
      selectedLanguage.value = 'all'
      fetchBatch(false, true, thisReqId)
    }
  } catch (err) {
    if (thisReqId === activeBatchRequestId) {
      console.error('Failed to load batch languages:', err)
    }
  } finally {
    if (thisReqId === activeBatchRequestId) {
      isLoadingLanguages.value = false
    }
  }
}

function saveBatchStateSnapshot(payload?: {
  slots?: BatchSlot[]
  queueIds?: string[]
  allCardIds?: string[]
  currentCardId?: string | null
  learnedInBatchCount?: number
  totalInBatch?: number
  isBatchComplete?: boolean
}) {
  if (!loggedIn.value || import.meta.server) return
  const slots = payload?.slots ?? batchSlots.value
  const queueIds = payload?.queueIds ?? testQueue.value.map(c => c.id)
  const allCardIds = payload?.allCardIds ?? currentBatchAllCards.value.map(c => c.id)
  const currentCardId = payload && 'currentCardId' in payload ? payload.currentCardId : (currentCard.value?.id ?? null)
  const learnedCount = payload?.learnedInBatchCount ?? learnedInBatchCount.value
  const totalCount = payload?.totalInBatch ?? totalInBatch.value
  const complete = payload?.isBatchComplete ?? isBatchComplete.value

  fetch('/api/flashcards/batch-state', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify({
      strategy: effectiveStrategyKey.value,
      language: selectedLanguage.value,
      slots,
      queueIds,
      allCardIds,
      currentCardId,
      learnedInBatchCount: learnedCount,
      totalInBatch: totalCount,
      isBatchComplete: complete
    })
  }).catch((err) => {
    console.error('Failed to persist flashcard batch state:', err)
  })
}

// Fetch active batch of flashcards
async function fetchBatch(excludePrevious: boolean = false, ignoreRouteId: boolean = false, reqId?: number) {
  const thisReqId = reqId ?? ++activeBatchRequestId
  isLoadingQueue.value = true
  isBatchComplete.value = false
  pickRandomActivitiesForBatch()

  const minDelay = new Promise(resolve => setTimeout(resolve, 150))
  try {
    const cardIdFromRoute = !ignoreRouteId ? (route.params.id as string | undefined) : undefined

    const excludeParam = excludePrevious && lastCompletedBatchCardIds.value.length > 0
      ? `&excludeIds=${encodeURIComponent(lastCompletedBatchCardIds.value.join(','))}`
      : ''
    const langParam = selectedLanguage.value && selectedLanguage.value !== 'all'
      ? `&language=${encodeURIComponent(selectedLanguage.value)}`
      : ''

    const tagParam = selectedTag.value ? `&tag=${encodeURIComponent(selectedTag.value)}&tagFilter=${tagFilter.value}` : ''
    const batchUrl = `/api/flashcards/batch?strategy=${selectedStrategy.value}${langParam}${excludeParam}${tagParam}`

    if (cardIdFromRoute) {
      try {
        const [specificCard, restQueue] = await Promise.all([
          $fetch<Flashcard>(`/api/flashcards/${cardIdFromRoute}`),
          $fetch<Flashcard[]>(batchUrl),
          minDelay
        ])
        if (thisReqId !== activeBatchRequestId) return

        // Always clean the address bar to /flashcards so future reloads pull the active batch cleanly
        if (typeof window !== 'undefined' && window.history) {
          window.history.replaceState(null, '', '/flashcards')
        }

        // Only pin specificCard if it matches the active strategy or arrived from pronunciation
        const isEligibleForStrategy = specificCard && (
          fromPronunciation.value || selectedStrategy.value !== 'last_imported' || (specificCard.status === 'LEARNING' && !specificCard.nextTestTime)
        )

        if (isEligibleForStrategy && specificCard.id) {
          const otherCards = (restQueue || []).filter(c => c.id !== specificCard.id)
          testQueue.value = [specificCard, ...otherCards]
          currentBatchAllCards.value = [...testQueue.value]
          batchSlots.value = testQueue.value.map((c, i) => ({
            id: c.id,
            language: c.backLanguage || c.frontLanguage || 'fr',
            slotIndex: i,
            unsuccessfulCount: 0,
            status: 'untested'
          }))
          currentQueueIndex.value = 0
          if (fromPronunciation.value) {
            isFlipped.value = true
          } else {
            isFlipped.value = false
          }
          learnedInBatchCount.value = 0
          totalInBatch.value = testQueue.value.length
          sliderValue.value = specificCard.rank
          if (testQueue.value.length > 0 && userGroupSize.value === 7) {
            userGroupSize.value = testQueue.value.length
          }
          saveBatchStateSnapshot({
            currentCardId: specificCard.id,
            isBatchComplete: false
          })
          return
        }
      } catch (e) {
        console.error('Failed to load specific card from permalink ID:', e)
      }
    }

    // Try restoring saved in-progress batch state unless starting a fresh next batch
    if (!excludePrevious && !cardIdFromRoute) {
      try {
        const [savedState] = await Promise.all([
          $fetch<{
            found: boolean
            slots?: BatchSlot[]
            queueCards?: Flashcard[]
            allCards?: Flashcard[]
            currentCardId?: string | null
            learnedInBatchCount?: number
            totalInBatch?: number
          }>(`/api/flashcards/batch-state?strategy=${encodeURIComponent(effectiveStrategyKey.value)}&language=${encodeURIComponent(selectedLanguage.value)}`),
          minDelay
        ])

        if (thisReqId !== activeBatchRequestId) return

        if (savedState?.found && savedState.queueCards && savedState.queueCards.length > 0 && savedState.slots && savedState.slots.length > 0) {
          testQueue.value = savedState.queueCards
          currentBatchAllCards.value = savedState.allCards || [...savedState.queueCards]
          batchSlots.value = savedState.slots
          const restoredIdx = savedState.currentCardId
            ? testQueue.value.findIndex(c => c.id === savedState.currentCardId)
            : 0
          currentQueueIndex.value = restoredIdx !== -1 ? restoredIdx : 0
          isFlipped.value = false
          learnedInBatchCount.value = savedState.learnedInBatchCount ?? 0
          totalInBatch.value = savedState.totalInBatch ?? savedState.slots.length
          if (savedState.slots.length > 0 && userGroupSize.value === 7) {
            userGroupSize.value = savedState.slots.length
          }
          const activeCard = testQueue.value[currentQueueIndex.value]
          if (activeCard) {
            sliderValue.value = activeCard.rank
          }
          return
        }
      } catch (e) {
        console.error('Failed to restore saved batch state:', e)
      }
    }

    const [results] = await Promise.all([
      $fetch<Flashcard[]>(batchUrl),
      minDelay
    ])

    if (thisReqId !== activeBatchRequestId) return

    testQueue.value = results || []
    currentBatchAllCards.value = [...testQueue.value]
    batchSlots.value = (results || []).map((c, i) => ({
      id: c.id,
      language: c.backLanguage || c.frontLanguage || 'fr',
      slotIndex: i,
      unsuccessfulCount: 0,
      status: 'untested'
    }))
    currentQueueIndex.value = 0
    isFlipped.value = false
    learnedInBatchCount.value = 0
    totalInBatch.value = results ? results.length : 0

    if (results && results.length > 0 && userGroupSize.value === 7) {
      userGroupSize.value = results.length
    }

    const firstCard = testQueue.value[0]
    if (firstCard) {
      sliderValue.value = firstCard.rank
    }

    saveBatchStateSnapshot({
      currentCardId: firstCard?.id ?? null,
      isBatchComplete: (results || []).length === 0
    })
  } catch (err) {
    if (thisReqId === activeBatchRequestId) {
      console.error('Failed to load flashcard batch:', err)
    }
  } finally {
    if (thisReqId === activeBatchRequestId) {
      isLoadingQueue.value = false
    }
  }
}

function triggerBatchCompletion() {
  const allCompleted = batchSlots.value.length > 0 && batchSlots.value.every(s => s.status === 'learned' || s.status === 'parked' || s.status === 'deleted')
  if (allCompleted) {
    isBatchComplete.value = true
    pickRandomActivitiesForBatch()
  }
}

function handleSelectSlotCard(cardId: string) {
  if (isBatchComplete.value) return
  // If card is already in active testQueue, switch index to it
  const idx = testQueue.value.findIndex(c => c.id === cardId)
  if (idx !== -1) {
    currentQueueIndex.value = idx
    isFlipped.value = false
    const card = testQueue.value[idx]
    if (card) sliderValue.value = card.rank
    saveBatchStateSnapshot({ currentCardId: cardId })
    return
  }

  // If card was removed because it was marked learned/parked/deleted, restore it to front of testQueue
  const card = currentBatchAllCards.value.find(c => c.id === cardId)
  if (card) {
    testQueue.value.unshift(card)
    currentQueueIndex.value = 0
    isFlipped.value = false
    sliderValue.value = card.rank
    saveBatchStateSnapshot({ currentCardId: cardId })
  }
}

function startNextBatch() {
  fetchBatch(true)
}

function startTagBatch(tagAbbr: string) {
  selectedTag.value = tagAbbr
  fetchBatch(true)
}

watch(isBatchComplete, (complete) => {
  if (complete) {
    batchCompleteSelection.value = selectedTag.value ? `tag:${selectedTag.value}` : selectedStrategy.value
    batchCompleteLanguage.value = selectedLanguage.value
    isBatchCompleteGroupDropdownOpen.value = false
    isBatchCompleteLanguageDropdownOpen.value = false
    batchCompleteActivityPath.value = ''
    batchCompleteGroupSize.value = Math.max(1, Math.min(7, userGroupSize.value || 7))
    fetchAvailableTags()
  }
})

async function onStrategyChange() {
  const reqId = ++activeBatchRequestId
  isLoadingQueue.value = true
  isBatchComplete.value = false
  learnedInBatchCount.value = 0
  // Keep existing slots until new batch loads to prevent layout jump

  // Disregard previous URL permalink so new mode cleanly starts from top card
  if (typeof window !== 'undefined' && window.history) {
    window.history.replaceState(null, '', '/flashcards')
  }

  await Promise.all([
    fetchBatchLanguages(reqId),
    fetchBatch(false, true, reqId)
  ])
}

async function onLanguageChange() {
  const reqId = ++activeBatchRequestId
  isLoadingQueue.value = true
  isBatchComplete.value = false
  learnedInBatchCount.value = 0
  // Keep existing slots until new batch loads to prevent layout jump

  if (typeof window !== 'undefined' && window.history) {
    window.history.replaceState(null, '', '/flashcards')
  }

  await fetchBatch(false, true, reqId)
}

// Run search
function handleSearch() {
  const query = searchQuery.value.trim();
  
  if (!query) {
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer)
    if (headerDebounceTimer) clearTimeout(headerDebounceTimer)
    isSearching.value = false
    isSearchPending.value = false
    searchResults.value = []
    return
  }
  
  isSearching.value = true
  isSearchPending.value = true
  
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer)
  if (headerDebounceTimer) clearTimeout(headerDebounceTimer)
  
  const reqId = ++currentSearchId;
  let inactivityPassed = false;
  let apiFinished = false;

  const checkHeaderReady = () => {
    if (inactivityPassed && apiFinished && reqId === currentSearchId) {
      isSearchPending.value = false;
    }
  };
  
  searchDebounceTimer = setTimeout(async () => {
    try {
      const results = await $fetch<Flashcard[]>(`/api/flashcards/search?q=${encodeURIComponent(query)}`)
      if (reqId === currentSearchId) {
        searchResults.value = results.sort((a, b) => b.rank - a.rank)
      }
    } catch (err) {
      if (reqId === currentSearchId) {
        console.error('Failed to search cards:', err)
      }
    } finally {
      if (reqId === currentSearchId) {
        apiFinished = true;
        checkHeaderReady();
      }
    }
  }, 300) 

  headerDebounceTimer = setTimeout(() => {
    if (reqId === currentSearchId) {
      inactivityPassed = true;
      checkHeaderReady();
    }
  }, 2000)
}

// Active card computed properties
const currentCard = computed<Flashcard | null>(() => {
  if (false && isSearching.value) {
    return null
  }
  if (testQueue.value.length === 0 || currentQueueIndex.value >= testQueue.value.length) {
    return null
  }
  return testQueue.value[currentQueueIndex.value] ?? null
})



// Remove Tag
function removeTag(tagAbbrev: string) {
  if (!currentCard.value) return
  currentCard.value.tags = currentCard.value.tags.filter(t => t.tag.abbreviation !== tagAbbrev)
  debouncedSaveTags()
}

function hasTag(abbreviation: string) {
  if (!currentCard.value) return false
  return currentCard.value.tags.some(t => t.tag.abbreviation === abbreviation)
}

function toggleTag(tagAbbreviation: string) {
  if (!currentCard.value) return
  const currentTags = currentCard.value.tags.map(t => t.tag.abbreviation)
  
  if (currentTags.includes(tagAbbreviation)) {
    currentCard.value.tags = currentCard.value.tags.filter(t => t.tag.abbreviation !== tagAbbreviation)
  } else {
    currentCard.value.tags = [
      ...currentCard.value.tags,
      { tag: { abbreviation: tagAbbreviation, name: tagAbbreviation, color: '#ccc' } } as any
    ]
  }
  
  debouncedSaveTags()
}

function stripAsterisks(text: string): string {
  return text ? text.replace(/\*/g, '') : ''
}

function getHighlightedText(text: string): string {
  if (!text) return ''
  const match = text.match(/\*(.*?)\*/)
  if (match && match[1] && match[1].trim()) {
    return match[1].trim()
  }
  return stripAsterisks(text).trim()
}

function openAudio() {
  if (!currentCard.value) return
  const cleanBack = stripAsterisks(currentCard.value.back)
  const url = `https://translate.google.com/?sl=${currentCard.value.backLanguage}&tl=${currentCard.value.frontLanguage}&text=${encodeURIComponent(cleanBack)}&op=translate`
  window.open(url, '_blank')
}

const exampleTargetText = computed(() => {
  if (!currentCard.value?.back) return ''
  return getHighlightedText(currentCard.value.back)
})

const frontWordCount = computed(() => {
  if (!currentCard.value?.front) return 0
  return stripAsterisks(currentCard.value.front).trim().split(/\s+/).filter(Boolean).length
})

const backWordCount = computed(() => {
  if (!exampleTargetText.value) return 0
  return exampleTargetText.value.split(/\s+/).filter(Boolean).length
})

const hasMarkedWord = computed(() => {
  const back = currentCard.value?.back || ''
  return /\*[^*]+\*/.test(back)
})

const showExampleSentencesButton = computed(() => {
  if (hasMarkedWord.value) return false
  return (backWordCount.value >= 1 && backWordCount.value <= 2) || (frontWordCount.value >= 1 && frontWordCount.value <= 2)
})

const isFrenchCardWithVous = computed(() => {
  if (!currentCard.value) return false
  const lang = (currentCard.value.backLanguage || currentCard.value.frontLanguage || '').toLowerCase()
  const back = currentCard.value.back || ''
  return lang === 'fr' && /\bvous\b/i.test(back)
})

const isItalianCardWithCi = computed(() => {
  if (!currentCard.value) return false
  const lang = (currentCard.value.backLanguage || currentCard.value.frontLanguage || '').toLowerCase()
  if (lang !== 'it') return false
  const cleanBack = stripAsterisks(currentCard.value.back || '')
  return /(?:^|[^\p{L}])(?:(?:ci|ce)(?=[^\p{L}]|$)|c'(?=\p{L}))/iu.test(cleanBack)
})

const isItalianCardWithNe = computed(() => {
  if (!currentCard.value) return false
  const lang = (currentCard.value.backLanguage || currentCard.value.frontLanguage || '').toLowerCase()
  if (lang !== 'it') return false
  const cleanBack = stripAsterisks(currentCard.value.back || '')
  return /(?:^|[^\p{L}])ne(?=[^\p{L}]|$)/iu.test(cleanBack)
})

// Card Status History (front of card)
interface CardHistoryEntry {
  id: string
  whenActedUpon: string
  actionTaken: string
  actionDetails: string | null
}
const showCardHistory = ref(false)
const cardHistoryLoading = ref(false)
const cardHistoryEntries = ref<CardHistoryEntry[]>([])
const cardHistoryCardId = ref<string | null>(null)

watch(() => currentCard.value?.id, () => {
  showCardHistory.value = false
  cardHistoryEntries.value = []
  cardHistoryCardId.value = null
})

async function toggleCardHistory() {
  if (!currentCard.value) return
  if (showCardHistory.value) {
    showCardHistory.value = false
    return
  }
  showCardHistory.value = true
  const cardId = currentCard.value.id
  if (cardHistoryCardId.value === cardId && cardHistoryEntries.value.length > 0) return
  cardHistoryLoading.value = true
  try {
    const res = await $fetch<{ activities: CardHistoryEntry[] }>(`/api/flashcards/${cardId}/history`)
    if (currentCard.value?.id === cardId) {
      cardHistoryEntries.value = res?.activities || []
      cardHistoryCardId.value = cardId
    }
  } catch (err) {
    console.error('Failed to load card history:', err)
  } finally {
    cardHistoryLoading.value = false
  }
}

function formatHistoryActionLabel(action: string): string {
  switch (action) {
    case 'IMPORTED': return 'Imported'
    case 'MARKED_AS_LEARNED': return 'Marked as Learned'
    case 'MARKED_AS_KEEP_TESTING': return 'Keep Testing'
    case 'MARKED_AS_TESTING': return 'Marked as Testing'
    case 'MARKED_AS_NEW': return 'Reset to New'
    case 'MARKED_AS_PARKED':
    case 'PARKED': return 'Parked'
    case 'MARKED_AS_DELETED':
    case 'DELETED': return 'Deleted'
    case 'EDITED': return 'Edited'
    case 'RANK_UPDATED': return 'Rank Updated'
    case 'TESTED': return 'Tested'
    default: return action.replace(/_/g, ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase())
  }
}

function formatHistoryActionDetails(details: string | null): string {
  if (!details) return ''
  const trimmed = details.trim()
  if (!trimmed) return ''

  // Detect legacy JSON payloads like: Status/Details modified: {"front":"...","back":"..."}
  const jsonPrefixMatch = trimmed.match(/^(?:Status\/Details modified:\s*)?(\{[\s\S]*\})$/)
  if (jsonPrefixMatch && jsonPrefixMatch[1]) {
    try {
      const parsed = JSON.parse(jsonPrefixMatch[1]) as Record<string, unknown>
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const parts: string[] = []
        const addText = (label: string, val: unknown) => {
          if (typeof val === 'string') {
            const clean = val.trim()
            if (clean) parts.push(`${label}: "${clean}"`)
          }
        }
        addText('front', parsed.front)
        addText('back', parsed.back)
        addText('pron', parsed.pronunciation)
        addText('hook', parsed.memoryHook ?? parsed.mnemonic)
        if (typeof parsed.status === 'string' && parsed.status.trim()) {
          parts.push(`status: ${parsed.status.toLowerCase()}`)
        }
        if (typeof parsed.rank === 'number') {
          parts.push(`rank: ${parsed.rank}`)
        }
        if (parts.length > 0) {
          const source = typeof parsed.source === 'string' && parsed.source.trim() ? ` (${parsed.source.trim()})` : ''
          return `${parts.join(' · ')}${source}`
        }
        // Fallback for any other JSON keys
        const fallbackParts = Object.entries(parsed)
          .filter(([, v]) => v !== null && v !== undefined && v !== '')
          .map(([k, v]) => `${k}: ${typeof v === 'string' ? `"${v.trim()}"` : String(v)}`)
        if (fallbackParts.length > 0) return fallbackParts.join(' · ')
      }
    } catch {
      // Not valid JSON, fall through to raw text
    }
  }

  return trimmed
}

function formatHistoryTimestamp(iso: string): string {
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

const verbMatch = computed(() => {
  if (!currentCard.value?.back) return null
  const match = currentCard.value.back.match(/<([^>]+)>/)
  if (!match || !match[1]?.trim()) return null
  return match[1].trim()
})

const cardLanguageCode = computed(() => {
  if (!currentCard.value) return 'fr'
  return (currentCard.value.backLanguage || currentCard.value.frontLanguage || 'fr').toLowerCase()
})

function openLawlessFrench(verb: string) {
  const url = `https://www.lawlessfrench.com/verb-conjugations/${encodeURIComponent(verb.toLowerCase())}`
  window.open(url, '_blank')
}

function openReversoConjugator(verb: string) {
  const url = `https://conjugator.reverso.net/conjugation-french-verb-${encodeURIComponent(verb.toLowerCase())}.html`
  window.open(url, '_blank')
}

function openGenericVerbConjugation(verb: string) {
  const langName = languageNames[cardLanguageCode.value] || cardLanguageCode.value
  const query = `conjugate the ${langName} verb "${verb}"`
  const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`
  window.open(url, '_blank')
}

function openExampleSentences() {
  if (!currentCard.value) return
  const targetText = exampleTargetText.value
  const targetCode = currentCard.value.backLanguage || 'fr'
  const sourceCode = currentCard.value.frontLanguage || 'en'
  const targetName = (languageNames[targetCode] || targetCode).toLowerCase()
  const sourceName = (languageNames[sourceCode] || sourceCode).toLowerCase()
  const query = `create 3 examples in ${targetName} with "${targetText}", give translation in ${sourceName}, but all explanations and meta-language is in ${targetName}`
  const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`
  window.open(url, '_blank')
}

function openVousToTuSearch() {
  if (!currentCard.value) return
  const cleanBack = stripAsterisks(currentCard.value.back)
  const query = `convert "vous" to "tu" for the following French phrase: "${cleanBack}"`
  const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`
  window.open(url, '_blank')
}

function openItalianCiNeSearch(particle: 'ci' | 'ne') {
  if (!currentCard.value) return
  const cleanBack = stripAsterisks(currentCard.value.back)
  const query = `explain in both Italian and English why this phrase uses '${particle}': "${cleanBack}"`
  const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`
  window.open(url, '_blank')
}

// Debounced rank save — silent, no activity log
function debouncedSaveRank() {
  if (rankDebounceTimer) clearTimeout(rankDebounceTimer)
  rankDebounceTimer = setTimeout(async () => {
    if (!currentCard.value) return
    const originalRank = currentCard.value.rank
    const newRank = parseFloat(sliderValue.value.toFixed(5))
    currentCard.value.rank = newRank
    try {
      await $fetch(`/api/flashcards/${currentCard.value.id}/rank`, {
        method: 'PATCH',
        body: { rank: newRank }
      })
    } catch (err) {
      console.error('Failed to save rank:', err)
      if (currentCard.value) {
        currentCard.value.rank = originalRank
        sliderValue.value = originalRank
      }
    }
  }, 700)
}

const POINTS_FOR_ACTION: Record<string, number> = {
  MARKED_AS_LEARNED: 10,
  MARKED_AS_KEEP_TESTING: 2,
  MARKED_AS_PARKED: 1,
  MARKED_AS_DELETED: 1,
}

// Card action — logs activity, updates batch rotation, slides card out
function markAction(actionTaken: string, newStatus?: string) {
  if (!currentCard.value) return
  const cardId = currentCard.value.id

  const pointsDelta = POINTS_FOR_ACTION[actionTaken] ?? 0
  userPoints.value = Math.max(0, userPoints.value + pointsDelta)

  const slot = batchSlots.value.find(s => s.id === cardId)
  const isFirstActionOnCard = slot ? (slot.status === 'untested' && slot.unsuccessfulCount === 0) : true

  if (slot) {
    if (actionTaken === 'MARKED_AS_KEEP_TESTING') {
      slot.status = 'testing'
    } else if (actionTaken === 'MARKED_AS_LEARNED') {
      slot.status = 'learned'
    } else if (actionTaken === 'MARKED_AS_PARKED') {
      slot.status = 'parked'
    } else if (actionTaken === 'MARKED_AS_DELETED') {
      slot.status = 'deleted'
    }
  }

  // Persist next batch state immediately (with keepalive) so leaving the page within 200ms still preserves state
  const currentSlotIdxForSave = slot ? slot.slotIndex : 0
  const slotsSnapshot = batchSlots.value.map(s =>
    s.id === cardId && actionTaken === 'MARKED_AS_KEEP_TESTING'
      ? { ...s, unsuccessfulCount: s.unsuccessfulCount + 1 }
      : { ...s }
  )
  const queueIdsSnapshot = actionTaken === 'MARKED_AS_KEEP_TESTING'
    ? testQueue.value.map(c => c.id)
    : testQueue.value.filter(c => c.id !== cardId).map(c => c.id)
  const isCompleteSnapshot = slotsSnapshot.length > 0 && slotsSnapshot.every(s => ['learned', 'parked', 'deleted'].includes(s.status))
  const learnedCountSnapshot = actionTaken === 'MARKED_AS_KEEP_TESTING'
    ? learnedInBatchCount.value
    : learnedInBatchCount.value + 1
  let nextSlotSnapshot = slotsSnapshot.find(s => s.slotIndex > currentSlotIdxForSave && (s.status === 'untested' || s.status === 'testing'))
  if (!nextSlotSnapshot) {
    nextSlotSnapshot = slotsSnapshot.find(s => s.status === 'untested' || s.status === 'testing')
  }
  saveBatchStateSnapshot({
    slots: slotsSnapshot,
    queueIds: queueIdsSnapshot,
    allCardIds: currentBatchAllCards.value.map(c => c.id),
    currentCardId: isCompleteSnapshot ? null : (nextSlotSnapshot?.id ?? null),
    learnedInBatchCount: learnedCountSnapshot,
    totalInBatch: totalInBatch.value,
    isBatchComplete: isCompleteSnapshot
  })

  let shouldDecrement = false
  if (selectedStrategy.value === 'last_imported') {
    // In "Imported but not yet tested", a card leaves the untested pool on its very first interaction
    // (whether Keep Testing, Learned, Parked, or Deleted)
    if (isFirstActionOnCard) {
      shouldDecrement = true
    }
  } else {
    // In other strategies, only Learned, Parked, or Deleted permanently remove it from the active pool
    if (['MARKED_AS_LEARNED', 'MARKED_AS_PARKED', 'MARKED_AS_DELETED'].includes(actionTaken)) {
      shouldDecrement = true
    }
  }

  if (shouldDecrement) {
    if (totalAvailableMatching.value > 0) {
      totalAvailableMatching.value--
    }
    const cardLang = (currentCard.value.backLanguage || currentCard.value.frontLanguage || '').toLowerCase()
    const langItem = availableLanguages.value.find(l => l.code === cardLang)
    if (langItem && langItem.count > 0) {
      langItem.count--
      langItem.isPartial = langItem.count < userGroupSize.value
    }
  }

  if (cardStats.value) {
    if (cardStats.value.readyCount > 0) {
      cardStats.value.readyCount--
    }
    cardStats.value.waitingCount++
    if (cardStats.value.todayReviewedCount !== undefined) {
      cardStats.value.todayReviewedCount++
    }
    if (actionTaken === 'MARKED_AS_LEARNED' && cardStats.value.todayCorrectCount !== undefined) {
      cardStats.value.todayCorrectCount++
    }
  }

  cardAnimState.value = 'exiting'

  setTimeout(() => {
    const currentSlotIndex = slot ? slot.slotIndex : 0

    if (actionTaken === 'MARKED_AS_KEEP_TESTING') {
      if (slot) {
        slot.unsuccessfulCount++
      }
    } else {
      // Learned, Parked, or Deleted: remove card from active batch
      const removeIdx = testQueue.value.findIndex(c => c.id === cardId)
      if (removeIdx !== -1) {
        const [removedCard] = testQueue.value.splice(removeIdx, 1)
        if (removedCard) {
          lastCompletedBatchCardIds.value.push(removedCard.id)
        }
      }
      learnedInBatchCount.value++
    }

    isFlipped.value = false

    // Check if batch is complete
    const allCompleted = batchSlots.value.length > 0 && batchSlots.value.every(s => ['learned', 'parked', 'deleted'].includes(s.status))
    if (allCompleted) {
      cardAnimState.value = 'idle'
      triggerBatchCompletion()
      return
    }

    // Determine the next card to test:
    // First, look for an unfinished slot ahead of currentSlotIndex in slot order
    let nextSlot = batchSlots.value.find(s => s.slotIndex > currentSlotIndex && (s.status === 'untested' || s.status === 'testing'))
    // If reached end of the batch, wrap back to the first unfinished slot in the batch (starting from slot 0 / box 1)
    if (!nextSlot) {
      nextSlot = batchSlots.value.find(s => s.status === 'untested' || s.status === 'testing')
    }

    if (nextSlot) {
      let targetIndex = testQueue.value.findIndex(c => c.id === nextSlot!.id)
      if (targetIndex === -1) {
        const cardObj = currentBatchAllCards.value.find(c => c.id === nextSlot!.id)
        if (cardObj) {
          testQueue.value.push(cardObj)
          targetIndex = testQueue.value.length - 1
        }
      }

      if (targetIndex !== -1) {
        currentQueueIndex.value = targetIndex
        const nextCard = testQueue.value[currentQueueIndex.value]
        if (nextCard) {
          sliderValue.value = nextCard.rank
        }
      }
    }

    cardAnimState.value = 'entering'
    setTimeout(() => { cardAnimState.value = 'idle' }, 220)
  }, 200)

  $fetch<{ ok: boolean; pointsEarned?: number; totalPoints?: number }>(`/api/flashcards/${cardId}/action`, {
    method: 'POST',
    body: { actionTaken, ...(newStatus ? { status: newStatus } : {}) }
  }).then((res) => {
    if (typeof res?.totalPoints === 'number') {
      userPoints.value = res.totalPoints
    }
    fetchCardStats()
    // Silent sync of batch language counts
    const tagQuery = selectedTag.value ? `&tag=${encodeURIComponent(selectedTag.value)}&tagFilter=${tagFilter.value}` : ''
    $fetch<{
      languages: BatchLanguageItem[]
      threshold: number
      totalAvailable: number
    }>(`/api/flashcards/batch-languages?strategy=${selectedStrategy.value}${tagQuery}`).then((res) => {
      if (res && !isLoadingLanguages.value) {
        availableLanguages.value = res.languages || []
        totalAvailableMatching.value = res.totalAvailable || 0
      }
    }).catch(() => {})
  }).catch((err) => {
    userPoints.value = Math.max(0, userPoints.value - pointsDelta)
    console.error('Failed to record action:', err)
  })
}

function nextCard() {
  isFlipped.value = false
  isEditing.value = false
  isAddingTag.value = false
  newTagValue.value = ''
  currentQueueIndex.value++
  if (currentCard.value) {
    sliderValue.value = currentCard.value.rank
  }
}

// Inline edit form
function startEdit() {
  if (!currentCard.value) return
  editFront.value = currentCard.value.front
  editBack.value = currentCard.value.back
  editPronunciation.value = currentCard.value.pronunciation || ''
  editMemoryHook.value = currentCard.value.memoryHook || ''
  isEditing.value = true
}

function cancelEdit() {
  isEditing.value = false
}

async function saveEdit() {
  if (!currentCard.value || isSavingEdit.value) return
  
  const originalFront = currentCard.value.front
  const originalBack = currentCard.value.back
  const originalPronunciation = currentCard.value.pronunciation
  const originalMemoryHook = currentCard.value.memoryHook
  
  const newFront = editFront.value.trim().replace(/\s+/g, ' ')
  const newBack = editBack.value.trim().replace(/\s+/g, ' ')
  const newPron = editPronunciation.value.trim().replace(/\s+/g, ' ') || null
  const newMemoryHook = editMemoryHook.value.trim().replace(/\s+/g, ' ') || null

  editFront.value = newFront
  editBack.value = newBack
  editPronunciation.value = newPron || ''
  editMemoryHook.value = newMemoryHook || ''

  currentCard.value.front = newFront
  currentCard.value.back = newBack
  currentCard.value.pronunciation = newPron
  currentCard.value.memoryHook = newMemoryHook
  isEditing.value = false

  try {
    await $fetch(`/api/flashcards/${currentCard.value.id}`, {
      method: 'PUT',
      body: {
        front: newFront,
        back: newBack,
        pronunciation: newPron,
        memoryHook: newMemoryHook
      }
    })
  } catch (err) {
    console.error('Failed to save edit:', err)
    if (currentCard.value) {
      currentCard.value.front = originalFront
      currentCard.value.back = originalBack
      currentCard.value.pronunciation = originalPronunciation
      currentCard.value.memoryHook = originalMemoryHook
      isEditing.value = true
    }
  }
}

async function handleUpdatePhrase(newPhrase: string) {
  if (!currentCard.value) return
  currentCard.value.back = newPhrase
  editBack.value = newPhrase
  try {
    await $fetch(`/api/flashcards/${currentCard.value.id}`, {
      method: 'PUT',
      body: {
        front: currentCard.value.front,
        back: newPhrase,
        pronunciation: currentCard.value.pronunciation,
        memoryHook: currentCard.value.memoryHook
      }
    })
  } catch (err) {
    console.error('Failed to update flashcard phrase highlight:', err)
  }
}

function submitNewTag() {
  const val = newTagValue.value.trim().toLowerCase()
  isAddingTag.value = false
  newTagValue.value = ''
  if (!val || !currentCard.value) return

  const currentTags = currentCard.value.tags.map(t => t.tag.abbreviation)
  
  if (!currentTags.includes(val)) {
    currentCard.value.tags = [
      ...currentCard.value.tags,
      { tag: { abbreviation: val, name: val, color: '#ccc' } } as any
    ]
    
    if (!allTags.value.some(t => t.abbreviation === val)) {
      allTags.value = [...allTags.value, { id: 'temp-' + Date.now(), abbreviation: val, _count: { flashcards: 1 } }]
    }
    if (!availableTags.value.some(t => t.abbreviation === val)) {
      availableTags.value = [...availableTags.value, { id: 'temp-' + Date.now(), abbreviation: val, _count: { flashcards: 1 } }]
    }

    debouncedSaveTags()
  }
}

let tagRequestId = 0

function debouncedSaveTags() {
  if (tagsDebounceTimer) clearTimeout(tagsDebounceTimer)
  
  tagsDebounceTimer = setTimeout(async () => {
    const card = currentCard.value
    if (!card) return
    
    const currentTags = card.tags.map(t => t.tag.abbreviation)
    const cardId = card.id
    
    const reqId = ++tagRequestId
    
    try {
      const response: any = await $fetch(`/api/flashcards/${cardId}/tags`, {
        method: 'POST',
        body: { tags: currentTags }
      })
      
      if (reqId === tagRequestId) {
        if (response && response.tags && currentCard.value?.id === cardId) {
          currentCard.value.tags = response.tags
        }
        fetchTags()
      }
    } catch (err) {
      console.error('Failed to save tags:', err)
    }
  }, 500)
}

async function handleSelectCard(card: Flashcard) {
  try {
    const copyResult = await $fetch<Flashcard>(`/api/flashcards/${card.id}/copy`, {
      method: 'POST'
    })
    
    testQueue.value = [copyResult, ...testQueue.value.filter(c => c.id !== copyResult.id)]
    if (!batchSlots.value.some(s => s.id === copyResult.id)) {
      batchSlots.value = [
        { id: copyResult.id, language: copyResult.backLanguage || copyResult.frontLanguage || 'fr', slotIndex: 0, unsuccessfulCount: 0, status: 'untested' as const },
        ...batchSlots.value
      ].map((s, idx) => ({ ...s, slotIndex: idx }))
      currentBatchAllCards.value = [copyResult, ...currentBatchAllCards.value.filter(c => c.id !== copyResult.id)]
      totalInBatch.value = batchSlots.value.length
    }
    currentQueueIndex.value = 0
    isFlipped.value = false
    sliderValue.value = copyResult.rank
    saveBatchStateSnapshot({ currentCardId: copyResult.id })
    
    isSearching.value = false
    isSearchPending.value = false
  } catch (err) {
    console.error('Failed to copy/select flashcard:', err)
  }
}

function handleGlobalKeyDown(event: KeyboardEvent) {
  if (activeSubTab.value !== 'learn' || !currentCard.value) return

  const activeEl = document.activeElement
  const isFocusedOnInput = activeEl && (
    ['input', 'textarea', 'select'].includes(activeEl.tagName.toLowerCase()) ||
    activeEl.hasAttribute('contenteditable')
  )

  if (isFocusedOnInput) return

  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    if (isFlipped.value && !isEditing.value) {
      event.preventDefault()
      startEdit()
    }
    return
  }

  if (event.key === 'Enter' && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) {
    if (!isEditing.value) {
      event.preventDefault()
      isFlipped.value = !isFlipped.value
    } else {
      event.preventDefault()
      saveEdit()
    }
  }
}

interface CardStats {
  readyCount: number
  waitingCount: number
  totalCount?: number
  todayReviewedCount?: number
  todayCorrectCount?: number
  todayImportedCount?: number
}

const cardStats = useState<CardStats | null>('flashcardStats', () => null)

async function fetchCardStats() {
  try {
    const headers = useRequestHeaders(['cookie'])
    cardStats.value = await $fetch<CardStats>('/api/flashcards/stats', { headers })
  } catch (err: any) {
    if (err?.statusCode !== 401 && err?.status !== 401 && err?.response?.status !== 401) {
      console.error('Failed to load card stats:', err)
    }
  }
}

watch(() => route.params.id, (newId) => {
  if (newId) {
    const reqId = ++activeBatchRequestId
    fetchBatch(false, false, reqId)
  }
})

async function fetchUserSettings() {
  try {
    const data: any = await $fetch('/api/user/me')
    allowedUserLanguages.value = getAllowedLanguages(data)
    if (data?.dailyTakeGoal) {
      userDailyGoal.value = data.dailyTakeGoal
    }
    if (typeof data?.points === 'number') {
      userPoints.value = data.points
    }
    if (!route.params.id && !fromPronunciation.value) {
      if (data?.lastFlashcardStrategy) {
        if (data.lastFlashcardStrategy.startsWith('tag:')) {
          const rest = data.lastFlashcardStrategy.slice(4)
          const parts = rest.split(':').filter(Boolean)
          if (parts.length > 0) {
            const last = parts[parts.length - 1]
            if (last === 'unlearned' || last === 'all') {
              tagFilter.value = last
              // Strip all trailing repeated :unlearned / :all suffixes caused by the old bug
              while (parts.length > 1 && (parts[parts.length - 1] === 'unlearned' || parts[parts.length - 1] === 'all')) {
                parts.pop()
              }
            }
            selectedTag.value = parts.join(':') || null
          } else {
            selectedTag.value = null
          }
        } else if (['last_imported', 'most_important', 'review_learned'].includes(data.lastFlashcardStrategy)) {
          selectedTag.value = null
          selectedStrategy.value = data.lastFlashcardStrategy as StrategyId
        } else {
          selectedTag.value = null
          selectedStrategy.value = 'last_imported'
        }
      }
      if (data?.lastFlashcardLanguage) {
        selectedLanguage.value = data.lastFlashcardLanguage
      }
    }
  } catch {
    userDailyGoal.value = 50
  }
}

onMounted(async () => {
  if (import.meta.client && !route.params.id && !route.query.tab) {
    try {
      const savedTab = localStorage.getItem(SUBTAB_STORAGE_KEY)
      if (savedTab === 'learn' || savedTab === 'browse') {
        activeSubTab.value = savedTab
      }
    } catch {
      // Ignore storage errors
    }
  }
  window.addEventListener('keydown', handleGlobalKeyDown)
  document.addEventListener('click', handleClickOutsideDropdowns)
  if (loggedIn.value) {
    try {
      await fetchUserSettings()
      const reqId = ++activeBatchRequestId
      await Promise.all([
        fetchTags(),
        fetchCardStats(),
        fetchTopVisitedPages(),
        fetchBatchLanguages(reqId),
        fetchBatch(false, false, reqId)
      ])
    } catch (err) {
      console.error('Failed to initialize page data:', err)
    } finally {
      isInitialLoading.value = false
    }
  } else {
    isInitialLoading.value = false
  }
})

function handleBrowseCardUpdated(updated: Flashcard) {
  if (updated.tags && updated.tags.length > 0) {
    for (const ft of updated.tags) {
      const abbr = ft.tag?.abbreviation
      if (!abbr) continue
      if (!allTags.value.some(t => t.abbreviation === abbr)) {
        allTags.value = [
          ...allTags.value,
          { id: ft.tag.id || `temp-${abbr}`, abbreviation: abbr, _count: { flashcards: 1 } }
        ]
      }
      if (!availableTags.value.some(t => t.abbreviation === abbr)) {
        availableTags.value = [
          ...availableTags.value,
          { id: ft.tag.id || `temp-${abbr}`, abbreviation: abbr, _count: { flashcards: 1 } }
        ]
      }
    }
  }

  const qIdx = testQueue.value.findIndex(c => c.id === updated.id)
  if (qIdx !== -1) {
    testQueue.value[qIdx] = updated
  }
  const allIdx = currentBatchAllCards.value.findIndex(c => c.id === updated.id)
  if (allIdx !== -1) {
    currentBatchAllCards.value[allIdx] = updated
  }
}

function handleBrowseCardDeleted(cardId: string) {
  testQueue.value = testQueue.value.filter(c => c.id !== cardId)
  currentBatchAllCards.value = currentBatchAllCards.value.filter(c => c.id !== cardId)
  const slot = batchSlots.value.find(s => s.id === cardId)
  if (slot) {
    slot.status = 'deleted'
  }
  fetchCardStats()
  fetchBatchLanguages()
}

async function handleBrowseTagsChanged() {
  await fetchTags()
  if (selectedTag.value && !availableTags.value.some(t => t.abbreviation === selectedTag.value)) {
    const nextTag = sortedTagGroups.value[0]
    if (nextTag) {
      selectTagOption(nextTag.abbreviation)
    } else {
      selectStrategyOption('last_imported')
    }
  }
}

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleGlobalKeyDown)
  document.removeEventListener('click', handleClickOutsideDropdowns)
})
</script>

<template>
  <div 
    class="max-w-4xl mx-auto px-4 pt-0 pb-8 space-y-4 sm:space-y-8 transition-all duration-300"
  >
    <ClientOnly>
      <!-- Logged In: Flashcards View -->
      <div 
        v-if="loggedIn"
      >
        <!-- Vertically-thin Submenu: Learn / Manage -->
        <div class="flex justify-center pt-1 pb-1.5">
          <div class="inline-flex items-center rounded-lg bg-gray-100 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700/80 p-0.5 gap-0.5">
            <button
              type="button"
              @click="setActiveSubTab('learn')"
              class="px-4 py-0.5 text-xs font-semibold rounded-md transition-colors cursor-pointer"
              :class="activeSubTab === 'learn'
                ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'"
            >
              Learn
            </button>
            <button
              type="button"
              @click="setActiveSubTab('browse')"
              class="px-4 py-0.5 text-xs font-semibold rounded-md transition-colors cursor-pointer"
              :class="activeSubTab === 'browse'
                ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'"
            >
              Manage
            </button>
          </div>
        </div>

        <!-- Toggle Link for Search & Controls (Learn mode) -->
        <div v-if="activeSubTab === 'learn'" class="flex justify-center pt-0 pb-1">
          <button
            type="button"
            @click="showControls = !showControls"
            class="inline-flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors py-1 cursor-pointer"
          >
            <span>{{ showControls ? 'Hide panel' : (selectedLanguage === 'all' ? selectedStrategyLabel : `${selectedLanguageLabel} - ${selectedStrategyLabel}`) }}</span>
            <svg
              class="w-3.5 h-3.5 transition-transform duration-200"
              :class="{ 'rotate-180': showControls }"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
            </svg>
          </button>
        </div>

        <!-- Unified Search & Controls Container (Shared by Learn & Browse) -->
        <div 
          v-show="showControls || activeSubTab === 'browse'"
          class="max-w-lg mx-auto w-full bg-gray-100/80 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700/70 rounded-2xl p-2.5 shadow-xs space-y-2 mb-2"
        >
          <SearchBox v-model="searchQuery" :stats="cardStats" @search="handleSearch" />

          <div class="flex flex-col sm:flex-row gap-2">
            <!-- Language Filter Dropdown -->
            <div class="flex-1" ref="languageDropdownRef">
              <div class="relative">
                <button
                  type="button"
                  @click="toggleLanguageDropdown"
                  :disabled="isLoadingLanguages"
                  class="w-full flex items-center justify-between pl-3 pr-2.5 py-1.5 bg-gray-50 dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700/80 rounded-xl text-gray-900 dark:text-white font-medium text-xs focus:outline-hidden focus:ring-2 focus:ring-indigo-500 cursor-pointer text-left transition-all"
                >
                  <!-- When loading, show All languages with subtle slow-spinning spinner -->
                  <div v-if="isLoadingLanguages" class="flex items-center gap-2 min-w-0">
                    <span class="truncate">All languages</span>
                    <svg
                      class="animate-spin w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 shrink-0"
                      style="animation-duration: 2.2s;"
                      xmlns="http://www.w3.org/2000/svg"
                      fill="none"
                      viewBox="0 0 24 24"
                    >
                      <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3"></circle>
                      <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
                    </svg>
                  </div>
                  <!-- When loaded, show selected language label -->
                  <span v-else class="truncate">
                    {{ selectedLanguageLabel }}
                  </span>

                  <!-- Right chevron arrow -->
                  <div class="text-gray-400 shrink-0 ml-1">
                    <svg
                      class="h-3.5 w-3.5 transition-transform duration-200"
                      :class="{ 'rotate-180': isLanguageDropdownOpen }"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                </button>

                <!-- Custom Dropdown Menu -->
                <div
                  v-if="isLanguageDropdownOpen"
                  class="absolute left-0 right-0 top-full mt-1.5 z-40 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700/80 rounded-xl shadow-xl py-1 max-h-60 overflow-y-auto text-xs [color-scheme:light] dark:[color-scheme:dark]"
                >
                  <button
                    type="button"
                    @click="selectLanguageOption('all')"
                    class="w-full text-left px-3 py-2 flex items-center justify-between transition-colors cursor-pointer"
                    :class="selectedLanguage === 'all' ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-semibold' : 'text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800'"
                  >
                    <span>All languages</span>
                    <span class="text-gray-400 dark:text-gray-400 font-normal">
                      {{ totalAvailableMatching < userGroupSize ? `${totalAvailableMatching} of ${userGroupSize} cards` : totalAvailableMatching }}
                    </span>
                  </button>
                  <button
                    v-for="lang in availableLanguages"
                    :key="lang.code"
                    type="button"
                    @click="selectLanguageOption(lang.code)"
                    class="w-full text-left px-3 py-2 flex items-center justify-between transition-colors cursor-pointer"
                    :class="selectedLanguage === lang.code ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-semibold' : 'text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800'"
                  >
                    <span>{{ lang.name }}</span>
                    <span class="text-gray-400 dark:text-gray-400 font-normal">
                      {{ lang.isPartial ? `${lang.count} of ${userGroupSize} cards` : lang.count }}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            <!-- Strategy / Mode Dropdown -->
            <div class="flex-1" ref="strategyDropdownRef">
              <div class="relative">
                <button
                  type="button"
                  @click="toggleStrategyDropdown"
                  class="w-full flex items-center justify-between pl-3 pr-2.5 py-1.5 bg-gray-50 dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700/80 rounded-xl text-gray-900 dark:text-white font-medium text-xs focus:outline-hidden focus:ring-2 focus:ring-indigo-500 cursor-pointer text-left transition-all"
                >
                  <span class="truncate">
                    {{ selectedStrategyLabel }}
                  </span>

                  <!-- Right chevron arrow -->
                  <div class="text-gray-400 shrink-0 ml-1">
                    <svg
                      class="h-3.5 w-3.5 transition-transform duration-200"
                      :class="{ 'rotate-180': isStrategyDropdownOpen }"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                </button>

                <!-- Custom Dropdown Menu -->
                <div
                  v-if="isStrategyDropdownOpen"
                  class="absolute left-0 right-0 top-full mt-1.5 z-40 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700/80 rounded-xl shadow-xl py-1 max-h-60 overflow-y-auto text-xs [color-scheme:light] dark:[color-scheme:dark]"
                >
                  <button
                    v-for="opt in strategyOptions"
                    :key="opt.id"
                    type="button"
                    @click="selectStrategyOption(opt.id)"
                    class="w-full text-left px-3 py-2 flex items-center justify-between transition-colors cursor-pointer"
                    :class="!selectedTag && selectedStrategy === opt.id ? 'bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white font-semibold' : 'text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800'"
                  >
                    <span>{{ opt.label }}</span>
                  </button>
                  <div v-if="sortedTagGroups.length > 0" class="my-1 border-t border-gray-100 dark:border-gray-800" />
                  <button
                    v-for="tag in sortedTagGroups"
                    :key="tag.id"
                    type="button"
                    @click="selectTagOption(tag.abbreviation)"
                    class="w-full text-left px-3 py-2 flex items-center justify-between transition-colors cursor-pointer"
                    :class="selectedTag === tag.abbreviation ? 'bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white font-semibold' : 'text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800'"
                  >
                    <span>TAG: {{ tag.abbreviation }} ({{ tag._count?.flashcards ?? 0 }})</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- Tag group filter switch (unlearned | all) when a tag group is selected -->
          <div v-if="selectedTag && activeSubTab === 'learn'" class="flex items-center justify-between gap-2 pt-1">
            <span class="text-[11px] font-medium text-gray-500 dark:text-gray-400">Tag group cards:</span>
            <div class="inline-flex rounded-lg bg-gray-100 dark:bg-gray-800 p-0.5 border border-gray-200 dark:border-gray-700 text-[11px] font-semibold">
              <button
                type="button"
                @click="setTagFilter('unlearned')"
                class="px-2.5 py-1 rounded-md transition-all cursor-pointer"
                :class="tagFilter === 'unlearned' ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs' : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'"
              >
                unlearned
              </button>
              <button
                type="button"
                @click="setTagFilter('all')"
                class="px-2.5 py-1 rounded-md transition-all cursor-pointer"
                :class="tagFilter === 'all' ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs' : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'"
              >
                all
              </button>
            </div>
          </div>
        </div>

        <!-- Browse View -->
        <FlashcardBrowse
          v-if="activeSubTab === 'browse'"
          :search-query="searchQuery"
          :selected-language="selectedLanguage"
          :selected-strategy="selectedStrategy"
          :selected-tag="selectedTag"
          :all-tags="allTags"
          @card-updated="handleBrowseCardUpdated"
          @card-deleted="handleBrowseCardDeleted"
          @tags-changed="handleBrowseTagsChanged"
        />

        <!-- Active Practice Area (Learn View) -->
        <template v-else>
        <div v-if="isSearching && showControls" class="max-w-lg mx-auto w-full mb-4">
          <SearchResults
            :search-results="searchResults"
            :is-search-pending="isSearchPending"
            :language-colors="languageColors"
            @select-card="handleSelectCard"
          />
        </div>

        <div class="mt-2 sm:mt-4 flex flex-col items-center w-full min-h-[290px] justify-start pt-0">
          
          <div class="w-full max-w-lg space-y-2.5 sm:space-y-4">
            
            <NuxtLink 
              v-if="route.query.fromActivity && !isLoadingQueue && !isInitialLoading" 
              :to="route.query.fromActivity === 'learn-a-de' ? '/activities/learn-a-de' : '/activities/starred-texts'"
              class="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 hover:underline mb-1 transition-colors"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 19l-7-7m0 0l7-7m-7 7h18"></path></svg>
              <span>Back to {{ route.query.fromActivity === 'learn-a-de' ? 'Learn à / de' : 'Starred Texts' }} activity</span>
            </NuxtLink>

            <button 
              v-else-if="searchQuery && !isSearching && !isLoadingQueue && !isInitialLoading && currentCard" 
              @click="isSearching = true" 
              class="flex items-center gap-1 text-sm font-semibold text-gray-900 dark:text-white hover:text-gray-700 dark:hover:text-gray-200 hover:underline mb-1 transition-colors"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 19l-7-7m0 0l7-7m-7 7h18"></path></svg>
              Back to search results
            </button>

            <!-- Batch Progress Header -->
            <BatchProgressHeader
              v-if="batchSlots.length > 0 || isStartingNextBatch"
              :slots="batchSlots"
              :active-card-id="currentCard?.id"
              :is-batch-complete="isBatchComplete"
              :is-loading="isStartingNextBatch"
              :loading-count="batchCompleteGroupSize"
              :loading-language="batchCompleteLanguage"
              @select-slot="handleSelectSlotCard"
            />

            <!-- Return to Pronunciation Activity Link (if navigated from pronunciation) -->
            <div v-if="fromPronunciation" class="w-full flex items-center justify-end pb-1">
              <NuxtLink
                :to="`/activities/pronunciation-practice${currentCard?.id ? '?cardId=' + currentCard.id : ''}`"
                class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-950/80 dark:hover:bg-emerald-900 border border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 text-xs font-bold shadow-xs transition-all"
              >
                <span>return to pronunciation activity</span>
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
              </NuxtLink>
            </div>

            <!-- Batch/card wrapper: fixed height for cards, expands naturally when batch is complete -->

            <div class="relative w-full" :class="isBatchComplete && !isLoadingQueue && !isInitialLoading ? 'min-h-[215px] sm:min-h-[256px]' : 'h-[215px] sm:h-[256px]'">
              <Transition name="fade-layout" mode="out-in">
                
                <!-- Card Placeholder / Language Loader -->
                <div v-if="isLoadingQueue || isInitialLoading" key="loading" class="absolute inset-0 z-20 flex items-center justify-center placeholder-card bg-gray-50/20 dark:bg-gray-950/10 rounded-3xl border border-transparent">
                  <div class="flex flex-col items-center justify-center gap-2.5">
                    <svg class="w-14 h-14 text-gray-400 dark:text-gray-600" viewBox="0 0 48 48" fill="none">
                      <path d="M14 30C14 30 11 33 8 33C8 30 7 28 7 27C4.5 25 3 21.8 3 18C3 10.8 10.6 5 20 5C29.4 5 37 10.8 37 18C37 25.2 29.4 31 20 31C17.9 31 15.9 30.7 14 30Z" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="animate-bubble-left" />
                      <path d="M34 33C32.1 33.7 30.1 34 28 34C18.6 34 11 28.2 11 21C11 20.7 11 20.3 11.1 20M41 21C43.5 23 45 26.2 45 30C45 33.8 43.5 37 41 39C41 40 40 42 37 45C37 42 34 39 34 39C32.1 39.7 30.1 40 28 40C22.4 40 17.5 38.3 14.7 35.7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="animate-bubble-right" />
                      <text x="16" y="21" font-size="10" font-family="system-ui, -apple-system, sans-serif" fill="currentColor" class="animate-text-a font-semibold">A</text>
                      <text x="27" y="32" font-size="10" font-family="system-ui, -apple-system, sans-serif" fill="currentColor" class="animate-text-b font-semibold">文</text>
                    </svg>
                    <p v-if="isStartingNextBatch" class="text-xs font-medium text-gray-500 dark:text-gray-400 animate-pulse">
                      Loading your next batch...
                    </p>
                  </div>
                </div>

                <!-- Active Flashcard Frame -->
                <div v-else-if="currentCard" key="card" class="absolute inset-0 z-10 card-perspective">
                  <div :class="[cardAnimState === 'exiting' ? 'card-exit' : cardAnimState === 'entering' ? 'card-enter' : '']" class="h-full w-full preserve-3d">

                    <!-- Flashcard -->
                    <div
                      @click="handleCardFlip"
                      class="relative h-full w-full preserve-3d card-flip-transition"
                      :style="{ transform: isFlipped ? 'rotateY(180deg)' : 'rotateY(0deg)' }"
                      :class="[isEditing ? 'cursor-default' : 'cursor-pointer']"
                    >
                      <!-- Front Side -->
                      <FlashcardFront 
                        :class="[isFlipped ? 'pointer-events-none' : '']"
                        :style="{ transform: 'translateZ(1px)' }"
                        :current-card="currentCard" 
                        :language-names="languageNames" 
                        :language-colors="languageColors" 
                        :is-flipped="isFlipped"
                        :is-editing="isEditing"
                        @open-examples="handleOpenExamplesFromWord"
                      />

                      <!-- Back Side -->
                      <FlashcardBack 
                        :class="[!isFlipped ? 'pointer-events-none' : '']"
                        :style="{ transform: 'rotateY(180deg) translateZ(1px)' }"
                        :current-card="currentCard" 
                        :language-names="languageNames" 
                        :language-colors="languageColors" 
                        :is-flipped="isFlipped"
                        :is-editing="isEditing" 
                        :is-saving-edit="isSavingEdit" 
                        v-model:editFront="editFront" 
                        v-model:editBack="editBack" 
                        v-model:editPronunciation="editPronunciation" 
                        v-model:editMemoryHook="editMemoryHook" 
                        @open-audio="openAudio" 
                        @start-edit="startEdit" 
                        @cancel-edit="cancelEdit" 
                        @save-edit="saveEdit" 
                        @open-examples="handleOpenExamplesFromWord"
                      />
                    </div>

                  </div>
                </div>

                <!-- Batch Complete Overlay -->
                <div v-else-if="isBatchComplete" key="complete" class="relative z-15 flex flex-col items-center justify-center text-center p-4 sm:p-6 space-y-4 min-h-[215px] sm:min-h-[256px]">
                  <div class="w-full max-w-sm space-y-2.5 pb-3">
                    <h3 class="text-base sm:text-lg font-bold text-gray-900 dark:text-white">
                      {{ hasReachedDailyGoal ? 'Congratulations! Daily Goal Reached!' : `${userDailyGoal} is your daily goal 🎯` }}
                    </h3>

                    <!-- Filled range progress bar -->
                    <div class="relative w-full h-6 bg-gray-200 dark:bg-gray-800 rounded-full overflow-hidden border border-gray-300/70 dark:border-gray-700/70">
                      <div
                        class="h-full rounded-full transition-all duration-300 ease-out"
                        :class="hasReachedDailyGoal ? 'bg-emerald-600' : 'bg-emerald-500/45 dark:bg-emerald-500/35'"
                        :style="{ width: `${dailyGoalPercentage}%` }"
                      />
                      <div
                        class="absolute inset-0 flex items-center justify-center text-xs font-mono font-bold drop-shadow-xs pointer-events-none"
                        :class="hasReachedDailyGoal ? 'text-white' : ((cardStats?.todayReviewedCount ?? 0) === 0 ? 'text-gray-700 dark:text-gray-200' : 'text-gray-900 dark:text-white')"
                      >
                        {{ cardStats?.todayReviewedCount ?? 0 }} of {{ userDailyGoal }}
                      </div>
                    </div>

                    <p v-if="!hasReachedDailyGoal" class="text-base sm:text-lg font-bold text-gray-900 dark:text-white italic pt-1">
                      Keep it going! 🚀
                    </p>
                    <div v-if="hasReachedDailyGoal" class="space-y-2 pt-0.5">
                      <p class="text-xs text-gray-600 dark:text-gray-300">
                        {{ userDailyGoal }} is your daily goal — you achieved it! You can either continue testing below, or do an activity:
                      </p>
                      <select
                        v-model="batchCompleteActivityPath"
                        @change="onBatchCompleteActivitySelect"
                        class="w-full px-3 py-2.5 bg-gray-50 dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700/80 rounded-xl text-gray-900 dark:text-white font-medium text-xs focus:outline-hidden focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                      >
                        <option value="" disabled>Choose an activity or page...</option>
                        <option
                          v-for="dest in batchCompleteDestinations"
                          :key="dest.path"
                          :value="dest.path"
                        >
                          {{ dest.title }}
                        </option>
                      </select>
                    </div>
                  </div>

                  <div class="w-full max-w-sm space-y-2.5 text-left">
                    <p class="text-xs text-gray-600 dark:text-gray-300 text-center">
                      Change what you want to test, or keep it the same:
                    </p>

                    <!-- Language dropdown (Desktop popover + Mobile bottom sheet) -->
                    <div class="relative" ref="batchCompleteLanguageDropdownRef">
                      <button
                        type="button"
                        @click="isBatchCompleteGroupDropdownOpen = false; isBatchCompleteLanguageDropdownOpen = !isBatchCompleteLanguageDropdownOpen"
                        class="w-full flex items-center justify-between pl-3 pr-2.5 py-2.5 border rounded-xl font-semibold text-xs focus:outline-hidden focus:ring-2 focus:ring-indigo-500 cursor-pointer text-left transition-all"
                        :class="batchCompleteLanguage === 'all' ? 'bg-gray-50 dark:bg-gray-800/90 border-gray-200 dark:border-gray-700/80 text-gray-900 dark:text-white' : ''"
                        :style="batchCompleteLanguage !== 'all' ? { backgroundColor: getLanguageColor(batchCompleteLanguage), borderColor: getLanguageColor(batchCompleteLanguage), color: getLanguageContrastTextColor(batchCompleteLanguage) } : undefined"
                      >
                        <span
                          class="truncate"
                          :class="batchCompleteLanguage === 'all' ? 'text-gray-900 dark:text-white' : ''"
                          :style="batchCompleteLanguage !== 'all' ? { color: getLanguageContrastTextColor(batchCompleteLanguage) } : undefined"
                        >
                          {{ selectedBatchCompleteLanguageLabel }}
                        </span>
                        <div class="shrink-0 ml-1" :class="batchCompleteLanguage === 'all' ? 'text-gray-400' : 'opacity-80'">
                          <svg
                            class="h-3.5 w-3.5 transition-transform duration-200"
                            :class="{ 'rotate-180': isBatchCompleteLanguageDropdownOpen }"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
                          </svg>
                        </div>
                      </button>

                      <!-- Desktop popover -->
                      <div
                        v-if="isBatchCompleteLanguageDropdownOpen"
                        class="hidden sm:block absolute left-0 right-0 top-full mt-1.5 z-40 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700/80 rounded-xl shadow-xl p-2 space-y-1.5 text-xs"
                      >
                        <button
                          type="button"
                          @click="selectBatchCompleteLanguage('all')"
                          class="w-full text-left px-3 py-2 rounded-xl flex items-center justify-between transition-colors cursor-pointer"
                          :class="batchCompleteLanguage === 'all' ? 'bg-gray-100 dark:bg-gray-800 font-semibold' : 'hover:bg-gray-50 dark:hover:bg-gray-800'"
                        >
                          <span class="text-gray-900 dark:text-white">All languages</span>
                          <span class="font-normal opacity-85">
                            {{ totalAvailableMatching < userGroupSize ? `${totalAvailableMatching} of ${userGroupSize} cards` : totalAvailableMatching }}
                          </span>
                        </button>
                        <button
                          v-for="lang in availableLanguages"
                          :key="lang.code"
                          type="button"
                          @click="selectBatchCompleteLanguage(lang.code)"
                          class="w-full text-left px-3 py-2 rounded-xl flex items-center justify-between transition-colors cursor-pointer"
                          :class="batchCompleteLanguage === lang.code ? 'font-bold ring-1 ring-inset ring-white/40' : 'font-semibold'"
                          :style="{ backgroundColor: getLanguageColor(lang.code), color: getLanguageContrastTextColor(lang.code) }"
                        >
                          <span class="font-semibold">{{ lang.name }}</span>
                          <span class="font-normal opacity-85">
                            {{ lang.isPartial ? `${lang.count} of ${userGroupSize} cards` : lang.count }}
                          </span>
                        </button>
                      </div>

                      <!-- Mobile bottom sheet -->
                      <div
                        v-if="isBatchCompleteLanguageDropdownOpen"
                        class="sm:hidden fixed inset-0 z-50 flex items-end bg-black/50 backdrop-blur-[1px]"
                        @click.self="isBatchCompleteLanguageDropdownOpen = false"
                      >
                        <div class="w-full bg-white dark:bg-gray-900 rounded-t-2xl border-t border-gray-200 dark:border-gray-800 shadow-2xl max-h-[75vh] flex flex-col">
                          <div class="flex justify-center pt-2.5 pb-1">
                            <div class="w-10 h-1 rounded-full bg-gray-300 dark:bg-gray-700" />
                          </div>
                          <div class="px-4 py-2 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between">
                            <span class="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">Choose Language</span>
                            <button type="button" @click="isBatchCompleteLanguageDropdownOpen = false" class="text-xs text-gray-400 hover:text-gray-200 px-2 py-1">Done</button>
                          </div>
                          <div class="overflow-y-auto p-3 space-y-2">
                            <button
                              type="button"
                              @click="selectBatchCompleteLanguage('all')"
                              class="w-full text-left px-4 py-3 rounded-xl flex items-center justify-between text-sm transition-colors"
                              :class="batchCompleteLanguage === 'all' ? 'bg-gray-100 dark:bg-gray-800 font-semibold' : ''"
                            >
                              <span class="text-gray-900 dark:text-white">All languages</span>
                              <span class="text-xs font-mono opacity-85">
                                {{ totalAvailableMatching < userGroupSize ? `${totalAvailableMatching} of ${userGroupSize} cards` : totalAvailableMatching }}
                              </span>
                            </button>
                            <button
                              v-for="lang in availableLanguages"
                              :key="`mob-lang-${lang.code}`"
                              type="button"
                              @click="selectBatchCompleteLanguage(lang.code)"
                              class="w-full text-left px-4 py-3 rounded-xl flex items-center justify-between text-sm transition-colors"
                              :class="batchCompleteLanguage === lang.code ? 'font-bold ring-1 ring-inset ring-white/40' : 'font-semibold'"
                              :style="{ backgroundColor: getLanguageColor(lang.code), color: getLanguageContrastTextColor(lang.code) }"
                            >
                              <span class="font-semibold">{{ lang.name }}</span>
                              <span class="text-xs font-mono opacity-85">
                                {{ lang.isPartial ? `${lang.count} of ${userGroupSize} cards` : lang.count }}
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    <!-- Group / Tag Dropdown (Desktop popover + Mobile bottom sheet) -->
                    <div class="relative" ref="batchCompleteGroupDropdownRef">
                      <button
                        type="button"
                        @click="isBatchCompleteLanguageDropdownOpen = false; isBatchCompleteGroupDropdownOpen = !isBatchCompleteGroupDropdownOpen"
                        class="w-full flex items-center justify-between pl-3 pr-2.5 py-2.5 bg-gray-50 dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700/80 rounded-xl text-gray-900 dark:text-white font-medium text-xs focus:outline-hidden focus:ring-2 focus:ring-indigo-500 cursor-pointer text-left transition-all"
                      >
                        <span class="truncate">{{ selectedBatchCompleteGroupLabel }}</span>
                        <div class="shrink-0 ml-1" :class="batchCompleteLanguage === 'all' ? 'text-gray-400' : 'opacity-80'">
                          <svg
                            class="h-3.5 w-3.5 transition-transform duration-200"
                            :class="{ 'rotate-180': isBatchCompleteGroupDropdownOpen }"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
                          </svg>
                        </div>
                      </button>

                      <!-- Desktop popover -->
                      <div
                        v-if="isBatchCompleteGroupDropdownOpen"
                        class="hidden sm:block absolute left-0 right-0 top-full mt-1.5 z-40 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700/80 rounded-xl shadow-xl p-2 space-y-1 text-xs max-h-64 overflow-y-auto"
                      >
                        <button
                          v-for="opt in strategyOptions"
                          :key="opt.id"
                          type="button"
                          @click="selectBatchCompleteGroup(opt.id)"
                          class="w-full text-left px-3 py-2 rounded-xl flex items-center justify-between transition-colors cursor-pointer"
                          :class="batchCompleteSelection === opt.id ? 'bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white font-semibold' : 'text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800'"
                        >
                          <span>{{ opt.label }}</span>
                        </button>
                        <div v-if="sortedTagGroups.length > 0" class="my-1 border-t border-gray-100 dark:border-gray-800" />
                        <button
                          v-for="tag in sortedTagGroups"
                          :key="`bc-tag-${tag.id}`"
                          type="button"
                          @click="selectBatchCompleteGroup(`tag:${tag.abbreviation}`)"
                          class="w-full text-left px-3 py-2 rounded-xl flex items-center justify-between transition-colors cursor-pointer"
                          :class="batchCompleteSelection === `tag:${tag.abbreviation}` ? 'bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white font-semibold' : 'text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800'"
                        >
                          <span>TAG: {{ tag.abbreviation }} ({{ tag._count?.flashcards ?? 0 }})</span>
                        </button>
                      </div>

                      <!-- Mobile bottom sheet -->
                      <div
                        v-if="isBatchCompleteGroupDropdownOpen"
                        class="sm:hidden fixed inset-0 z-50 flex items-end bg-black/50 backdrop-blur-[1px]"
                        @click.self="isBatchCompleteGroupDropdownOpen = false"
                      >
                        <div class="w-full bg-white dark:bg-gray-900 rounded-t-2xl border-t border-gray-200 dark:border-gray-800 shadow-2xl max-h-[75vh] flex flex-col">
                          <div class="flex justify-center pt-2.5 pb-1">
                            <div class="w-10 h-1 rounded-full bg-gray-300 dark:bg-gray-700" />
                          </div>
                          <div class="px-4 py-2 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between">
                            <span class="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">Choose Group</span>
                            <button type="button" @click="isBatchCompleteGroupDropdownOpen = false" class="text-xs text-gray-400 hover:text-gray-200 px-2 py-1">Done</button>
                          </div>
                          <div class="overflow-y-auto p-3 space-y-2">
                            <button
                              v-for="opt in strategyOptions"
                              :key="`mob-${opt.id}`"
                              type="button"
                              @click="selectBatchCompleteGroup(opt.id)"
                              class="w-full text-left px-4 py-3 rounded-xl flex items-center justify-between text-sm transition-colors"
                              :class="batchCompleteSelection === opt.id ? 'bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white font-semibold' : 'text-gray-800 dark:text-gray-200'"
                            >
                              <span>{{ opt.label }}</span>
                              <span v-if="batchCompleteSelection === opt.id" class="text-xs font-bold">✓</span>
                            </button>
                            <div v-if="sortedTagGroups.length > 0" class="my-1 border-t border-gray-100 dark:border-gray-800" />
                            <button
                              v-for="tag in sortedTagGroups"
                              :key="`mob-tag-${tag.id}`"
                              type="button"
                              @click="selectBatchCompleteGroup(`tag:${tag.abbreviation}`)"
                              class="w-full text-left px-4 py-3 rounded-xl flex items-center justify-between text-sm transition-colors"
                              :class="batchCompleteSelection === `tag:${tag.abbreviation}` ? 'bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white font-semibold' : 'text-gray-800 dark:text-gray-200'"
                            >
                              <span>TAG: {{ tag.abbreviation }} ({{ tag._count?.flashcards ?? 0 }})</span>
                              <span v-if="batchCompleteSelection === `tag:${tag.abbreviation}`" class="text-xs font-bold">✓</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    <!-- Tag Group Filter Switch (unlearned | all) on Batch Complete Screen -->
                    <div v-if="batchCompleteSelection.startsWith('tag:')" class="w-full flex items-center justify-between px-2.5 py-1.5 bg-gray-50 dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700/80 rounded-xl mb-2.5">
                      <span class="text-xs font-medium text-gray-600 dark:text-gray-400">Include</span>
                      <div class="inline-flex rounded-lg bg-gray-200/70 dark:bg-gray-900 p-0.5 text-xs font-semibold">
                        <button
                          type="button"
                          @click="setTagFilter('unlearned')"
                          class="px-2.5 py-1 rounded-md transition-all cursor-pointer"
                          :class="tagFilter === 'unlearned' ? 'bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-xs' : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'"
                        >
                          unlearned
                        </button>
                        <button
                          type="button"
                          @click="setTagFilter('all')"
                          class="px-2.5 py-1 rounded-md transition-all cursor-pointer"
                          :class="tagFilter === 'all' ? 'bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-xs' : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'"
                        >
                          all
                        </button>
                      </div>
                    </div>

                    <!-- Batch Size Stepper (1 to 7) -->
                    <div class="w-full flex items-center justify-between px-2 py-1.5 bg-gray-50 dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700/80 rounded-xl mb-3">
                      <button
                        type="button"
                        @click="stepBatchCompleteGroupSize(-1)"
                        :disabled="batchCompleteGroupSize <= 1"
                        class="w-7 h-7 rounded-lg bg-white dark:bg-gray-900 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 flex items-center justify-center text-gray-700 dark:text-gray-200 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        title="Decrease batch size"
                      >
                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M15 19l-7-7 7-7" /></svg>
                      </button>

                      <span class="text-sm font-semibold text-gray-900 dark:text-white select-none">
                        {{ batchCompleteGroupSize }} {{ batchCompleteGroupSize === 1 ? 'card per batch' : 'cards per batch' }}
                      </span>

                      <button
                        type="button"
                        @click="stepBatchCompleteGroupSize(1)"
                        :disabled="batchCompleteGroupSize >= 7"
                        class="w-7 h-7 rounded-lg bg-white dark:bg-gray-900 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700 flex items-center justify-center text-gray-700 dark:text-gray-200 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        title="Increase batch size"
                      >
                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M9 5l7 7-7 7" /></svg>
                      </button>
                    </div>

                    <!-- Test next batch button at the bottom — largest and most prominent -->
                    <button
                      type="button"
                      :disabled="isStartingNextBatch"
                      @click="startBatchFromComplete"
                      class="w-full py-4 px-6 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-extrabold rounded-2xl text-lg tracking-tight shadow-lg shadow-emerald-600/25 transition-all flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      <svg v-if="isStartingNextBatch" class="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" />
                        <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                      </svg>
                      <span>{{ isStartingNextBatch ? 'Starting next batch...' : 'Start next batch' }}</span>
                      <svg v-if="!isStartingNextBatch" class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M14 5l7 7m0 0l-7 7m7-7H3" /></svg>
                    </button>
                  </div>
                </div>

                <!-- Practice Session Completed -->
                <div v-else key="empty" class="absolute inset-0 z-10 flex flex-col items-center justify-center text-center p-6 bg-white dark:bg-gray-900 rounded-3xl border border-gray-200 dark:border-gray-800 shadow-xl space-y-3">
                  <span class="text-base font-semibold text-gray-700 dark:text-gray-300">No cards to test</span>
                  <div class="flex flex-col items-center gap-2 text-xs">
                    <NuxtLink to="/import" class="text-indigo-600 dark:text-indigo-400 hover:underline font-medium">
                      Import cards from Google Translate
                    </NuxtLink>
                    <span class="text-gray-400 dark:text-gray-500 cursor-not-allowed select-none">
                      Import cards from other users
                    </span>
                    <button 
                      type="button"
                      @click="selectStrategyOption('review_learned')"
                      class="text-indigo-600 dark:text-indigo-400 hover:underline font-medium cursor-pointer"
                    >
                      Retake cards you have learned
                    </button>
                  </div>
                </div>

              </Transition>
            </div>

            <!-- Nuanced info outside bottom of card: import date (left) and status (right) -->
            <div v-if="!isLoadingQueue && currentCard && !isBatchComplete" class="w-full flex items-center justify-between px-3 -mt-1 text-[10px] sm:text-[11px] text-gray-400/80 dark:text-gray-500 font-medium select-none">
              <span class="tracking-wider uppercase">{{ formatImportDate(currentCard.createdAt) }}</span>
              <span class="tracking-wider uppercase">{{ cardStatusLabel }}</span>
            </div>

            <!-- Front Card Actions Panel (Clean & First letter) inside dark panel -->
            <div v-if="!isLoadingQueue && currentCard && !isFlipped && !isEditing && !isBatchComplete" class="w-full bg-gray-50 dark:bg-gray-950 p-2 sm:p-2.5 rounded-xl border border-gray-100 dark:border-gray-800/60 space-y-1.5">
              <div class="flex justify-center items-center gap-2 flex-wrap">
                <button
                  type="button"
                  @click.stop="cleanCurrentCardFront"
                  class="px-4 sm:px-5 py-1.5 sm:py-2 bg-gray-50 hover:bg-gray-100 dark:bg-gray-800/40 dark:hover:bg-gray-800/60 text-gray-600 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 text-[10px] font-bold rounded-xl transition-all cursor-pointer"
                  title="Clean punctuation marks from both ends"
                >
                  Clean
                </button>
                <button
                  type="button"
                  @click.stop="toggleCurrentCardFirstLetter"
                  class="px-4 sm:px-5 py-1.5 sm:py-2 bg-gray-50 hover:bg-gray-100 dark:bg-gray-800/40 dark:hover:bg-gray-800/60 text-gray-600 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 text-[10px] font-bold rounded-xl transition-all cursor-pointer"
                  title="Toggle first letter between uppercase and lowercase"
                >
                  First letter
                </button>
                <button
                  type="button"
                  @click.stop="toggleCardHistory"
                  class="px-4 sm:px-5 py-1.5 sm:py-2 text-[10px] font-bold rounded-xl transition-all cursor-pointer"
                  :class="showCardHistory
                    ? 'bg-gray-200 dark:bg-gray-700 text-gray-900 dark:text-white'
                    : 'bg-gray-50 hover:bg-gray-100 dark:bg-gray-800/40 dark:hover:bg-gray-800/60 text-gray-600 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200'"
                  title="Show status change history for this card"
                >
                  History
                </button>
              </div>

              <!-- Collapsible Card Status History Area -->
              <div
                v-if="showCardHistory"
                class="mt-1.5 pt-2 border-t border-gray-200 dark:border-gray-800 text-[11px] text-gray-600 dark:text-gray-300 max-h-40 overflow-y-auto space-y-1 px-1"
              >
                <div v-if="cardHistoryLoading" class="flex items-center justify-center py-2 text-gray-400">
                  <svg class="w-3.5 h-3.5 animate-spin mr-1.5" fill="none" viewBox="0 0 24 24">
                    <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" />
                    <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  <span>Loading history...</span>
                </div>
                <div v-else-if="cardHistoryEntries.length === 0" class="text-center py-1 text-gray-400 dark:text-gray-500">
                  No status changes recorded yet.
                </div>
                <div
                  v-else
                  v-for="entry in cardHistoryEntries"
                  :key="entry.id"
                  class="flex items-start justify-between gap-3 py-0.5"
                >
                  <span class="font-medium text-gray-700 dark:text-gray-200 min-w-0 break-words leading-snug">
                    {{ formatHistoryActionLabel(entry.actionTaken) }}
                    <span v-if="formatHistoryActionDetails(entry.actionDetails)" class="font-normal text-gray-400 dark:text-gray-500">— {{ formatHistoryActionDetails(entry.actionDetails) }}</span>
                  </span>
                  <span class="text-[10px] font-mono text-gray-400 dark:text-gray-500 shrink-0 pt-0.5">
                    {{ formatHistoryTimestamp(entry.whenActedUpon) }}
                  </span>
                </div>
              </div>

              <!-- 2-second feedback note in yellow below buttons inside dark panel -->
              <div v-if="frontActionMessage" class="w-full flex justify-center text-center text-xs font-mono text-yellow-500 dark:text-yellow-400 font-medium">
                <span>({{ frontActionMessage }})</span>
              </div>
            </div>

            <!-- Single compact panel — visible when card is flipped and not editing -->
            <Transition name="fade-layout">
              <div v-if="!isLoadingQueue && currentCard && isFlipped && !isEditing" class="w-full bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-2 sm:p-3 space-y-2 sm:space-y-3">

                <!-- Rank Slider Section -->
                <FlashcardRankSlider v-model="sliderValue" @save-rank="debouncedSaveRank" />

                <!-- Status buttons Section -->
                <FlashcardStatusButtons :phrase="currentCard?.back" :action-note="backActionMessage" @action="markAction" @update-phrase="handleUpdatePhrase" @toggle-first-letter="toggleCurrentCardFirstLetter" />

                <!-- Action Buttons Box (3 examples, convert vous to tu, Italian ci/ne & verb conjugation) -->
                <div v-if="showExampleSentencesButton || isFrenchCardWithVous || isItalianCardWithCi || isItalianCardWithNe || verbMatch" class="bg-gray-50 dark:bg-gray-950 p-2.5 rounded-xl border border-gray-100 dark:border-gray-800/60 flex flex-wrap gap-2 items-center justify-center">
                  <button
                    v-if="showExampleSentencesButton"
                    @click.stop="openExampleSentences"
                    class="text-xs px-3 py-1.5 rounded-lg border border-amber-500/40 dark:border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 font-semibold transition-all duration-150 flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <span>3 examples with "{{ exampleTargetText }}"</span>
                    <svg class="w-3.5 h-3.5 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"></path></svg>
                  </button>

                  <button
                    v-if="isFrenchCardWithVous"
                    @click.stop="openVousToTuSearch"
                    class="text-xs px-3 py-1.5 rounded-lg border border-amber-500/40 dark:border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 font-semibold transition-all duration-150 flex items-center gap-1.5 cursor-pointer shadow-xs"
                    title="Search Google on converting vous to tu for this phrase"
                  >
                    <span>convert vous to tu</span>
                    <svg class="w-3.5 h-3.5 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"></path></svg>
                  </button>

                  <button
                    v-if="isItalianCardWithCi"
                    @click.stop="openItalianCiNeSearch('ci')"
                    class="text-xs px-3 py-1.5 rounded-lg border border-emerald-500/40 dark:border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 font-semibold transition-all duration-150 flex items-center gap-1.5 cursor-pointer shadow-xs"
                    title="Ask Google AI to explain in Italian and English why this phrase uses 'ci'"
                  >
                    <span>explain why 'ci'</span>
                    <svg class="w-3.5 h-3.5 text-emerald-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"></path></svg>
                  </button>

                  <button
                    v-if="isItalianCardWithNe"
                    @click.stop="openItalianCiNeSearch('ne')"
                    class="text-xs px-3 py-1.5 rounded-lg border border-emerald-500/40 dark:border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 font-semibold transition-all duration-150 flex items-center gap-1.5 cursor-pointer shadow-xs"
                    title="Ask Google AI to explain in Italian and English why this phrase uses 'ne'"
                  >
                    <span>explain why 'ne'</span>
                    <svg class="w-3.5 h-3.5 text-emerald-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"></path></svg>
                  </button>

                  <!-- French Verb Conjugation Buttons -->
                  <template v-if="verbMatch && cardLanguageCode === 'fr'">
                    <button
                      @click.stop="openLawlessFrench(verbMatch)"
                      class="text-xs px-3 py-1.5 rounded-lg border border-blue-500/40 dark:border-blue-500/30 bg-blue-500/10 hover:bg-blue-500/20 text-blue-800 dark:text-blue-300 font-semibold transition-all duration-150 flex items-center gap-1.5 cursor-pointer shadow-xs"
                      title="Lawless French Conjugation"
                    >
                      <img src="https://www.lawlessfrench.com/favicon.ico" class="w-4 h-4 rounded-xs" alt="Lawless French" />
                      <span>Lawless: {{ verbMatch }}</span>
                    </button>

                    <button
                      @click.stop="openReversoConjugator(verbMatch)"
                      class="text-xs px-3 py-1.5 rounded-lg border border-indigo-500/40 dark:border-indigo-500/30 bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-800 dark:text-indigo-300 font-semibold transition-all duration-150 flex items-center gap-1.5 cursor-pointer shadow-xs"
                      title="Reverso Conjugator"
                    >
                      <img src="https://www.google.com/s2/favicons?domain=reverso.net&sz=32" class="w-4 h-4 rounded-xs" alt="Reverso" />
                      <span>Reverso: {{ verbMatch }}</span>
                    </button>
                  </template>

                  <!-- Other Languages Verb Conjugation Button -->
                  <template v-else-if="verbMatch">
                    <button
                      @click.stop="openGenericVerbConjugation(verbMatch)"
                      class="text-xs px-3 py-1.5 rounded-lg border border-emerald-500/40 dark:border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 font-semibold transition-all duration-150 flex items-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <svg class="w-3.5 h-3.5 text-emerald-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"></path></svg>
                      <span>conjugate {{ verbMatch }}</span>
                    </button>
                  </template>
                </div>

                <!-- Tags Section -->
                <FlashcardTags 
                  :all-tags="allTags" 
                  :current-card="currentCard" 
                  :saving-fields="savingFields" 
                  v-model:is-adding-tag="isAddingTag" 
                  v-model:new-tag-value="newTagValue" 
                  @toggle-tag="toggleTag" 
                  @submit-new-tag="submitNewTag" 
                />

              </div>
            </Transition>

            <!-- Six most-used pages/activities links when the front of the card is showing -->
            <div
              v-if="!isLoadingQueue && currentCard && !isFlipped && !isEditing && !isBatchComplete && topSixPopularLinks.length > 0"
              class="w-full pt-3 pb-1"
            >
              <div class="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-xs sm:text-sm text-gray-500 dark:text-gray-400">
                <template v-for="(item, idx) in topSixPopularLinks" :key="item.path">
                  <NuxtLink
                    :to="item.path"
                    class="underline text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white transition-colors"
                  >
                    {{ item.title }}
                  </NuxtLink>
                  <span v-if="idx < topSixPopularLinks.length - 1" class="hidden sm:inline text-gray-400 dark:text-gray-600 opacity-60">|</span>
                </template>
              </div>
            </div>

          </div>
        </div>
        </template>

      </div>

      <!-- Logged Out: Welcome & Landing View -->
      <WelcomeScreen v-else />

    </ClientOnly>
  </div>
</template>

<style scoped>
.card-perspective {
  perspective: 1200px;
}
.card-flip-transition {
  transition: transform 0.18s cubic-bezier(0.2, 0.85, 0.4, 1.15);
}
.preserve-3d {
  transform-style: preserve-3d;
}
.rotate-y-180 {
  transform: rotateY(180deg);
}
.backface-hidden {
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
}

@keyframes slideExitLeft {
  0% {
    transform: translateX(0) rotateZ(0deg) scale(1);
    opacity: 1;
  }
  100% {
    transform: translateX(-105%) rotateZ(-4deg) scale(0.94);
    opacity: 0;
  }
}
@keyframes slideEnterRight {
  0% {
    transform: translateX(105%) rotateZ(4deg) scale(0.94);
    opacity: 0;
  }
  100% {
    transform: translateX(0) rotateZ(0deg) scale(1);
    opacity: 1;
  }
}
.card-exit {
  animation: slideExitLeft 0.2s cubic-bezier(0.25, 1, 0.5, 1) forwards;
  will-change: transform, opacity;
  pointer-events: none;
}
.card-enter {
  animation: slideEnterRight 0.22s cubic-bezier(0.2, 0.85, 0.4, 1.1) forwards;
  will-change: transform, opacity;
}

.content-fade-enter-active,
.content-fade-leave-active { transition: opacity 0.18s ease; }
.content-fade-enter-from,
.content-fade-leave-to     { opacity: 0; }

@keyframes fadeIn {
  from { opacity: 0; transform: scale(0.99) translateY(2px); }
  to   { opacity: 1; transform: scale(1) translateY(0); }
}
.animate-fade-in {
  animation: fadeIn 0.75s cubic-bezier(0.16, 1, 0.3, 1) forwards;
}

.placeholder-card {}
.dark .placeholder-card {}

@keyframes pulse-bubble-left {
  0%, 100% { opacity: 0.25; transform: scale(0.97); }
  50% { opacity: 0.85; transform: scale(1.03); }
}
@keyframes pulse-bubble-right {
  0%, 100% { opacity: 0.85; transform: scale(1.03); }
  50% { opacity: 0.25; transform: scale(0.97); }
}
.animate-bubble-left, .animate-text-a {
  animation: pulse-bubble-left 2.2s infinite ease-in-out;
  transform-origin: 20px 18px;
}
.animate-bubble-right, .animate-text-b {
  animation: pulse-bubble-right 2.2s infinite ease-in-out;
  transform-origin: 28px 30px;
}
.loader-fade-in {
  animation: fadeIn 0.6s ease-out forwards;
}

.fade-layout-enter-active {
  transition: opacity 0.3s cubic-bezier(0.25, 1, 0.5, 1);
}
.fade-layout-leave-active {
  transition: opacity 0.2s cubic-bezier(0.25, 1, 0.5, 1);
}
.fade-layout-enter-from {
  opacity: 0;
}
.fade-layout-leave-to {
  opacity: 0;
}
</style>
