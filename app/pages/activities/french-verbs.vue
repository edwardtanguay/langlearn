<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import rawFrenchVerbs from '../../../data-parsed/french-verbs.json'
import {
  ArrowPathIcon,
  CheckIcon,
  XMarkIcon,
  AcademicCapIcon,
  SparklesIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronLeftIcon,
  MagnifyingGlassIcon,
  PencilSquareIcon,
  AdjustmentsHorizontalIcon
} from '@heroicons/vue/24/outline'

interface FrenchVerb {
  verb: string
  kind: 'regular' | 'irregular'
  english: string
  present: string[]
  imparfait: string[]
  passeCompose: string[]
  passeSimple: string[]
  futurSimple: string[]
  conditionnelPresent: string[]
  subjonctifPresent: string[]
  subjonctifImparfait: string[]
  imperatif: string[]
  gerund: string
  pastParticiple: string
  irregularCells?: string[]
}

interface DifficultWord {
  id: string // `${verb}-${tenseKey}-${pronounIdx}`
  verb: string
  tenseKey: string
  tenseLabel: string
  pronounIdx: number
  pronounLabel: string
  correctAnswer: string
  errorCount: number
  learned: boolean
}

useHead({
  title: 'LangLearn - French Verbs',
  meta: [
    { name: 'description', content: 'Master French verb conjugations across tenses and pronouns.' }
  ]
})

const verbs = rawFrenchVerbs as FrenchVerb[]

const { isAdmin, isMember, fetchRole } = useCurrentUser()
const canRequestVerb = computed(() => isAdmin.value || isMember.value)

// Per-verb English translation reveal state (not persisted)
const revealedEnglishVerbs = ref<Record<string, boolean>>({})

function toggleEnglishReveal(verbName: string) {
  revealedEnglishVerbs.value[verbName] = !revealedEnglishVerbs.value[verbName]
}

function isEnglishRevealed(verbName: string): boolean {
  return !!revealedEnglishVerbs.value[verbName]
}

// Per-verb irregular cells highlight toggle state
const highlightedIrregularVerbs = ref<Record<string, boolean>>({})

function toggleIrregularHighlight(verbName: string) {
  highlightedIrregularVerbs.value[verbName] = !highlightedIrregularVerbs.value[verbName]
}

function isIrregularHighlighted(verbName: string): boolean {
  return !!highlightedIrregularVerbs.value[verbName]
}

const STUDY_TENSE_KEY_MAP: Record<string, string> = {
  'past-compose': 'passeCompose',
  'past-imparfait': 'imparfait',
  'past-simple': 'passeSimple',
  'fut-simple': 'futurSimple',
  'fut-present': 'present'
}

function isCellIrregularHighlighted(verb: FrenchVerb, tenseKey: string, pIdx?: number): boolean {
  if (!isIrregularHighlighted(verb.verb) || !verb.irregularCells?.length) return false
  const mappedKey = STUDY_TENSE_KEY_MAP[tenseKey] || tenseKey
  const lookup = pIdx === undefined ? mappedKey : `${mappedKey}:${pIdx}`
  return verb.irregularCells.includes(lookup)
}

function getIrregularCellHighlightClass(verb: FrenchVerb, tenseKey: string, pIdx?: number): string {
  if (!isCellIrregularHighlighted(verb, tenseKey, pIdx)) return ''
  return '!bg-amber-500/20 dark:!bg-amber-500/20 !border-amber-500/70 dark:!border-amber-400/70 !text-amber-900 dark:!text-amber-200 ring-1 ring-amber-400/40'
}

function getLawlessVerbSlug(verbName: string): string {
  return verbName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function scrollToVerbCard(verbName: string) {
  if (typeof document === 'undefined') return
  const el = document.getElementById(`verb-card-${verbName}`)
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
}

// Verb addition request state (optimistic UI with spinner & error revert)
type VerbRequestState = 'submitting' | 'requested' | 'error'
const verbRequestStates = ref<Record<string, VerbRequestState>>({})
const verbRequestErrors = ref<Record<string, string>>({})

function getVerbRequestKey(word: string): string {
  return normalizeForSearch(word.trim())
}

async function requestVerbAddition(rawWord: string) {
  const word = rawWord.trim()
  if (!word || !canRequestVerb.value) return
  const key = getVerbRequestKey(word)
  if (verbRequestStates.value[key] === 'submitting' || verbRequestStates.value[key] === 'requested') {
    return
  }

  verbRequestStates.value[key] = 'submitting'
  verbRequestErrors.value[key] = ''

  try {
    await $fetch('/api/version-items/quick-add', {
      method: 'POST',
      body: {
        type: 'BUGFIX',
        body: `frv: Added verb "${word}"`
      }
    })
    verbRequestStates.value[key] = 'requested'
  } catch (err: any) {
    verbRequestStates.value[key] = 'error'
    verbRequestErrors.value[key] = err?.data?.statusMessage || err?.message || 'Failed to submit request'
  }
}

// Mobile horizontal swipe for changing pronouns
const touchStartX = ref<number | null>(null)
const touchStartY = ref<number | null>(null)
const mobileSwipeDir = ref<'left' | 'right' | null>(null)
let mobileSwipeTimer: ReturnType<typeof setTimeout> | null = null

function triggerMobileSwipeFeedback(dir: 'left' | 'right') {
  mobileSwipeDir.value = null
  if (mobileSwipeTimer) clearTimeout(mobileSwipeTimer)
  nextTick(() => {
    mobileSwipeDir.value = dir
    mobileSwipeTimer = setTimeout(() => {
      mobileSwipeDir.value = null
    }, 220)
  })
}

function handleVerbTouchStart(event: TouchEvent) {
  if (!isMobile.value || event.touches.length !== 1) return
  const touch = event.touches[0]
  if (!touch) return
  touchStartX.value = touch.clientX
  touchStartY.value = touch.clientY
}

function handleVerbTouchEnd(event: TouchEvent, verbName?: string) {
  if (!isMobile.value || touchStartX.value === null || touchStartY.value === null) return
  const touch = event.changedTouches[0]
  if (!touch) {
    touchStartX.value = null
    touchStartY.value = null
    return
  }
  const dx = touch.clientX - touchStartX.value
  const dy = touch.clientY - touchStartY.value
  touchStartX.value = null
  touchStartY.value = null

  if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy) * 1.2) {
    if (dx < 0) {
      if (verbName) nextVerbMobilePronoun(verbName)
      else nextMobilePronoun()
    } else {
      if (verbName) prevVerbMobilePronoun(verbName)
      else prevMobilePronoun()
    }
  }
}

const PRONOUNS = [
  { idx: 0, label: 'je' },
  { idx: 1, label: 'tu' },
  { idx: 2, label: 'il/elle' },
  { idx: 3, label: 'nous' },
  { idx: 4, label: 'vous' },
  { idx: 5, label: 'ils/elles' }
]

const FINITE_TENSES = [
  { key: 'present', label: 'Présent' },
  { key: 'imparfait', label: 'Imparfait' },
  { key: 'passeCompose', label: 'Passé Composé' },
  { key: 'passeSimple', label: 'Passé Simple' },
  { key: 'futurSimple', label: 'Futur Simple' },
  { key: 'conditionnelPresent', label: 'Conditionnel' },
  { key: 'subjonctifPresent', label: 'Subjonctif Présent' },
  { key: 'subjonctifImparfait', label: 'Subjonctif Imparfait' },
  { key: 'imperatif', label: 'Impératif' }
] as const

const TENSES = [
  { key: 'present', label: 'Présent' },
  { key: 'imparfait', label: 'Imparfait' },
  { key: 'passeCompose', label: 'Passé Comp.' },
  { key: 'passeSimple', label: 'Passé Simple' },
  { key: 'futurSimple', label: 'Futur' },
  { key: 'conditionnelPresent', label: 'Conditionnel' },
  { key: 'subjonctifPresent', label: 'Subj. prés.' },
  { key: 'subjonctifImparfait', label: 'Subj. imp.' },
  { key: 'imperatif', label: 'Impératif' },
  { key: 'gerund', label: 'Part. prés.' },
  { key: 'pastParticiple', label: 'Part. passé' }
] as const

type TenseKey = typeof TENSES[number]['key']

// Selection & Controls State
const selectedVerbs = ref<string[]>(['être', 'avoir', 'faire'])
const selectedTenses = ref<string[]>(TENSES.map(t => t.key))
const selectedPronouns = ref<number[]>(PRONOUNS.map(p => p.idx))
const isTestMode = ref(false)
const showControls = ref(true)
const isIdeaBoxOpen = useState('isIdeaBoxOpen', () => false)

function isTypingInExternalInput(target?: EventTarget | null): boolean {
  if (isIdeaBoxOpen.value) return true
  if (isSearchActiveOrFocused.value || isSearching.value) return true
  const checkEl = (el: HTMLElement | null | undefined) => {
    if (!el) return false
    if (el.id === 'random-test-input' || el.id?.startsWith('input-')) return false
    const tag = el.tagName?.toLowerCase()
    return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable || el.hasAttribute('contenteditable')
  }
  if (checkEl(target as HTMLElement | null)) return true
  if (typeof document !== 'undefined' && checkEl(document.activeElement as HTMLElement | null)) return true
  return false
}

// Mobile & Layout State
const isPageLoading = ref(false)
let pageLoadTimer: any = null
const isMobile = ref(false)
const isAndroidChrome = ref(false)
const isMobileDrawerOpen = ref(false)
const currentMobilePronounIdx = ref(0)
const verbMobilePronounIdx = ref<Record<string, number>>(
  Object.fromEntries(verbs.map(v => [v.verb, 0]))
)
const activeStudyVerb = ref<string | null>(null)

function checkMobile() {
  if (typeof window !== 'undefined') {
    isMobile.value = window.innerWidth < 640
  }
  if (typeof navigator !== 'undefined') {
    const ua = navigator.userAgent || ''
    const uaData = (navigator as any).userAgentData
    const isAndroid = /Android/i.test(ua) || (uaData?.platform && /Android/i.test(uaData.platform))
    const isChrome = /Chrome\//i.test(ua) && !/EdgA|OPR|SamsungBrowser|Firefox/i.test(ua)
    isAndroidChrome.value = Boolean(isAndroid && isChrome)
  }
}

function getVerbMobilePronounIdx(verbName: string): number {
  return verbMobilePronounIdx.value[verbName] ?? currentMobilePronounIdx.value
}

function getVerbMobilePronoun(verbName: string) {
  const idx = getVerbMobilePronounIdx(verbName)
  return PRONOUNS[idx] || PRONOUNS[0]
}

function getDisplayedPronounsForVerb(_verbName: string) {
  return PRONOUNS
}

function blurActiveSearchInput() {
  if (typeof document !== 'undefined') {
    const mobileSearch = document.getElementById('verb-search-input-mobile') as HTMLInputElement | null
    if (mobileSearch && document.activeElement === mobileSearch) {
      mobileSearch.blur()
    }
    const desktopSearch = document.getElementById('verb-search-input') as HTMLInputElement | null
    if (desktopSearch && document.activeElement === desktopSearch) {
      desktopSearch.blur()
    }
    if (document.activeElement && (document.activeElement.id === 'verb-search-input-mobile' || document.activeElement.id === 'verb-search-input')) {
      (document.activeElement as HTMLElement).blur()
    }
  }
}

function getEffectiveCurrentMobilePronounIdx(verbName?: string): number {
  if (verbName) return getVerbMobilePronounIdx(verbName)
  const visibleList = isSearching.value ? searchMatchingVerbs.value : filteredVerbList.value
  if (activeStudyVerb.value && visibleList.some(v => v.verb === activeStudyVerb.value)) {
    return getVerbMobilePronounIdx(activeStudyVerb.value)
  }
  if (visibleList.length > 0) {
    return getVerbMobilePronounIdx(visibleList[0]!.verb)
  }
  return currentMobilePronounIdx.value
}

function prevVerbMobilePronoun(verbName?: string) {
  blurActiveSearchInput()
  const curr = getEffectiveCurrentMobilePronounIdx(verbName)
  const nextIdx = (curr - 1 + PRONOUNS.length) % PRONOUNS.length
  currentMobilePronounIdx.value = nextIdx
  for (const v of verbs) {
    verbMobilePronounIdx.value[v.verb] = nextIdx
  }
  triggerMobileSwipeFeedback('right')
}

function nextVerbMobilePronoun(verbName?: string) {
  blurActiveSearchInput()
  const curr = getEffectiveCurrentMobilePronounIdx(verbName)
  const nextIdx = (curr + 1) % PRONOUNS.length
  currentMobilePronounIdx.value = nextIdx
  for (const v of verbs) {
    verbMobilePronounIdx.value[v.verb] = nextIdx
  }
  triggerMobileSwipeFeedback('left')
}

function prevMobilePronoun() {
  blurActiveSearchInput()
  prevVerbMobilePronoun()
}

function nextMobilePronoun() {
  blurActiveSearchInput()
  nextVerbMobilePronoun()
}

function isGerundAnswerShown(verb: FrenchVerb): boolean {
  if (isSearching.value) return true
  if (isRandomTestMode.value && currentRandomTarget.value && currentRandomTarget.value.verb.verb === verb.verb) {
    if (currentRandomTarget.value.tenseKey === 'gerund') {
      return isMobileRandomRevealed.value || isPeeking.value
    }
    return isPeeking.value || isMobileCellRevealed(getCellKey(verb.verb, 'gerund', 0))
  }
  if (!isTestMode.value) return true
  if (!selectedTenses.value.includes('gerund')) {
    return isVerbPeeking(verb.verb) || isMobileCellRevealed(getCellKey(verb.verb, 'gerund', 0))
  }
  return isCellPeeking(`input-${verb.verb}-gerund`, verb.verb) || isMobileCellRevealed(getCellKey(verb.verb, 'gerund', 0))
}

function isParticipleAnswerShown(verb: FrenchVerb): boolean {
  if (isSearching.value) return true
  if (isRandomTestMode.value && currentRandomTarget.value && currentRandomTarget.value.verb.verb === verb.verb) {
    if (currentRandomTarget.value.tenseKey === 'pastParticiple') {
      return isMobileRandomRevealed.value || isPeeking.value
    }
    return isPeeking.value || isMobileCellRevealed(getCellKey(verb.verb, 'pastParticiple', 0))
  }
  if (!isTestMode.value) return true
  if (!selectedTenses.value.includes('pastParticiple')) {
    return isVerbPeeking(verb.verb) || isMobileCellRevealed(getCellKey(verb.verb, 'pastParticiple', 0))
  }
  return isCellPeeking(`input-${verb.verb}-pastParticiple`, verb.verb) || isMobileCellRevealed(getCellKey(verb.verb, 'pastParticiple', 0))
}

function shouldShortenMobileGerPar(verb?: FrenchVerb | null): boolean {
  if (!verb) return false
  const gerundClean = (verb.gerund || '').split('/')[0].trim()
  if (gerundClean.length < 8) return false
  return isGerundAnswerShown(verb) && isParticipleAnswerShown(verb)
}


const mobileRevealedCells = ref<Record<string, boolean>>({})

function revealMobileCell(cellKey: string) {
  if (hintState.value && hintState.value.cellKey === cellKey) {
    if (hintState.value.timer) clearTimeout(hintState.value.timer)
    hintState.value = null
  }
  mobileRevealedCells.value[cellKey] = true
}

function isMobileCellRevealed(cellKey: string): boolean {
  return !!mobileRevealedCells.value[cellKey]
}

function getVerbRevealedPercent(verb: FrenchVerb): number {
  let total = 0
  let revealed = 0

  if (selectedTenses.value.includes('gerund') && verb.gerund && verb.gerund !== '-') {
    total += 1
    if (isMobileCellRevealed(getCellKey(verb.verb, 'gerund', 0))) {
      revealed += 1
    }
  }

  if (selectedTenses.value.includes('pastParticiple') && verb.pastParticiple && verb.pastParticiple !== '-') {
    total += 1
    if (isMobileCellRevealed(getCellKey(verb.verb, 'pastParticiple', 0))) {
      revealed += 1
    }
  }

  for (const tense of FINITE_TENSES) {
    if (selectedTenses.value.includes(tense.key)) {
      const forms = ((verb as any)[tense.key] as string[]) || []
      for (const pIdx of selectedPronouns.value) {
        const val = forms[pIdx]
        if (val && val !== '-' && val !== '*') {
          total += 1
          if (isMobileCellRevealed(getCellKey(verb.verb, tense.key, pIdx))) {
            revealed += 1
          }
        }
      }
    }
  }

  if (total === 0) return 0
  return Math.round((revealed / total) * 100)
}

function handleDashCellClick(cellKey: string, rawWord: string, context?: VerbExampleContext) {
  if (isPeeking.value || isMobileCellRevealed(cellKey)) {
    openGoogleExamples(rawWord, context)
  } else {
    revealMobileCell(cellKey)
  }
}

function triggerMobileHint() {
  if (isRandomTestMode.value && currentRandomTarget.value) {
    if (isMobileRandomRevealed.value) return
    const cleanAnswer = currentRandomTarget.value.expected.split('/')[0].trim()
    const current = randomTestAnswer.value || ''
    const nextLen = current.length + 1
    if (hintState.value?.timer) clearTimeout(hintState.value.timer)
    if (nextLen < cleanAnswer.length) {
      randomTestAnswer.value = cleanAnswer.slice(0, nextLen)
      const key = randomKey.value
      hintState.value = {
        cellKey: key,
        originalValue: '',
        count: nextLen,
        timer: setTimeout(() => {
          if (hintState.value && hintState.value.cellKey === key) {
            hintState.value.active = false
          }
        }, 1000),
        active: true
      }
    } else {
      randomTestAnswer.value = cleanAnswer
      isMobileRandomRevealed.value = true
      randomTestStatus.value = 'correct'
      waitingForNextRandomKey.value = true
      hintState.value = null
    }
    return
  }
}

const isMobileRandomRevealed = ref(false)

function revealMobileRandomTarget() {
  if (isRandomTestMode.value && currentRandomTarget.value) {
    if (hintState.value?.timer) clearTimeout(hintState.value.timer)
    hintState.value = null
    isMobileRandomRevealed.value = true
    randomTestAnswer.value = currentRandomTarget.value.expected.split('/')[0].trim()
    waitingForNextRandomKey.value = true
  }
}

function triggerMobileHintForVerb(verbName: string) {
  const currentPronoun = getVerbMobilePronoun(verbName)
  if (!currentPronoun) return
  const pIdx = currentPronoun.idx
  const v = verbs.find(x => x.verb === verbName)
  if (!v) return

  for (const tense of FINITE_TENSES) {
    if (selectedTenses.value.includes(tense.key)) {
      const cellKey = getCellKey(verbName, tense.key, pIdx)
      if (!isMobileCellRevealed(cellKey)) {
        const expected = (((v as any)[tense.key] || [])[pIdx] || '').split('/')[0].trim()
        const current = userAnswers.value[cellKey] || ''
        const nextLen = current.length + 1
        if (hintState.value?.timer) clearTimeout(hintState.value.timer)
        if (nextLen < expected.length) {
          userAnswers.value[cellKey] = expected.slice(0, nextLen)
          hintState.value = {
            cellKey,
            originalValue: '',
            count: nextLen,
            timer: setTimeout(() => {
              if (hintState.value && hintState.value.cellKey === cellKey) {
                hintState.value.active = false
              }
            }, 1000),
            active: true
          }
        } else {
          userAnswers.value[cellKey] = expected
          revealMobileCell(cellKey)
          hintState.value = null
        }
        return
      }
    }
  }
}

function triggerPeekForVerb(verbName: string) {
  peekingVerb.value = verbName
  peekingExcludedInputId.value = null
  if (peekTimer) clearTimeout(peekTimer)
  if (peekFadeTimer) clearTimeout(peekFadeTimer)
  isPeeking.value = true
  peekFading.value = false
  peekTimer = setTimeout(() => {
    peekTimer = null
    isPeeking.value = false
    peekFading.value = false
    peekingVerb.value = null
    peekingExcludedInputId.value = null
  }, 1000)
}

function setMobilePronoun(idx: number) {
  if (idx >= 0 && idx < PRONOUNS.length) {
    currentMobilePronounIdx.value = idx
  }
}

const displayedPronouns = computed(() => {
  return PRONOUNS
})

function selectSingleVerbFromSearch(verbName: string) {
  selectedVerbs.value = [verbName]
  searchQuery.value = ''
  activeStudyVerb.value = verbName
  lastFocusedVerb.value = verbName
}

function handleVerbCardClick(verbName: string) {
  activeStudyVerb.value = verbName
  lastFocusedVerb.value = verbName
  if (isSearching.value && searchMatchingVerbs.value.length >= 1) {
    selectSingleVerbFromSearch(verbName)
  }
}

// Verb Groups
interface VerbGroup {
  id: string
  name: string
  verbs: string[]
}

const VERB_GROUPS: VerbGroup[] = [
  { id: 'all', name: 'all', verbs: [] },
  { id: 'core', name: 'core', verbs: ['être', 'avoir', 'faire', 'aller', 'dire'] },
  { id: 'modal', name: 'modal', verbs: ['pouvoir', 'vouloir', 'devoir', 'savoir'] },
  { id: 'regular-1', name: 'regular 1', verbs: ['parler', 'finir', 'attendre'] },
  { id: 'regular-2', name: 'regular 2', verbs: ['travailler', 'choisir', 'vendre'] },
  { id: 'regular-3', name: 'regular 3', verbs: ['donner', 'réussir', 'répondre'] },
  { id: 'regular', name: 'all regular', verbs: [] },
  { id: 'irregular', name: 'all irregular', verbs: [] }
]

const combineGroups = ref(false)
const studyTenseMode = ref<'standard' | 'past' | 'future'>('standard')

const allVerbNames = verbs.map(v => v.verb)
const regularVerbNames = verbs.filter(v => v.kind === 'regular').map(v => v.verb)
const irregularVerbNames = verbs.filter(v => v.kind === 'irregular').map(v => v.verb)
const selectedVerbsSet = computed(() => new Set(selectedVerbs.value))

function getGroupVerbs(group: VerbGroup): string[] {
  if (group.id === 'all') return allVerbNames
  if (group.id === 'regular') return regularVerbNames
  if (group.id === 'irregular') return irregularVerbNames
  return group.verbs
}

function selectVerbGroup(group: VerbGroup) {
  if (group.id === 'all') {
    selectedVerbs.value = [...allVerbNames]
    return
  }
  const groupVerbs = getGroupVerbs(group)
  if (combineGroups.value) {
    const activeSet = selectedVerbsSet.value
    const allPresent = groupVerbs.every(v => activeSet.has(v))
    if (allPresent) {
      const groupSet = new Set(groupVerbs)
      selectedVerbs.value = selectedVerbs.value.filter(v => !groupSet.has(v))
    } else {
      const merged = new Set([...selectedVerbs.value, ...groupVerbs])
      selectedVerbs.value = Array.from(merged)
    }
  } else {
    selectedVerbs.value = [...groupVerbs]
  }
}

function isGroupActive(group: VerbGroup): boolean {
  if (group.id === 'all') {
    return selectedVerbs.value.length === allVerbNames.length
  }
  const groupVerbs = getGroupVerbs(group)
  if (groupVerbs.length === 0) return false
  const activeSet = selectedVerbsSet.value
  if (combineGroups.value) {
    return groupVerbs.every(v => activeSet.has(v))
  }
  if (selectedVerbs.value.length !== groupVerbs.length) return false
  return groupVerbs.every(v => activeSet.has(v))
}

const activeExactGroupName = computed<string | null>(() => {
  const activeSet = selectedVerbsSet.value
  const matched = VERB_GROUPS.filter(group => {
    if (group.id === 'all') return false
    const groupVerbs = getGroupVerbs(group)
    return (
      groupVerbs.length > 0 &&
      selectedVerbs.value.length === groupVerbs.length &&
      groupVerbs.every(v => activeSet.has(v))
    )
  })
  return matched.length === 1 ? matched[0]!.name : null
})

const activeVerbListTextClass = computed(() => {
  const count = selectedVerbs.value.length
  if (count < 5) return 'text-base sm:text-lg'
  if (count <= 10) return 'text-sm sm:text-base'
  if (count <= 20) return 'text-xs sm:text-sm'
  return 'text-xs'
})

function toggleIndividualVerb(verbName: string) {
  if (!combineGroups.value) {
    selectedVerbs.value = [verbName]
    return
  }
  if (selectedVerbs.value.includes(verbName)) {
    selectedVerbs.value = selectedVerbs.value.filter(x => x !== verbName)
  } else {
    selectedVerbs.value = [...selectedVerbs.value, verbName]
  }
}

const alphabetizedVerbs = computed(() => {
  return [...verbs].sort((a, b) => a.verb.localeCompare(b.verb))
})

// "Verbs to Show" filter input
const verbListFilter = ref('')
const filteredAlphabetizedVerbs = computed(() => {
  const q = normalizeForSearch(verbListFilter.value.trim())
  if (!q) return alphabetizedVerbs.value
  return alphabetizedVerbs.value.filter(v => normalizeForSearch(v.verb).includes(q))
})

// Search state & helper functions
const searchQuery = ref('')
const isSearchActiveOrFocused = ref(false)
const previousShowControls = ref(true)
const pausedRandomTest = ref(false)
const pausedFullTest = ref(false)
const savedFocusInputId = ref('')

const searchTokens = computed<string[]>(() => {
  const raw = searchQuery.value.trim()
  if (!raw) return []
  return raw.split(/\s+/).filter(Boolean)
})

const normalizedSearchTokens = computed<string[]>(() => {
  return searchTokens.value.map(t => normalizeForSearch(t)).filter(Boolean)
})

function normalizeForSearch(str: string): string {
  if (!str) return ''
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

function highlightWordMatches(word: string, normQuery: string): string {
  const normWord = normalizeForSearch(word)
  const isCompleteWord = normWord === normQuery
  let res = ''
  let lastIdx = 0
  let searchPos = 0
  while ((searchPos = normWord.indexOf(normQuery, lastIdx)) !== -1) {
    const unmatchedBefore = word.slice(lastIdx, searchPos)
    if (unmatchedBefore) {
      res += isCompleteWord
        ? escapeHtml(unmatchedBefore)
        : `<span class="text-gray-900 dark:text-white">${escapeHtml(unmatchedBefore)}</span>`
    }
    const matchSlice = word.slice(searchPos, searchPos + normQuery.length)
    if (isCompleteWord) {
      res += escapeHtml(matchSlice)
    } else {
      res += `<span class="bg-[#333388]/20 dark:bg-[#818cf8]/30 text-gray-900 dark:text-white rounded-[2px]">${escapeHtml(matchSlice)}</span>`
    }
    lastIdx = searchPos + normQuery.length
  }
  const unmatchedAfter = word.slice(lastIdx)
  if (unmatchedAfter) {
    res += isCompleteWord
      ? escapeHtml(unmatchedAfter)
      : `<span class="text-gray-900 dark:text-white">${escapeHtml(unmatchedAfter)}</span>`
  }
  return res
}

function highlightText(text: string): string {
  if (!text || text === '—' || !searchQuery.value.trim()) {
    return escapeHtml(text || '')
  }

  const normQueries = [...normalizedSearchTokens.value].sort((a, b) => b.length - a.length)
  if (normQueries.length === 0) return escapeHtml(text)

  const normText = normalizeForSearch(text)
  const anyMatch = normQueries.some(q => normText.includes(q))
  if (!anyMatch) {
    return escapeHtml(text)
  }

  // Tokenize into words and delimiters (spaces, slashes, punctuation)
  const tokens = text.split(/([^\p{L}\p{M}]+)/u)
  let result = ''
  for (const token of tokens) {
    if (!token) continue
    const normToken = normalizeForSearch(token)
    const matchedQuery = normToken ? normQueries.find(q => normToken.includes(q)) : undefined
    if (matchedQuery) {
      result += highlightWordMatches(token, matchedQuery)
    } else {
      result += escapeHtml(token)
    }
  }
  return `<span>${result}</span>`
}

function verbMatchesSearch(v: FrenchVerb, normQuery: string): boolean {
  if (normalizeForSearch(v.verb).includes(normQuery)) return true
  if (v.english && normalizeForSearch(v.english).includes(normQuery)) return true
  if (v.gerund && normalizeForSearch(v.gerund).includes(normQuery)) return true
  if (v.pastParticiple && normalizeForSearch(v.pastParticiple).includes(normQuery)) return true
  for (const tense of FINITE_TENSES) {
    const forms = (v as any)[tense.key] as string[] || []
    for (const form of forms) {
      if (form && form !== '-' && form !== '*' && normalizeForSearch(form).includes(normQuery)) {
        return true
      }
    }
  }
  return false
}

const isSearching = computed(() => searchTokens.value.length > 0)

function cellMatchesSearch(text?: string | null): boolean {
  if (!text || text === '—' || text === '-' || !isSearching.value) return false
  const normQueries = normalizedSearchTokens.value
  if (normQueries.length === 0) return false
  const normText = normalizeForSearch(text)
  return normQueries.some(q => normText.includes(q))
}

function isExactSearchMatch(text?: string | null): boolean {
  if (!text || text === '—' || !isSearching.value) return false
  const normQueries = normalizedSearchTokens.value
  if (normQueries.length === 0) return false
  const normTrimmed = normalizeForSearch(text.trim())
  return normQueries.some(q => normTrimmed === q)
}

function getSearchCellClass(text?: string | null): string {
  if (!isSearching.value) {
    return 'bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-gray-100 border-gray-200 dark:border-gray-700'
  }
  if (!cellMatchesSearch(text)) {
    return 'bg-gray-100 dark:bg-gray-800 text-gray-400 dark:text-gray-300/75 border-gray-200 dark:border-gray-700'
  }
  if (isExactSearchMatch(text)) {
    return 'bg-gray-100 dark:bg-gray-800 text-[#333388] dark:text-[#818cf8] !border-[#333388] dark:!border-[#818cf8] shadow-[0_0_10px_rgba(255,255,255,0.4)] animate-pulse-bright relative z-10'
  }
  return 'bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-300 !border-[#333388]/50 dark:!border-[#818cf8]/50'
}

const showStudyTenseSwitcher = computed(() => isSearching.value || (!isTestMode.value && !isRandomTestMode.value))
const isPastOrFutureStudyView = computed(() => showStudyTenseSwitcher.value && studyTenseMode.value !== 'standard')

const STANDARD_GROUP_STARTS = new Set(['imparfait', 'futurSimple', 'subjonctifPresent', 'imperatif'])
const STANDARD_TINTED_GROUP_KEYS = new Set(['imparfait', 'passeCompose', 'passeSimple', 'subjonctifPresent', 'subjonctifImparfait'])
const COMPOUND_TENSE_KEYS = new Set([
  'passeCompose',
  'past-compose',
  'past-recent',
  'past-pqp',
  'fut-proche',
  'fut-anteriore'
])

function isCompoundTense(tenseKey: string): boolean {
  return COMPOUND_TENSE_KEYS.has(tenseKey)
}

function isRowTinted(tenseKey: string): boolean {
  const isStandardView = studyTenseMode.value === 'standard' || (!isSearching.value && (isTestMode.value || isRandomTestMode.value))
  return isStandardView && STANDARD_TINTED_GROUP_KEYS.has(tenseKey)
}

function getRowBorderClass(tenseKey: string, tenseIdx: number): string {
  if (tenseIdx === 0) return ''
  const isStandardView = studyTenseMode.value === 'standard' || (!isSearching.value && (isTestMode.value || isRandomTestMode.value))
  if (!isStandardView || STANDARD_GROUP_STARTS.has(tenseKey)) {
    return 'border-t border-gray-200 dark:border-gray-700'
  }
  return 'border-t border-dashed border-gray-200/70 dark:border-gray-700/60'
}

function getRowGroupBgClass(tenseKey: string): string {
  if (isRowTinted(tenseKey)) {
    return 'bg-gray-100 hover:bg-gray-50 dark:bg-white/[0.065] dark:hover:bg-white/[0.13]'
  }
  return 'hover:bg-gray-50/80 dark:hover:bg-white/[0.055]'
}

interface StudyRow {
  key: string
  label: string
  forms: string[]
}

const VENIR_PRESENT = ['viens de', 'viens de', 'vient de', 'venons de', 'venez de', 'viennent de']
const ALLER_PRESENT = ['vais', 'vas', 'va', 'allons', 'allez', 'vont']
const AVOIR_IMPARFAIT = ['avais', 'avais', 'avait', 'avions', 'aviez', 'avaient']
const ETRE_IMPARFAIT = ['étais', 'étais', 'était', 'étions', 'étiez', 'étaient']
const AVOIR_FUTURE = ['aurai', 'auras', 'aura', 'aurons', 'aurez', 'auront']
const ETRE_FUTURE = ['serai', 'seras', 'sera', 'serons', 'serez', 'seront']

function usesEtreAuxiliary(verb: FrenchVerb): boolean {
  const firstForm = (verb.passeCompose?.[0] || '').trim().toLowerCase()
  return firstForm.startsWith('suis ')
}

function getAgreedParticiple(pp: string, pronounIdx: number, isEtre: boolean): string {
  if (!isEtre || pronounIdx < 3) return pp
  return pp.endsWith('s') ? pp : `${pp}s`
}

function getStudyRowsForVerb(verb: FrenchVerb): StudyRow[] {
  if ((!isSearching.value && (isTestMode.value || isRandomTestMode.value)) || studyTenseMode.value === 'standard') {
    return FINITE_TENSES.map(t => ({
      key: t.key,
      label: t.label,
      forms: ((verb as any)[t.key] || []) as string[]
    }))
  }

  const inf = verb.verb
  const pp = verb.pastParticiple || '—'
  const isEtre = usesEtreAuxiliary(verb)
  const futAnterioreAux = isEtre ? ETRE_FUTURE : AVOIR_FUTURE
  const startsWithVowel = /^[aeiouhâêîôûéèëïü]/i.test(inf)

  if (studyTenseMode.value === 'past') {
    const pqpAux = isEtre ? ETRE_IMPARFAIT : AVOIR_IMPARFAIT
    const pqpForms = pqpAux.map((aux, idx) => {
      if (verb.passeCompose?.[idx] === '*') return '*'
      return `${aux} ${getAgreedParticiple(pp, idx, isEtre)}`
    })
    return [
      { key: 'past-compose', label: 'completed, recent past (Passé Composé)', forms: verb.passeCompose || [] },
      { key: 'past-imparfait', label: 'habit, description, background (Imparfait)', forms: verb.imparfait || [] },
      { key: 'past-pqp', label: 'had already done (Plus-que-parfait)', forms: pqpForms },
      { key: 'past-recent', label: 'just did (venir de)', forms: VENIR_PRESENT.map(v => startsWithVowel ? `${v.replace(/ de$/, " d'")}${inf}` : `${v} ${inf}`) },
      { key: 'past-simple', label: 'literary past (Passé Simple)', forms: verb.passeSimple || [] },
    ]
  }

  return [
    { key: 'fut-proche', label: 'going to do (Futur Proche)', forms: ALLER_PRESENT.map(a => `${a} ${inf}`) },
    { key: 'fut-simple', label: 'I will do (Futur Simple)', forms: verb.futurSimple || [] },
    { key: 'fut-present', label: 'present for near, scheduled future', forms: verb.present || [] },
    { key: 'fut-anteriore', label: 'I will have done (Futur Antérieur)', forms: futAnterioreAux.map((aux, idx) => `${aux} ${getAgreedParticiple(pp, idx, isEtre)}`) },
  ]
}

function getVerbSearchScore(v: FrenchVerb, normQuery: string): number {
  const normVerb = normalizeForSearch(v.verb)
  if (normVerb === normQuery) return 3

  const hasExactWord = (text?: string): boolean => {
    if (!text || text === '-') return false
    return normalizeForSearch(text)
      .split(/[\s/,;()]+/)
      .some(word => word === normQuery)
  }

  if (hasExactWord(v.gerund) || hasExactWord(v.pastParticiple)) return 2
  for (const tense of FINITE_TENSES) {
    const forms = (v as any)[tense.key] as string[] || []
    for (const form of forms) {
      if (hasExactWord(form)) return 2
    }
  }

  return verbMatchesSearch(v, normQuery) ? 1 : 0
}

const searchMatchingVerbs = computed(() => {
  const normTokens = normalizedSearchTokens.value
  if (normTokens.length === 0) return []

  if (normTokens.length === 1) {
    const q = normTokens[0]!
    return verbs
      .map((v, idx) => ({ v, idx, score: getVerbSearchScore(v, q) }))
      .filter(item => item.score > 0)
      .sort((a, b) => b.score - a.score || a.idx - b.idx)
      .map(item => item.v)
  }

  // Multi-verb search: union of verbs whose infinitive contains any token (case/accent-insensitive)
  const matched: { v: FrenchVerb; idx: number; score: number }[] = []
  verbs.forEach((v, idx) => {
    const normVerb = normalizeForSearch(v.verb)
    let bestScore = 0
    for (const q of normTokens) {
      if (normVerb === q) {
        bestScore = Math.max(bestScore, 3)
      } else if (normVerb.includes(q)) {
        bestScore = Math.max(bestScore, 2)
      }
    }
    if (bestScore > 0) {
      matched.push({ v, idx, score: bestScore })
    }
  })

  return matched
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .map(item => item.v)
})

const unmatchedSearchTokens = computed<string[]>(() => {
  const tokens = searchTokens.value
  if (tokens.length === 0) return []
  const isMulti = tokens.length > 1
  const seen = new Set<string>()
  const unmatched: string[] = []
  for (const token of tokens) {
    const norm = normalizeForSearch(token)
    if (!norm || seen.has(norm)) continue
    seen.add(norm)
    const hasMatch = isMulti
      ? verbs.some(v => normalizeForSearch(v.verb).includes(norm))
      : verbs.some(v => verbMatchesSearch(v, norm))
    if (!hasMatch) {
      unmatched.push(token)
    }
  }
  return unmatched
})

function handleSearchFocus() {
  isSearchActiveOrFocused.value = true
  const activeEl = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null
  if (activeEl && activeEl.id && !activeEl.id.startsWith('verb-search-input')) {
    savedFocusInputId.value = activeEl.id
  } else if (lastFocusedInputId.value && !lastFocusedInputId.value.startsWith('verb-search-input')) {
    savedFocusInputId.value = lastFocusedInputId.value
  }
  if (isRandomTestMode.value) {
    pausedRandomTest.value = true
  }
  if (isTestMode.value) {
    pausedFullTest.value = true
  }
}

function onSearchInputEvent(event: Event) {
  const target = event.target as HTMLInputElement | null
  if (target) {
    searchQuery.value = target.value
  }
  handleSearchInput()
}

function handleSearchInput() {
  isSearchActiveOrFocused.value = true
  if (searchQuery.value.trim()) {
    if (isRandomTestMode.value) {
      pausedRandomTest.value = true
    }
    if (isTestMode.value) {
      pausedFullTest.value = true
    }
    if (showControls.value) {
      previousShowControls.value = true
      showControls.value = false
    }
  } else {
    // When backspacing to empty, stay focused in the search box so the user can type a new word
    showControls.value = previousShowControls.value
  }
}

function handleSearchBlur(event: FocusEvent) {
  const related = event.relatedTarget as HTMLElement | null
  if (related && (related.id === 'verb-search-clear-btn' || related.closest('#verb-search-clear-btn'))) {
    return
  }
  isSearchActiveOrFocused.value = false
  if (!searchQuery.value.trim()) {
    resumePausedTests()
  }
}

function resumePausedTests() {
  if (isSearchActiveOrFocused.value || isSearching.value || (typeof document !== 'undefined' && document.activeElement?.id?.startsWith('verb-search-input'))) {
    return
  }
  showControls.value = previousShowControls.value
  if (pausedRandomTest.value) {
    pausedRandomTest.value = false
    nextTick(() => {
      if (isSearchActiveOrFocused.value || isSearching.value || document.activeElement?.id?.startsWith('verb-search-input')) return
      const el = document.getElementById('random-test-input') as HTMLInputElement | null
      if (el) {
        el.focus()
        if (randomTestAnswer.value) {
          const len = randomTestAnswer.value.length
          el.setSelectionRange(len, len)
        }
      }
    })
  } else if (pausedFullTest.value) {
    pausedFullTest.value = false
    if (savedFocusInputId.value) {
      nextTick(() => {
        if (isSearchActiveOrFocused.value || isSearching.value || document.activeElement?.id?.startsWith('verb-search-input')) return
        const el = document.getElementById(savedFocusInputId.value) as HTMLInputElement | null
        if (el) {
          el.focus()
        }
      })
    }
  }
}

function getMatchingPronounIndicesForVerb(verb: FrenchVerb): number[] {
  if (!isSearching.value) return []
  const rows = getStudyRowsForVerb(verb)
  const matched: number[] = []
  for (let pIdx = 0; pIdx < PRONOUNS.length; pIdx++) {
    if (rows.some(row => cellMatchesSearch(row.forms[pIdx]))) {
      matched.push(pIdx)
    }
  }
  return matched
}

watch([searchQuery, studyTenseMode], () => {
  if (!isSearching.value) return
  for (const verb of searchMatchingVerbs.value) {
    const matchingIndices = getMatchingPronounIndicesForVerb(verb)
    if (matchingIndices.length > 0) {
      const currIdx = getVerbMobilePronounIdx(verb.verb)
      if (!matchingIndices.includes(currIdx)) {
        verbMobilePronounIdx.value[verb.verb] = matchingIndices[0]!
      }
    }
  }
  if (searchMatchingVerbs.value.length > 0) {
    currentMobilePronounIdx.value = getVerbMobilePronounIdx(searchMatchingVerbs.value[0]!.verb)
  }
})

function clearSearch(focusInput = false) {
  searchQuery.value = ''
  if (focusInput) {
    isSearchActiveOrFocused.value = true
    nextTick(() => {
      const targetId = isMobile.value ? 'verb-search-input-mobile' : 'verb-search-input'
      const el = (document.getElementById(targetId) || document.getElementById('verb-search-input') || document.getElementById('verb-search-input-mobile')) as HTMLInputElement | null
      if (el) {
        el.focus()
      }
    })
    return
  }
  isSearchActiveOrFocused.value = false
  resumePausedTests()
}

// Clear confirmation states
const confirmClearAnswers = ref(false)
const confirmClearDifficult = ref(false)

// Testing Inputs and Validation
const userAnswers = ref<Record<string, string>>({})
const answerStatuses = ref<Record<string, 'correct' | 'incorrect' | null>>({})

// Retest Difficult Words Modal State
const showRetestModal = ref(false)
const difficultWords = ref<DifficultWord[]>([])
const retestAnswers = ref<Record<string, string>>({})
const retestStatuses = ref<Record<string, 'correct' | 'incorrect' | null>>({})

// Random Test Mode State
interface RandomTarget {
  verb: FrenchVerb
  tenseKey: string
  tenseLabel: string
  pronounIdx: number
  pronounLabel: string
  expected: string
}

const isRandomTestMode = ref(false)
const currentRandomTarget = ref<RandomTarget | null>(null)
const randomTestAnswer = ref('')
const randomTestStatus = ref<'correct' | 'incorrect' | null>(null)
const waitingForNextRandomKey = ref(false)
const showNextRandomControls = ref(false)
let nextRandomControlsTimer: any = null
let ignoreNextRandomKey = false
const isVerbZooming = ref(false)
let verbZoomTimer: any = null

function triggerVerbZoom() {
  if (verbZoomTimer) clearTimeout(verbZoomTimer)
  isVerbZooming.value = false
  nextTick(() => {
    isVerbZooming.value = true
    verbZoomTimer = setTimeout(() => {
      isVerbZooming.value = false
    }, 600)
  })
}

const isPillPulsing = ref(false)
let pillPulseTimer: any = null
let pillDelayTimer: any = null

function triggerPillPulse() {
  if (pillPulseTimer) clearTimeout(pillPulseTimer)
  isPillPulsing.value = false
  nextTick(() => {
    isPillPulsing.value = true
    pillPulseTimer = setTimeout(() => {
      isPillPulsing.value = false
    }, 700)
  })
}

function schedulePillPulse(delayMs: number = 0) {
  if (pillDelayTimer) clearTimeout(pillDelayTimer)
  isPillPulsing.value = false
  if (delayMs > 0) {
    pillDelayTimer = setTimeout(() => {
      triggerPillPulse()
    }, delayMs)
  } else {
    triggerPillPulse()
  }
}

const randomKey = computed(() => {
  if (!currentRandomTarget.value) return ''
  return `random-${currentRandomTarget.value.verb.verb}-${currentRandomTarget.value.tenseKey}-${currentRandomTarget.value.pronounIdx}`
})

// Hint state for ESC keypress
const hintState = ref<{
  cellKey: string
  originalValue: string
  count: number
  timer: any
  active: boolean
} | null>(null)

// Peek state for CTRL-ENTER keypress (1-second timed peek, excluding the currently focused cell)
const isPeeking = ref(false)
const peekFading = ref(false)
const peekingVerb = ref<string | null>(null)
const peekingExcludedInputId = ref<string | null>(null)
const lastFocusedVerb = ref('')
const lastFocusedInputId = ref('')
const activeFocusedVerb = ref<string | null>(null)
const activeFocusedTenseKey = ref<string | null>(null)
const activeFocusedPronounIdx = ref<number | null>(null)
let peekTimer: any = null
let peekFadeTimer: any = null

function resolvePeekTarget(): { targetVerb: string | null; restoreInputId: string; activeInputId: string | null } {
  const activeEl = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null

  if (!isTestMode.value && !isRandomTestMode.value) {
    return {
      targetVerb: activeStudyVerb.value || 'ALL',
      restoreInputId: '',
      activeInputId: null
    }
  }
  if (isRandomTestMode.value) {
    const isRandomInputFocused = activeEl?.id === 'random-test-input'
    return {
      targetVerb: currentRandomTarget.value?.verb?.verb || null,
      restoreInputId: 'random-test-input',
      activeInputId: isRandomInputFocused ? 'random-test-input' : null
    }
  }
  let targetInputIdToRestore = ''
  let activeInputId: string | null = null
  let targetVerb = ''
  if (activeEl && activeEl.id && activeEl.id.startsWith('input-')) {
    targetInputIdToRestore = activeEl.id
    activeInputId = activeEl.id
    const rawId = activeEl.id.slice('input-'.length)
    if (rawId.endsWith('-gerund')) {
      targetVerb = rawId.slice(0, -'-gerund'.length)
    } else if (rawId.endsWith('-pastParticiple')) {
      targetVerb = rawId.slice(0, -'-pastParticiple'.length)
    } else {
      const lastDash = rawId.lastIndexOf('-')
      if (lastDash !== -1) {
        const rest = rawId.slice(0, lastDash)
        const secondLastDash = rest.lastIndexOf('-')
        if (secondLastDash !== -1) {
          targetVerb = rest.slice(0, secondLastDash)
        }
      }
    }
  }
  if (!targetVerb) {
    targetVerb = lastFocusedVerb.value || filteredVerbList.value[0]?.verb || ''
    if (lastFocusedInputId.value) {
      targetInputIdToRestore = lastFocusedInputId.value
    }
  }
  return {
    targetVerb: targetVerb || null,
    restoreInputId: targetInputIdToRestore,
    activeInputId
  }
}

function triggerKeyboardPeek(isRepeat = false) {
  if (isRepeat) return
  if (peekTimer) { clearTimeout(peekTimer); peekTimer = null }
  if (peekFadeTimer) { clearTimeout(peekFadeTimer); peekFadeTimer = null }

  const { targetVerb, restoreInputId, activeInputId } = resolvePeekTarget()
  peekingVerb.value = targetVerb
  peekingExcludedInputId.value = activeInputId
  peekFading.value = false
  isPeeking.value = true

  peekTimer = setTimeout(() => {
    peekTimer = null
    isPeeking.value = false
    peekFading.value = false
    peekingVerb.value = null
    peekingExcludedInputId.value = null
    if (restoreInputId && typeof document !== 'undefined') {
      nextTick(() => {
        if (isTypingInExternalInput() || document.activeElement?.id?.startsWith('verb-search-input')) {
          return
        }
        const el = document.getElementById(restoreInputId) as HTMLInputElement | null
        if (el && document.activeElement !== el) {
          el.focus()
        }
      })
    }
  }, 1000)
}

function isVerbPeeking(verbName: string): boolean {
  if (!isPeeking.value) return false
  if (isRandomTestMode.value) {
    return currentRandomTarget.value?.verb?.verb === verbName
  }
  if (isTestMode.value) {
    return peekingVerb.value === verbName
  }
  if (peekingVerb.value === 'ALL') return true
  return peekingVerb.value === verbName
}

function isCellPeeking(inputId: string, verbName: string): boolean {
  if (!isVerbPeeking(verbName)) return false
  if (peekingExcludedInputId.value && peekingExcludedInputId.value === inputId) {
    return false
  }
  return true
}

function blankActiveCell() {
  if (import.meta.server) return

  if (isRandomTestMode.value) {
    if (waitingForNextRandomKey.value || randomTestStatus.value === 'correct') {
      return
    }
    randomTestAnswer.value = ''
    if (hintState.value && hintState.value.cellKey === randomKey.value) {
      if (hintState.value.timer) clearTimeout(hintState.value.timer)
      hintState.value = null
    }
    const el = document.getElementById('random-test-input') as HTMLInputElement | null
    if (el) {
      el.value = ''
      el.setSelectionRange(0, 0)
    }
    return
  }

  const activeEl = document.activeElement as HTMLInputElement | null
  if (!activeEl || !activeEl.id || !activeEl.id.startsWith('input-')) return

  const rawId = activeEl.id.slice('input-'.length)
  if (rawId.endsWith('-gerund')) {
    const verbName = rawId.slice(0, -'-gerund'.length)
    const cellKey = getCellKey(verbName, 'gerund', 0)
    userAnswers.value[cellKey] = ''
    answerStatuses.value[cellKey] = null
    if (hintState.value && hintState.value.cellKey === cellKey) {
      if (hintState.value.timer) clearTimeout(hintState.value.timer)
      hintState.value = null
    }
  } else if (rawId.endsWith('-pastParticiple')) {
    const verbName = rawId.slice(0, -'-pastParticiple'.length)
    const cellKey = getCellKey(verbName, 'pastParticiple', 0)
    userAnswers.value[cellKey] = ''
    answerStatuses.value[cellKey] = null
    if (hintState.value && hintState.value.cellKey === cellKey) {
      if (hintState.value.timer) clearTimeout(hintState.value.timer)
      hintState.value = null
    }
  } else {
    const lastDash = rawId.lastIndexOf('-')
    if (lastDash !== -1) {
      const pIdx = parseInt(rawId.slice(lastDash + 1), 10)
      const rest = rawId.slice(0, lastDash)
      const secondLastDash = rest.lastIndexOf('-')
      if (secondLastDash !== -1) {
        const tenseKey = rest.slice(secondLastDash + 1)
        const verbName = rest.slice(0, secondLastDash)
        const cellKey = getCellKey(verbName, tenseKey, pIdx)
        userAnswers.value[cellKey] = ''
        answerStatuses.value[cellKey] = null
        if (hintState.value && hintState.value.cellKey === cellKey) {
          if (hintState.value.timer) clearTimeout(hintState.value.timer)
          hintState.value = null
        }
      }
    }
  }

  activeEl.value = ''
  activeEl.setSelectionRange(0, 0)
}

function triggerPeek() {
  if (peekTimer) { clearTimeout(peekTimer); peekTimer = null }
  if (peekFadeTimer) { clearTimeout(peekFadeTimer); peekFadeTimer = null }

  const { targetVerb, restoreInputId } = resolvePeekTarget()
  peekingVerb.value = targetVerb
  peekingExcludedInputId.value = null
  peekFading.value = false
  isPeeking.value = true

  peekTimer = setTimeout(() => {
    peekTimer = null
    isPeeking.value = false
    peekFading.value = false
    peekingVerb.value = null
    peekingExcludedInputId.value = null
    if (restoreInputId && typeof document !== 'undefined') {
      nextTick(() => {
        if (isTypingInExternalInput() || document.activeElement?.id?.startsWith('verb-search-input')) {
          return
        }
        const el = document.getElementById(restoreInputId) as HTMLInputElement | null
        if (el) {
          el.focus()
        }
      })
    }
  }, 1000)
}

interface VerbExampleContext {
  verb?: string
  tenseKey?: string
  tenseLabel?: string
  pronounLabel?: string
}

function formatVerbPromptTarget(word: string, context?: VerbExampleContext): string {
  if (!context || !context.verb) {
    return `"${word}"`
  }
  const parts: string[] = [`verb: ${context.verb}`]
  if (context.tenseKey === 'infinitive' || (!context.tenseLabel && word === context.verb)) {
    parts.push('being used as an infinitive (not conjugated)')
  } else if (context.tenseKey === 'fut-present') {
    parts.push('present tense being used to express the future')
  } else if (context.tenseKey?.startsWith('past-') || context.tenseKey?.startsWith('fut-')) {
    if (context.tenseLabel) {
      parts.push(`usage: ${context.tenseLabel}`)
    }
  } else if (context.tenseLabel) {
    parts.push(`tense: ${context.tenseLabel}`)
  }
  if (context.pronounLabel && context.tenseKey !== 'gerund' && context.tenseKey !== 'pastParticiple' && context.tenseKey !== 'infinitive') {
    parts.push(`pronoun: ${context.pronounLabel}`)
  }
  return `"${word}" (${parts.join(', ')})`
}

let lastExamplePromptIdx = -1

function buildRandomVerbExamplePrompt(word: string, context?: VerbExampleContext): string {
  const target = formatVerbPromptTarget(word, context)
  const templates: ((w: string) => string)[] = [
    w => `give me three French sentences using the verb ${w} with English translations`,
    w => `could you create please three French phrases with the verb ${w} and translate them to English`,
    w => `generate 3 everyday French example sentences featuring ${w} with English meanings`,
    w => `write three natural French sentences that use the verb ${w} along with English translations`,
    w => `show me 3 different French phrases using ${w} and their English translations`,
    w => `please provide three short French sentences with ${w} translated into English`,
    w => `can you make 3 conversational French sentences with the verb ${w} and English translations`,
    w => `create three practical French examples using ${w} with English translations`,
    w => `give me 3 varied French phrases containing ${w} and translate each into English`,
    w => `come up with three French sentences using the verb form ${w} with English translations`,
    w => `list 3 authentic French sentences with ${w} and include their English translations`,
    w => `compose three distinct French phrases using ${w} with English translations`,
    w => `could you give me 3 useful French sentences with ${w} and their English equivalents`,
    w => `produce three French example phrases featuring the word ${w} with English translations`,
    w => `share 3 real-life French sentences using ${w} along with English translations`,
    w => `draft three clear French sentences that include ${w} with English translations`,
    w => `invent 3 creative French sentences using the verb ${w} and translate them to English`,
    w => `supply three common French phrases with ${w} and their English translations`
  ]

  let idx = Math.floor(Math.random() * templates.length)
  if (templates.length > 1 && idx === lastExamplePromptIdx) {
    idx = (idx + 1 + Math.floor(Math.random() * (templates.length - 1))) % templates.length
  }
  lastExamplePromptIdx = idx
  return templates[idx](target)
}

const STORAGE_EXAMPLE_MODE_KEY = 'langlearn_french_verb_example_mode'
const exampleActionMode = ref<'site' | 'clipboard'>('site')
const exampleCopiedFeedback = ref(false)
let exampleCopiedTimer: ReturnType<typeof setTimeout> | null = null

function loadExampleActionMode() {
  if (!import.meta.client) return
  try {
    const saved = localStorage.getItem(STORAGE_EXAMPLE_MODE_KEY)
    if (saved === 'site' || saved === 'clipboard') {
      exampleActionMode.value = saved
    }
  } catch {
    // Ignore storage errors
  }
}

function setExampleActionMode(mode: 'site' | 'clipboard') {
  exampleActionMode.value = mode
  if (import.meta.client) {
    try {
      localStorage.setItem(STORAGE_EXAMPLE_MODE_KEY, mode)
    } catch {
      // Ignore storage errors
    }
  }
}

function openGoogleExamples(rawWord: string, context?: VerbExampleContext) {
  if (!rawWord || !import.meta.client) return
  const cleanWord = rawWord.split('/')[0].trim()
  if (!cleanWord || cleanWord === '—' || cleanWord === '---' || cleanWord === '-' || cleanWord === 'n/a') return
  const query = buildRandomVerbExamplePrompt(cleanWord, context)
  if (exampleActionMode.value === 'clipboard') {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(query).catch(() => {})
    }
    exampleCopiedFeedback.value = true
    if (exampleCopiedTimer) clearTimeout(exampleCopiedTimer)
    exampleCopiedTimer = setTimeout(() => {
      exampleCopiedFeedback.value = false
    }, 2200)
    return
  }
  const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`
  window.open(url, '_blank')
}

function handleCellClick(
  event: MouseEvent,
  rawWord: string,
  isRevealedOrCorrect: boolean = false,
  context?: VerbExampleContext
) {
  if (isRevealedOrCorrect || event.detail === 3) {
    openGoogleExamples(rawWord, context)
  }
}

const STORAGE_DIFFICULT_KEY = 'langlearn_french_verb_difficulties'

function loadDifficultWords() {
  if (import.meta.client) {
    try {
      const saved = localStorage.getItem(STORAGE_DIFFICULT_KEY)
      if (saved) {
        difficultWords.value = JSON.parse(saved)
      }
    } catch (e) {
      console.error('Failed to load difficult words from storage', e)
    }
  }
}

function saveDifficultWords() {
  if (import.meta.client) {
    try {
      localStorage.setItem(STORAGE_DIFFICULT_KEY, JSON.stringify(difficultWords.value))
    } catch (e) {
      console.error('Failed to save difficult words to storage', e)
    }
  }
}

function recordError(
  verbName: string,
  tenseKey: string,
  tenseLabel: string,
  pronounIdx: number,
  pronounLabel: string,
  correctAnswer: string
) {
  const id = `${verbName}-${tenseKey}-${pronounIdx}`
  const existing = difficultWords.value.find(item => item.id === id)

  if (existing) {
    existing.errorCount += 1
    existing.learned = false
    existing.correctAnswer = correctAnswer
  } else {
    difficultWords.value.push({
      id,
      verb: verbName,
      tenseKey,
      tenseLabel,
      pronounIdx,
      pronounLabel,
      correctAnswer,
      errorCount: 1,
      learned: false
    })
  }
  saveDifficultWords()
}

function markAsLearned(id: string) {
  const item = difficultWords.value.find(w => w.id === id)
  if (item) {
    item.learned = true
    saveDifficultWords()
  }
}

function removeDifficultWord(id: string) {
  difficultWords.value = difficultWords.value.filter(w => w.id !== id)
  saveDifficultWords()
}

function clearAllDifficultWords() {
  difficultWords.value = []
  saveDifficultWords()
}

const activeDifficultWords = computed(() => {
  return difficultWords.value
    .filter(w => !w.learned)
    .sort((a, b) => b.errorCount - a.errorCount)
})

function getCellKey(verb: string, tenseKey: string, pronounIdx: number): string {
  return `${verb}-${tenseKey}-${pronounIdx}`
}

function isCellTested(tenseKey: string, pronounIdx: number): boolean {
  if (isSearching.value) return false
  if (!isTestMode.value) return false
  if (tenseKey === 'gerund' || tenseKey === 'pastParticiple') {
    return selectedTenses.value.includes(tenseKey)
  }
  return selectedTenses.value.includes(tenseKey) && selectedPronouns.value.includes(pronounIdx)
}

function isCellHidden(tenseKey: string, pronounIdx: number): boolean {
  if (isSearching.value) return false
  if (isTestMode.value) {
    return !isCellTested(tenseKey, pronounIdx)
  }
  if (!isRandomTestMode.value && studyTenseMode.value !== 'standard') {
    return !selectedPronouns.value.includes(pronounIdx)
  }
  return !selectedTenses.value.includes(tenseKey) || !selectedPronouns.value.includes(pronounIdx)
}

function normalizeAnswer(text: string): string {
  return text.trim().toLowerCase()
}

function validateCell(verb: FrenchVerb, tenseKey: string, pronounIdx: number): boolean {
  const key = getCellKey(verb.verb, tenseKey, pronounIdx)
  const userText = userAnswers.value[key] || ''
  const trimmed = normalizeAnswer(userText)

  if (!trimmed) {
    answerStatuses.value[key] = null
    return false
  }

  let expected = ''
  let tenseLabel = ''
  let pronounLabel = ''

  if (tenseKey === 'gerund') {
    expected = verb.gerund || ''
    tenseLabel = 'Part. prés.'
    pronounLabel = ''
  } else if (tenseKey === 'pastParticiple') {
    expected = verb.pastParticiple || ''
    tenseLabel = 'Part. passé'
    pronounLabel = ''
  } else {
    const expectedList = (verb as any)[tenseKey] || []
    expected = expectedList[pronounIdx] || ''
    const tenseObj = TENSES.find(t => t.key === tenseKey)
    const pronounObj = PRONOUNS.find(p => p.idx === pronounIdx)
    tenseLabel = tenseObj ? tenseObj.label : tenseKey
    pronounLabel = pronounObj ? pronounObj.label : `p${pronounIdx}`
  }

  if (!expected || expected === '-') {
    return false
  }

  const normalizedExpected = normalizeAnswer(expected)
  const expectedOptions = normalizedExpected.split('/').map(s => s.trim())
  const isMatch = expectedOptions.includes(trimmed)

  if (isMatch) {
    answerStatuses.value[key] = 'correct'
    return true
  } else {
    answerStatuses.value[key] = 'incorrect'
    recordError(
      verb.verb,
      tenseKey,
      tenseLabel,
      pronounIdx,
      pronounLabel,
      expected
    )
    return false
  }
}

function validateRetestItem(item: DifficultWord) {
  const userText = retestAnswers.value[item.id] || ''
  const trimmed = normalizeAnswer(userText)

  if (!trimmed) {
    retestStatuses.value[item.id] = null
    return
  }

  const expectedOptions = normalizeAnswer(item.correctAnswer).split('/').map(s => s.trim())
  const isMatch = expectedOptions.includes(trimmed)

  if (isMatch) {
    retestStatuses.value[item.id] = 'correct'
  } else {
    retestStatuses.value[item.id] = 'incorrect'
    item.errorCount += 1
    saveDifficultWords()
  }
}

const STORAGE_TEST_STATE_KEY = 'langlearn_french_verb_test_inputs'

function loadTestInputsState() {
  if (!import.meta.client) return
  try {
    const raw = localStorage.getItem(STORAGE_TEST_STATE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') {
      if (parsed.userAnswers && typeof parsed.userAnswers === 'object') userAnswers.value = parsed.userAnswers
      if (parsed.answerStatuses && typeof parsed.answerStatuses === 'object') answerStatuses.value = parsed.answerStatuses
      if (parsed.mobileRevealedCells && typeof parsed.mobileRevealedCells === 'object') mobileRevealedCells.value = parsed.mobileRevealedCells
    }
  } catch {
    // Ignore malformed storage
  }
}

function saveTestInputsState() {
  if (!import.meta.client) return
  try {
    localStorage.setItem(STORAGE_TEST_STATE_KEY, JSON.stringify({
      userAnswers: userAnswers.value,
      answerStatuses: answerStatuses.value,
      mobileRevealedCells: mobileRevealedCells.value
    }))
  } catch {
    // Ignore storage errors
  }
}

watch([userAnswers, answerStatuses, mobileRevealedCells], () => {
  saveTestInputsState()
}, { deep: true })

function resetVerbTestInputs(verbName: string) {
  const prefix = `${verbName}-`
  const nextAnswers: Record<string, string> = {}
  for (const [k, v] of Object.entries(userAnswers.value)) {
    if (!k.startsWith(prefix)) nextAnswers[k] = v
  }
  const nextStatuses: Record<string, 'correct' | 'incorrect' | null> = {}
  for (const [k, v] of Object.entries(answerStatuses.value)) {
    if (!k.startsWith(prefix)) nextStatuses[k] = v
  }
  const nextRevealed: Record<string, boolean> = {}
  for (const [k, v] of Object.entries(mobileRevealedCells.value)) {
    if (!k.startsWith(prefix)) nextRevealed[k] = v
  }
  userAnswers.value = nextAnswers
  answerStatuses.value = nextStatuses
  mobileRevealedCells.value = nextRevealed
  saveTestInputsState()
}

function resetTestInputs() {
  if (hintState.value?.timer) clearTimeout(hintState.value.timer)
  hintState.value = null
  userAnswers.value = {}
  answerStatuses.value = {}
  mobileRevealedCells.value = {}
  activeFocusedVerb.value = null
  activeFocusedTenseKey.value = null
  activeFocusedPronounIdx.value = null
  saveTestInputsState()
}

function selectAllVerbs() {
  selectedVerbs.value = verbs.map(v => v.verb)
}

function deselectAllVerbs() {
  selectedVerbs.value = []
}

function selectAllTenses() {
  selectedTenses.value = TENSES.map(t => t.key)
}

function deselectAllTenses() {
  selectedTenses.value = []
}

function selectAllPronouns() {
  selectedPronouns.value = PRONOUNS.map(p => p.idx)
}

function deselectAllPronouns() {
  selectedPronouns.value = []
}

const STORAGE_STATE_KEY = 'langlearn_french_verbs_state_v2'
const hasLoadedState = ref(false)

function loadSelectionState() {
  if (!import.meta.client) return
  try {
    const raw = localStorage.getItem(STORAGE_STATE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      const validVerbSet = new Set(verbs.map(v => v.verb))
      const validTenseSet = new Set(TENSES.map(t => t.key))
      const validPronounSet = new Set(PRONOUNS.map(p => p.idx))
      if (Array.isArray(parsed.selectedVerbs)) {
        selectedVerbs.value = parsed.selectedVerbs.filter((v: string) => validVerbSet.has(v))
      }
      if (Array.isArray(parsed.selectedTenses)) {
        const migrated = parsed.selectedTenses.map((t: string) => t === 'plusQueParfait' ? 'subjonctifImparfait' : t)
        selectedTenses.value = Array.from(new Set(migrated)).filter((t: string) => validTenseSet.has(t as TenseKey))
      }
      if (Array.isArray(parsed.selectedPronouns)) {
        selectedPronouns.value = parsed.selectedPronouns.filter((p: number) => validPronounSet.has(p))
      }
      if (typeof parsed.combineGroups === 'boolean') {
        combineGroups.value = parsed.combineGroups
      }
      if (parsed.studyTenseMode === 'standard' || parsed.studyTenseMode === 'past' || parsed.studyTenseMode === 'future') {
        studyTenseMode.value = parsed.studyTenseMode
      }
    }
  } catch (e) {
    console.error('Failed to load French verbs state', e)
  } finally {
    hasLoadedState.value = true
  }
}

function saveSelectionState() {
  if (!import.meta.client || !hasLoadedState.value) return
  try {
    localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify({
      selectedVerbs: selectedVerbs.value,
      selectedTenses: selectedTenses.value,
      selectedPronouns: selectedPronouns.value,
      combineGroups: combineGroups.value,
      studyTenseMode: studyTenseMode.value
    }))
  } catch (e) {
    console.error('Failed to save French verbs state', e)
  }
}

function resetSelectionState() {
  selectedVerbs.value = ['essere', 'avere', 'fare']
  selectedTenses.value = TENSES.map(t => t.key)
  selectedPronouns.value = PRONOUNS.map(p => p.idx)
  combineGroups.value = false
  studyTenseMode.value = 'standard'
}

let saveStateTimer: ReturnType<typeof setTimeout> | null = null
function scheduleSaveSelectionState() {
  if (!import.meta.client || !hasLoadedState.value) return
  if (saveStateTimer) clearTimeout(saveStateTimer)
  saveStateTimer = setTimeout(() => {
    saveStateTimer = null
    saveSelectionState()
  }, 80)
}

watch(
  [selectedVerbs, selectedTenses, selectedPronouns, combineGroups, studyTenseMode],
  () => scheduleSaveSelectionState(),
  { deep: true }
)

const ORDERED_REGULAR_GROUP_IDS = new Set(['regular-1', 'regular-2', 'regular-3'])
const verbsByName = new Map(verbs.map(v => [v.verb, v]))

const matchedOrderedRegularGroup = computed(() => {
  const activeSet = selectedVerbsSet.value
  return VERB_GROUPS.find(
    g =>
      ORDERED_REGULAR_GROUP_IDS.has(g.id) &&
      selectedVerbs.value.length === g.verbs.length &&
      g.verbs.every(v => activeSet.has(v))
  ) || null
})

const activeVerbDisplayNames = computed(() => {
  if (matchedOrderedRegularGroup.value) {
    return matchedOrderedRegularGroup.value.verbs
  }
  return selectedVerbs.value
})

const filteredVerbList = computed(() => {
  if (isSearching.value) {
    return searchMatchingVerbs.value
  }
  if (matchedOrderedRegularGroup.value) {
    return matchedOrderedRegularGroup.value.verbs
      .map(name => verbsByName.get(name))
      .filter((v): v is FrenchVerb => Boolean(v))
  }
  const activeSet = selectedVerbsSet.value
  return verbs.filter(v => activeSet.has(v.verb))
})

const INITIAL_VERB_RENDER_COUNT = 12
const RENDER_CHUNK_SIZE = 16
const renderedVerbCount = ref(INITIAL_VERB_RENDER_COUNT)
let verbRenderRafId: number | null = null

function cancelProgressiveVerbRender() {
  if (verbRenderRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(verbRenderRafId)
    verbRenderRafId = null
  }
}

function scheduleNextVerbChunk(total: number) {
  if (typeof requestAnimationFrame === 'undefined') {
    renderedVerbCount.value = total
    return
  }
  verbRenderRafId = requestAnimationFrame(() => {
    verbRenderRafId = null
    if (renderedVerbCount.value >= total) return
    renderedVerbCount.value = Math.min(total, renderedVerbCount.value + RENDER_CHUNK_SIZE)
    if (renderedVerbCount.value < total) {
      scheduleNextVerbChunk(total)
    }
  })
}

watch(
  filteredVerbList,
  (list) => {
    cancelProgressiveVerbRender()
    if (list.length <= INITIAL_VERB_RENDER_COUNT) {
      renderedVerbCount.value = list.length
      return
    }
    renderedVerbCount.value = INITIAL_VERB_RENDER_COUNT
    scheduleNextVerbChunk(list.length)
  },
  { immediate: true }
)

const displayedVerbList = computed(() => {
  return filteredVerbList.value.slice(0, renderedVerbCount.value)
})

function formatDifficultWordTag(item: DifficultWord): string {
  if (item.tenseKey === 'gerund') return 'gerundio'
  if (item.tenseKey === 'pastParticiple') return 'participio'
  const tense = item.tenseLabel.toLowerCase()
  return item.pronounLabel ? `${tense} ${item.pronounLabel}` : tense
}

function isHintActive(cellKey: string): boolean {
  return !!(hintState.value && hintState.value.cellKey === cellKey && hintState.value.active)
}

function handleRetestInput(id: string) {
  if (retestStatuses.value[id]) {
    retestStatuses.value[id] = null
  }
}

function handleInput(cellKey: string) {
  if (answerStatuses.value[cellKey]) {
    answerStatuses.value[cellKey] = null
  }
  if (hintState.value && hintState.value.cellKey === cellKey) {
    if (hintState.value.timer) clearTimeout(hintState.value.timer)
    hintState.value = null
  }
}

function triggerHint(cellKey: string, expectedAnswer: string, event: KeyboardEvent) {
  event.preventDefault()
  if (!expectedAnswer) return

  const inputEl = event.target as HTMLInputElement
  const cleanAnswer = expectedAnswer.split('/')[0].trim()

  const isRandom = cellKey.startsWith('random-')
  const getCurrentVal = () => isRandom ? randomTestAnswer.value : (userAnswers.value[cellKey] || '')
  const setCurrentVal = (val: string) => {
    if (isRandom) randomTestAnswer.value = val
    else userAnswers.value[cellKey] = val
  }

  if (hintState.value && hintState.value.cellKey === cellKey) {
    if (hintState.value.timer) clearTimeout(hintState.value.timer)
    let newCount = hintState.value.count + 1
    if (newCount > cleanAnswer.length) {
      newCount = cleanAnswer.length
    }
    hintState.value.count = newCount
    hintState.value.active = true
    setCurrentVal(cleanAnswer.slice(0, newCount))
  } else {
    const orig = getCurrentVal()
    hintState.value = {
      cellKey,
      originalValue: orig,
      count: 1,
      timer: null,
      active: true
    }
    setCurrentVal(cleanAnswer.slice(0, 1))
  }

  nextTick(() => {
    inputEl.focus()
    const len = getCurrentVal().length
    inputEl.setSelectionRange(len, len)
  })

  hintState.value.timer = setTimeout(() => {
    if (hintState.value && hintState.value.cellKey === cellKey && hintState.value.active) {
      setCurrentVal('')
      hintState.value.active = false
      nextTick(() => {
        inputEl.focus()
        inputEl.setSelectionRange(0, 0)
      })
    }
  }, 1000)
}

function handleBlur(verb: FrenchVerb, tenseKey: string, pronounIdx: number, event: FocusEvent) {
  if (isPeeking.value) return
  const related = event?.relatedTarget as HTMLElement | null
  if (isTypingInExternalInput(related) || (related && related.id?.startsWith('verb-search-input')) || (typeof document !== 'undefined' && document.activeElement?.id?.startsWith('verb-search-input'))) {
    return
  }
  if (!related || !related.id || !related.id.startsWith('input-')) {
    if (activeFocusedVerb.value === verb.verb && activeFocusedTenseKey.value === tenseKey) {
      activeFocusedVerb.value = null
      activeFocusedTenseKey.value = null
      activeFocusedPronounIdx.value = null
    }
  }
  if (typeof document !== 'undefined' && document.activeElement?.id === 'verb-search-input') {
    return
  }
  if (isSearching.value) {
    return
  }
  const cellKey = getCellKey(verb.verb, tenseKey, pronounIdx)
  if (hintState.value && hintState.value.cellKey === cellKey) {
    if (hintState.value.active) {
      if (hintState.value.timer) clearTimeout(hintState.value.timer)
      userAnswers.value[cellKey] = ''
    }
    hintState.value = null
  }
  validateCell(verb, tenseKey, pronounIdx)
}

function focusCell(id: string): boolean {
  const el = document.getElementById(id) as HTMLInputElement | null
  if (el) {
    el.focus()
    el.select()
    return true
  }
  return false
}

function moveToNextTestCell(currentInput: HTMLInputElement) {
  if (typeof document === 'undefined') return
  const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[id^="input-"]'))
  const currentIndex = inputs.indexOf(currentInput)
  if (currentIndex === -1) return

  const targetIndex = (currentIndex + 1) % inputs.length
  const nextInput = inputs[targetIndex]
  if (nextInput) {
    if (isSearchActiveOrFocused.value || isSearching.value || (typeof document !== 'undefined' && document.activeElement?.id?.startsWith('verb-search-input'))) {
      return
    }
    nextInput.focus()
    nextInput.select()
  }
}

function navigateHorizontal(currentInput: HTMLInputElement, direction: 'left' | 'right') {
  const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[id^="input-"]'))
  const currentIndex = inputs.indexOf(currentInput)
  if (currentIndex === -1) return

  const targetIndex = direction === 'left' ? currentIndex - 1 : currentIndex + 1
  if (targetIndex >= 0 && targetIndex < inputs.length) {
    const nextInput = inputs[targetIndex]
    nextInput.focus()
    nextInput.select()
  }
}

function handleKeyDown(
  verbIndex: number,
  rowType: 'gerund' | 'pastParticiple' | number,
  colIdx: number,
  verb: FrenchVerb,
  event: KeyboardEvent
) {
  if (event.key === 'Escape') {
    let expected = ''
    if (rowType === 'gerund') {
      expected = verb.gerund
    } else if (rowType === 'pastParticiple') {
      expected = verb.pastParticiple
    } else {
      const finiteTense = FINITE_TENSES[rowType]
      if (finiteTense) {
        expected = ((verb as any)[finiteTense.key] || [])[colIdx] || ''
      }
    }
    const cellKey = getCellKey(
      verb.verb,
      typeof rowType === 'string' ? rowType : FINITE_TENSES[rowType].key,
      colIdx
    )
    triggerHint(cellKey, expected, event)
    return
  }

  if (event.altKey && event.key === 'Enter') {
    let expected = ''
    let tenseLabel = ''
    let pronounLabel = ''
    if (rowType === 'gerund') {
      expected = verb.gerund
      tenseLabel = 'Part. prés.'
    } else if (rowType === 'pastParticiple') {
      expected = verb.pastParticiple
      tenseLabel = 'Part. passé'
    } else {
      const finiteTense = FINITE_TENSES[rowType]
      if (finiteTense) {
        expected = ((verb as any)[finiteTense.key] || [])[colIdx] || ''
        tenseLabel = finiteTense.label
        pronounLabel = PRONOUNS[colIdx]?.label || ''
      }
    }
    event.preventDefault()
    event.stopPropagation()
    openGoogleExamples(expected, {
      verb: verb.verb,
      tenseKey: typeof rowType === 'string' ? rowType : FINITE_TENSES[rowType].key,
      tenseLabel,
      pronounLabel
    })
    return
  }

  if (event.key === 'Enter') {
    event.preventDefault()
    if (event.ctrlKey || event.metaKey) {
      event.stopPropagation()
      triggerKeyboardPeek(event.repeat)
      return
    }
    const currentInput = event.target as HTMLInputElement
    const currentTenseKey = typeof rowType === 'string' ? rowType : FINITE_TENSES[rowType].key
    const pronounIdx = typeof rowType === 'string' ? 0 : colIdx
    const isCorrect = validateCell(verb, currentTenseKey, pronounIdx)

    if (isCorrect) {
      moveToNextTestCell(currentInput)
    } else {
      if (currentInput) {
        currentInput.focus()
      }
    }
    return
  }

  if (event.key === 'ArrowUp') {
    event.preventDefault()
    navigateVertical(verbIndex, rowType, colIdx, 'up')
  } else if (event.key === 'ArrowDown') {
    event.preventDefault()
    navigateVertical(verbIndex, rowType, colIdx, 'down')
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    const inputEl = event.target as HTMLInputElement
    const val = inputEl.value || ''
    const isLeft = event.key === 'ArrowLeft'
    const isRight = event.key === 'ArrowRight'

    const shouldMoveLeft = isLeft && (val.length === 0 || (inputEl.selectionStart === 0 && inputEl.selectionEnd === 0))
    const shouldMoveRight = isRight && (val.length === 0 || (inputEl.selectionStart === val.length && inputEl.selectionEnd === val.length))

    if (shouldMoveLeft || shouldMoveRight) {
      event.preventDefault()
      navigateHorizontal(inputEl, isLeft ? 'left' : 'right')
    }
  }
}

function navigateVertical(
  verbIndex: number,
  rowType: 'gerund' | 'pastParticiple' | number,
  colIdx: number,
  direction: 'up' | 'down'
) {
  const currentVerb = filteredVerbList.value[verbIndex]
  if (!currentVerb) return

  if (direction === 'up') {
    if (typeof rowType === 'number') {
      if (rowType > 0) {
        for (let r = rowType - 1; r >= 0; r--) {
          const tense = FINITE_TENSES[r]
          if (focusCell(`input-${currentVerb.verb}-${tense.key}-${colIdx}`)) return
        }
      }
      const hasGerund = isCellTested('gerund', 0)
      const hasParticiple = isCellTested('pastParticiple', 0)
      if (colIdx <= 2 && hasGerund && focusCell(`input-${currentVerb.verb}-gerund`)) return
      if (colIdx > 2 && hasParticiple && focusCell(`input-${currentVerb.verb}-pastParticiple`)) return
      if (hasGerund && focusCell(`input-${currentVerb.verb}-gerund`)) return
      if (hasParticiple && focusCell(`input-${currentVerb.verb}-pastParticiple`)) return

      if (verbIndex > 0) {
        const prevVerb = filteredVerbList.value[verbIndex - 1]
        for (let r = FINITE_TENSES.length - 1; r >= 0; r--) {
          const tense = FINITE_TENSES[r]
          if (focusCell(`input-${prevVerb.verb}-${tense.key}-${colIdx}`)) return
        }
      }
    } else {
      if (verbIndex > 0) {
        const prevVerb = filteredVerbList.value[verbIndex - 1]
        const targetCol = rowType === 'gerund' ? 0 : 3
        for (let r = FINITE_TENSES.length - 1; r >= 0; r--) {
          const tense = FINITE_TENSES[r]
          if (focusCell(`input-${prevVerb.verb}-${tense.key}-${targetCol}`)) return
        }
      }
    }
  } else if (direction === 'down') {
    if (typeof rowType === 'string') {
      const targetCol = rowType === 'gerund' ? 0 : 3
      for (let r = 0; r < FINITE_TENSES.length; r++) {
        const tense = FINITE_TENSES[r]
        if (focusCell(`input-${currentVerb.verb}-${tense.key}-${targetCol}`)) return
      }
      if (verbIndex < filteredVerbList.value.length - 1) {
        const nextVerb = filteredVerbList.value[verbIndex + 1]
        if (rowType === 'gerund' && focusCell(`input-${nextVerb.verb}-gerund`)) return
        if (focusCell(`input-${nextVerb.verb}-pastParticiple`)) return
      }
    } else {
      for (let r = rowType + 1; r < FINITE_TENSES.length; r++) {
        const tense = FINITE_TENSES[r]
        if (focusCell(`input-${currentVerb.verb}-${tense.key}-${colIdx}`)) return
      }
      if (verbIndex < filteredVerbList.value.length - 1) {
        const nextVerb = filteredVerbList.value[verbIndex + 1]
        const hasGerund = isCellTested('gerund', 0)
        const hasParticiple = isCellTested('pastParticiple', 0)
        if (colIdx <= 2 && hasGerund && focusCell(`input-${nextVerb.verb}-gerund`)) return
        if (colIdx > 2 && hasParticiple && focusCell(`input-${nextVerb.verb}-pastParticiple`)) return
        if (hasGerund && focusCell(`input-${nextVerb.verb}-gerund`)) return
        if (hasParticiple && focusCell(`input-${nextVerb.verb}-pastParticiple`)) return
        for (let r = 0; r < FINITE_TENSES.length; r++) {
          const tense = FINITE_TENSES[r]
          if (focusCell(`input-${nextVerb.verb}-${tense.key}-${colIdx}`)) return
        }
      }
    }
  }
}

function handleCellFocus(event: FocusEvent) {
  if (!isTestMode.value && !isRandomTestMode.value) return
  const el = event.target as HTMLElement | null
  if (!el) return
  if (el.id) {
    lastFocusedInputId.value = el.id
    if (el.id !== 'verb-search-input') {
      savedFocusInputId.value = el.id
    }
    if (el.id.startsWith('input-')) {
      const rawId = el.id.slice('input-'.length)
      if (rawId.endsWith('-gerund')) {
        const vName = rawId.slice(0, -'-gerund'.length)
        lastFocusedVerb.value = vName
        activeFocusedVerb.value = vName
        activeFocusedTenseKey.value = 'gerund'
        activeFocusedPronounIdx.value = null
      } else if (rawId.endsWith('-pastParticiple')) {
        const vName = rawId.slice(0, -'-pastParticiple'.length)
        lastFocusedVerb.value = vName
        activeFocusedVerb.value = vName
        activeFocusedTenseKey.value = 'pastParticiple'
        activeFocusedPronounIdx.value = null
      } else {
        const lastDash = rawId.lastIndexOf('-')
        if (lastDash !== -1) {
          const pronounStr = rawId.slice(lastDash + 1)
          const pIdx = parseInt(pronounStr, 10)
          const rest = rawId.slice(0, lastDash)
          const secondLastDash = rest.lastIndexOf('-')
          let focusedVerbName = ''
          if (secondLastDash !== -1) {
            focusedVerbName = rest.slice(0, secondLastDash)
            const focusedTenseKey = rest.slice(secondLastDash + 1)
            lastFocusedVerb.value = focusedVerbName
            activeFocusedVerb.value = focusedVerbName
            activeFocusedTenseKey.value = focusedTenseKey
          }
          if (!isNaN(pIdx) && pIdx >= 0 && pIdx < PRONOUNS.length) {
            activeFocusedPronounIdx.value = pIdx
            currentMobilePronounIdx.value = pIdx
            if (focusedVerbName) {
              verbMobilePronounIdx.value[focusedVerbName] = pIdx
            }
          }
        }
      }
    }
  }
  const rect = el.getBoundingClientRect()
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight
  const margin = 120
  if (rect.top < margin || rect.bottom > viewportHeight - margin) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
}

function startRandomTest() {
  checkMobile()
  resetTestInputs()
  isRandomTestMode.value = true
  isTestMode.value = false
  if (!isMobile.value) {
    showControls.value = false
  }
  if (import.meta.client) {
    window.addEventListener('keydown', handleRandomGlobalKeyDown)
  }
  pickNextRandomTarget()
}

function exitRandomTest() {
  isRandomTestMode.value = false
  pausedRandomTest.value = false
  currentRandomTarget.value = null
  randomTestAnswer.value = ''
  randomTestStatus.value = null
  if (nextRandomControlsTimer) { clearTimeout(nextRandomControlsTimer); nextRandomControlsTimer = null }
  showNextRandomControls.value = false
  waitingForNextRandomKey.value = false
  isMobileRandomRevealed.value = false
  resetTestInputs()
  if (import.meta.client) {
    window.removeEventListener('keydown', handleRandomGlobalKeyDown)
  }
}

function enableStudyMode() {
  if (isRandomTestMode.value) {
    exitRandomTest()
  }
  isTestMode.value = false
  pausedFullTest.value = false
  currentMobilePronounIdx.value = 0
  verbMobilePronounIdx.value = Object.fromEntries(verbs.map(v => [v.verb, 0]))
}

watch(
  [selectedVerbs, selectedTenses, selectedPronouns],
  () => {
    if (isRandomTestMode.value) {
      pickNextRandomTarget()
    }
  },
  { deep: true }
)

function toggleRandomTest() {
  if (isRandomTestMode.value) {
    exitRandomTest()
  } else {
    startRandomTest()
  }
}

function toggleFullTest() {
  checkMobile()
  if (isRandomTestMode.value) {
    exitRandomTest()
  }
  isTestMode.value = !isTestMode.value
  pausedFullTest.value = false
  if (isTestMode.value && !isMobile.value) {
    nextTick(() => {
      if (isSearchActiveOrFocused.value || isSearching.value || (typeof document !== 'undefined' && document.activeElement?.id?.startsWith('verb-search-input'))) {
        return
      }
      const firstVerb = filteredVerbList.value[0]?.verb
      if (firstVerb) {
        let target = document.getElementById(`input-${firstVerb}-present-0`) as HTMLInputElement | null
        if (!target) {
          target = document.querySelector(`input[id^="input-${firstVerb}"]`) as HTMLInputElement | null
        }
        if (target) {
          target.focus()
          target.select()
        }
      }
    })
  }
}

function pickNextRandomTarget() {
  const prevVerb = currentRandomTarget.value?.verb?.verb
  if (hintState.value?.timer) clearTimeout(hintState.value.timer)
  hintState.value = null
  if (nextRandomControlsTimer) { clearTimeout(nextRandomControlsTimer); nextRandomControlsTimer = null }
  showNextRandomControls.value = false
  waitingForNextRandomKey.value = false
  isMobileRandomRevealed.value = false
  mobileRevealedCells.value = {}
  ignoreNextRandomKey = false
  randomTestStatus.value = null
  randomTestAnswer.value = ''

  const poolVerbs = verbs.filter(v => selectedVerbs.value.includes(v.verb))
  const targetVerbs = poolVerbs.length > 0 ? poolVerbs : verbs

  const candidates: RandomTarget[] = []

  for (const v of targetVerbs) {
    if (selectedTenses.value.includes('gerund') && v.gerund) {
      candidates.push({
        verb: v,
        tenseKey: 'gerund',
        tenseLabel: 'Part. prés.',
        pronounIdx: 0,
        pronounLabel: '',
        expected: v.gerund
      })
    }
    if (selectedTenses.value.includes('pastParticiple') && v.pastParticiple) {
      candidates.push({
        verb: v,
        tenseKey: 'pastParticiple',
        tenseLabel: 'Part. passé',
        pronounIdx: 0,
        pronounLabel: '',
        expected: v.pastParticiple
      })
    }
    for (const tense of FINITE_TENSES) {
      if (selectedTenses.value.includes(tense.key)) {
        const forms = (v as any)[tense.key] as string[] || []
        for (const pIdx of selectedPronouns.value) {
          if (forms[pIdx] && forms[pIdx] !== '-' && forms[pIdx] !== '*') {
            candidates.push({
              verb: v,
              tenseKey: tense.key,
              tenseLabel: tense.label,
              pronounIdx: pIdx,
              pronounLabel: PRONOUNS[pIdx]?.label || '',
              expected: forms[pIdx]
            })
          }
        }
      }
    }
  }

  // Fallback if no candidate found with current filters
  if (candidates.length === 0) {
    for (const v of verbs) {
      for (const tense of FINITE_TENSES) {
        const forms = (v as any)[tense.key] as string[] || []
        for (const p of PRONOUNS) {
          if (forms[p.idx] && forms[p.idx] !== '-' && forms[p.idx] !== '*') {
            candidates.push({
              verb: v,
              tenseKey: tense.key,
              tenseLabel: tense.label,
              pronounIdx: p.idx,
              pronounLabel: p.label,
              expected: forms[p.idx]
            })
          }
        }
      }
    }
  }

  let filteredCandidates = candidates
  if (currentRandomTarget.value && candidates.length > 1) {
    filteredCandidates = candidates.filter(
      c => !(c.verb.verb === currentRandomTarget.value!.verb.verb &&
             c.tenseKey === currentRandomTarget.value!.tenseKey &&
             c.pronounIdx === currentRandomTarget.value!.pronounIdx)
    )
  }
  const chosenList = filteredCandidates.length > 0 ? filteredCandidates : candidates
  const randomIndex = Math.floor(Math.random() * chosenList.length)
  currentRandomTarget.value = chosenList[randomIndex]
  if (currentRandomTarget.value && currentRandomTarget.value.tenseKey !== 'gerund' && currentRandomTarget.value.tenseKey !== 'pastParticiple') {
    currentMobilePronounIdx.value = currentRandomTarget.value.pronounIdx
  }

  const newVerb = currentRandomTarget.value?.verb?.verb
  if (prevVerb && newVerb && prevVerb !== newVerb) {
    triggerVerbZoom()
    schedulePillPulse(600)
  } else {
    schedulePillPulse(0)
  }

  nextTick(() => {
    if (isTypingInExternalInput() || (typeof document !== 'undefined' && document.activeElement?.id?.startsWith('verb-search-input'))) {
      return
    }
    const el = document.getElementById('random-test-input') as HTMLInputElement | null
    if (el) {
      el.focus()
      handleCellFocus({ target: el } as any)
    }
  })
}

function validateRandomTest(shouldRefocus = true) {
  if (!currentRandomTarget.value || waitingForNextRandomKey.value) return
  const raw = randomTestAnswer.value
  const trimmed = normalizeAnswer(raw)
  if (!trimmed) {
    randomTestStatus.value = null
    return
  }

  const expectedOptions = normalizeAnswer(currentRandomTarget.value.expected).split('/').map(s => s.trim())
  const isMatch = expectedOptions.includes(trimmed)

  if (isMatch) {
    randomTestStatus.value = 'correct'
    waitingForNextRandomKey.value = true
    if (nextRandomControlsTimer) clearTimeout(nextRandomControlsTimer)
    showNextRandomControls.value = false
    nextRandomControlsTimer = setTimeout(() => {
      showNextRandomControls.value = true
    }, 500)
    ignoreNextRandomKey = true
    setTimeout(() => {
      ignoreNextRandomKey = false
    }, 150)
  } else {
    randomTestStatus.value = 'incorrect'
    recordError(
      currentRandomTarget.value.verb.verb,
      currentRandomTarget.value.tenseKey,
      currentRandomTarget.value.tenseLabel,
      currentRandomTarget.value.pronounIdx,
      currentRandomTarget.value.pronounLabel,
      currentRandomTarget.value.expected
    )
    if (!shouldRefocus) return
    nextTick(() => {
      if (typeof document !== 'undefined' && document.activeElement?.id?.startsWith('verb-search-input')) {
        return
      }
      if (isTypingInExternalInput()) {
        return
      }
      const el = document.getElementById('random-test-input') as HTMLInputElement | null
      if (el) {
        el.focus()
        el.select()
      }
    })
  }
}

function handleRandomBlur(event?: FocusEvent) {
  if (isPeeking.value) return
  if (waitingForNextRandomKey.value) return
  const related = event?.relatedTarget as HTMLElement | null
  if (isTypingInExternalInput(related) || (related && related.id?.startsWith('verb-search-input')) || (typeof document !== 'undefined' && document.activeElement?.id?.startsWith('verb-search-input'))) {
    return
  }
  if (hintState.value && hintState.value.cellKey === randomKey.value) {
    if (hintState.value.active) {
      if (hintState.value.timer) clearTimeout(hintState.value.timer)
      randomTestAnswer.value = ''
    }
    hintState.value = null
  }
  validateRandomTest(false)
}

function handleRandomInput() {
  if (randomTestStatus.value === 'incorrect') {
    randomTestStatus.value = null
  }
  if (hintState.value && hintState.value.cellKey === randomKey.value) {
    if (hintState.value.timer) clearTimeout(hintState.value.timer)
    hintState.value = null
  }
}

function handleRandomInputKeyDown(event: KeyboardEvent) {
  if (waitingForNextRandomKey.value) {
    if (ignoreNextRandomKey) return
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) return
    if (event.altKey && event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      if (currentRandomTarget.value) {
        openGoogleExamples(currentRandomTarget.value.expected, {
          verb: currentRandomTarget.value.verb.verb,
          tenseKey: currentRandomTarget.value.tenseKey,
          tenseLabel: currentRandomTarget.value.tenseLabel,
          pronounLabel: PRONOUNS[currentRandomTarget.value.pronounIdx]?.label
        })
      }
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      triggerKeyboardPeek(event.repeat)
      return
    }
    event.preventDefault()
    event.stopPropagation()
    pickNextRandomTarget()
    return
  }
  if (event.key === 'Escape') {
    if (!currentRandomTarget.value) return
    triggerHint(randomKey.value, currentRandomTarget.value.expected, event)
    return
  }
  if (event.altKey && event.key === 'Enter') {
    event.preventDefault()
    event.stopPropagation()
    openGoogleExamples(currentRandomTarget.value?.expected || '')
    return
  }
  if (event.key === 'Enter') {
    event.preventDefault()
    event.stopPropagation()
    if (event.ctrlKey || event.metaKey) {
      triggerKeyboardPeek(event.repeat)
      return
    }
    validateRandomTest()
    if (randomTestStatus.value === 'correct') {
      ;(event.target as HTMLInputElement)?.blur()
    }
  }
}

function handleRandomGlobalKeyDown(e: KeyboardEvent) {
  if (isTypingInExternalInput(e.target) || (typeof document !== 'undefined' && document.activeElement?.id?.startsWith('verb-search-input'))) return
  if (!isRandomTestMode.value) return
  if (waitingForNextRandomKey.value) {
    if (ignoreNextRandomKey) return
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return
    if (e.altKey && e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      openGoogleExamples(currentRandomTarget.value?.expected || '')
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    pickNextRandomTarget()
  }
}

function handleGlobalKeyDown(e: KeyboardEvent) {
  if (isMobile.value && (e.ctrlKey || e.metaKey) && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
    if (isIdeaBoxOpen.value) return
    e.preventDefault()
    if (e.key === 'ArrowRight') {
      nextMobilePronoun()
    } else {
      prevMobilePronoun()
    }
    return
  }
  if (isTypingInExternalInput(e.target)) return
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault()
    triggerKeyboardPeek(e.repeat)
  }
}

onMounted(() => {
  fetchRole()
  loadSelectionState()
  loadDifficultWords()
  checkMobile()
  pageLoadTimer = setTimeout(() => {
    isPageLoading.value = false
  }, 200)
  if (import.meta.client) {
    loadExampleActionMode()
    loadTestInputsState()
    window.addEventListener('resize', checkMobile)
    window.addEventListener('keydown', handleGlobalKeyDown)
  }
})

onUnmounted(() => {
  if (import.meta.client) {
    window.removeEventListener('resize', checkMobile)
    window.removeEventListener('keydown', handleRandomGlobalKeyDown)
    window.removeEventListener('keydown', handleGlobalKeyDown)
  }
  if (pageLoadTimer) clearTimeout(pageLoadTimer)
  if (peekTimer) clearTimeout(peekTimer)
  if (peekFadeTimer) clearTimeout(peekFadeTimer)
  if (verbZoomTimer) clearTimeout(verbZoomTimer)
  if (pillPulseTimer) clearTimeout(pillPulseTimer)
  if (pillDelayTimer) clearTimeout(pillDelayTimer)
  if (saveStateTimer) clearTimeout(saveStateTimer)
  cancelProgressiveVerbRender()
})
</script>

<template>
  <div class="max-w-6xl mx-auto px-2.5 sm:px-4 py-4 sm:py-6 space-y-4 sm:space-y-6">
    <!-- Mobile Header & Actions Bar (<sm) -->
    <div class="sm:hidden space-y-2.5">
      <!-- Mobile Top Header Bar (Line 1: Back + Filters, Line 2: Title + Links) -->
      <div class="space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <NuxtLink
            to="/activities"
            class="inline-flex items-center whitespace-nowrap text-xs font-semibold !text-gray-300 dark:!text-gray-300 hover:!text-gray-900 dark:hover:!text-white opacity-70 hover:opacity-100 transition-all"
          >
            ← Activities
          </NuxtLink>
          <!-- Filter & Settings Drawer Button -->
          <button
            v-if="!isSearching"
            type="button"
            @click="isMobileDrawerOpen = true"
            class="py-1 px-2.5 rounded-xl text-xs font-bold border border-gray-300 dark:border-gray-700 bg-white dark:bg-[#182030] text-gray-700 dark:text-gray-300 hover:border-[#333388] transition-all cursor-pointer inline-flex items-center gap-1 shadow-xs"
            title="Filters & Settings"
          >
            <AdjustmentsHorizontalIcon class="w-3.5 h-3.5 text-[#333388] dark:text-[#818cf8]" />
            <span>Filters</span>
            <span class="text-[10px] font-mono opacity-70">({{ selectedVerbs.length }})</span>
          </button>
        </div>
        <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <h1 class="!mb-0 text-lg font-black text-gray-900 dark:text-white tracking-tight">
            <span class="text-[#333388] dark:text-[#818cf8]">French Verbs</span>
          </h1>
          <div class="inline-flex items-center gap-2">
            <NuxtLink
              to="/activities/spanish-verbs"
              class="inline-flex items-center justify-center min-w-[64px] px-4 py-1.5 rounded-full text-xs font-bold tracking-wide !text-white bg-[#be185d] opacity-85 hover:opacity-100 transition-opacity leading-none"
              title="Switch to Spanish Verbs"
            >ES</NuxtLink>
            <NuxtLink
              to="/activities/italian-verbs"
              class="inline-flex items-center justify-center min-w-[64px] px-4 py-1.5 rounded-full text-xs font-bold tracking-wide !text-white bg-[#194d19] opacity-85 hover:opacity-100 transition-opacity leading-none"
              title="Switch to Italian Verbs"
            >IT</NuxtLink>
          </div>
        </div>
      </div>

      <!-- Mobile Testing Buttons -->
      <div v-if="!searchQuery.trim()" class="flex items-center gap-2">
        <button
          type="button"
          @click="enableStudyMode"
          class="flex-1 py-1 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer text-center shadow-xs select-none"
          :class="!isTestMode && !isRandomTestMode
            ? 'bg-[#333388] text-white border-[#333388] shadow-sm'
            : 'bg-white dark:bg-[#182030] text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-700'"
        >
          <span :class="!isTestMode && !isRandomTestMode && !isAndroidChrome ? 'inline-block -translate-y-[1px]' : ''">Study Mode</span>
        </button>
        <button
          type="button"
          @click="toggleFullTest"
          class="flex-1 py-1 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer text-center shadow-xs select-none"
          :class="isTestMode
            ? 'bg-[#333388] text-white border-[#333388] shadow-sm'
            : 'bg-white dark:bg-[#182030] text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-700'"
        >
          <span :class="isTestMode && !isAndroidChrome ? 'inline-block -translate-y-[1px]' : ''">Full Testing</span>
        </button>
        <button
          type="button"
          @click="toggleRandomTest"
          class="flex-1 py-1 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer text-center shadow-xs select-none"
          :class="isRandomTestMode
            ? 'bg-[#333388] text-white border-[#333388] shadow-sm'
            : 'bg-white dark:bg-[#182030] text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-700'"
        >
          <span :class="isRandomTestMode && !isAndroidChrome ? 'inline-block -translate-y-[1px]' : ''">Random Testing</span>
        </button>
      </div>

      <!-- Mobile Search Box -->
      <div class="relative w-full">
        <div class="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
          <MagnifyingGlassIcon class="w-4 h-4" />
        </div>
        <input
          id="verb-search-input-mobile"
          type="text"
          :value="searchQuery"
          @input="onSearchInputEvent"
          @focus="handleSearchFocus"
          @blur="handleSearchBlur"
          @pointerdown="handleSearchFocus"
          @mousedown="handleSearchFocus"
          @keydown.esc="clearSearch"
          autocomplete="off"
          autocorrect="off"
          autocapitalize="off"
          spellcheck="false"
          placeholder="Search conjugations..."
          class="w-full pl-9 pr-10 py-1.5 text-xs rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-[#182030] text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-[#333388] focus:border-[#333388] transition-all shadow-xs"
        />
        <button
          v-if="searchQuery"
          type="button"
          @mousedown.prevent
          @click="clearSearch"
          class="absolute inset-y-0 right-0 w-9 flex items-center justify-center rounded-r-xl bg-gray-100/60 dark:bg-gray-700/35 text-gray-400 hover:text-gray-700 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-700/60 transition-colors cursor-pointer"
          title="Clear search"
        >
          <XMarkIcon class="w-4 h-4" />
        </button>
      </div>
    </div>

    <!-- Desktop Top Bar: Navigation & Search Box -->
    <div class="hidden sm:flex items-center justify-between gap-3 flex-wrap">
      <NuxtLink
        to="/activities"
        class="inline-flex items-center text-sm font-semibold !text-gray-300 dark:!text-gray-300 hover:!text-gray-900 dark:hover:!text-white opacity-70 hover:opacity-100 transition-all"
      >
        ← Back to Activities
      </NuxtLink>

      <!-- Simple Search Box in Upper Right -->
      <div class="relative w-full sm:w-72 md:w-80">
        <div class="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
          <MagnifyingGlassIcon class="w-4 h-4" />
        </div>
        <input
          id="verb-search-input"
          type="text"
          :value="searchQuery"
          @input="onSearchInputEvent"
          @focus="handleSearchFocus"
          @blur="handleSearchBlur"
          @pointerdown="handleSearchFocus"
          @mousedown="handleSearchFocus"
          @keydown.esc="clearSearch"
          autocomplete="off"
          autocorrect="off"
          autocapitalize="off"
          spellcheck="false"
          placeholder="Search conjugations..."
          class="w-full pl-9 pr-10 py-1.5 text-xs sm:text-sm rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-[#182030] text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-[#333388] focus:border-[#333388] transition-all shadow-xs"
        />
        <button
          v-if="searchQuery"
          id="verb-search-clear-btn"
          type="button"
          @mousedown.prevent
          @click="clearSearch"
          class="absolute inset-y-0 right-0 w-9 flex items-center justify-center rounded-r-xl bg-gray-100/60 dark:bg-gray-700/35 text-gray-400 hover:text-gray-700 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-700/60 transition-colors cursor-pointer"
          title="Clear search"
        >
          <XMarkIcon class="w-4 h-4" />
        </button>
      </div>
    </div>

    <!-- Header Section with show/hide toggle in front and testing buttons -->
    <div class="hidden sm:flex items-center justify-between gap-3 flex-wrap">
      <div class="flex items-center gap-3">
        <button
          v-if="!searchQuery.trim()"
          type="button"
          @click="showControls = !showControls"
          class="p-1.5 rounded-xl border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
          :title="showControls ? 'Hide Controls' : 'Show Controls'"
        >
          <ChevronDownIcon v-if="showControls" class="w-5 h-5 text-[#333388] dark:text-[#818cf8]" />
          <AdjustmentsHorizontalIcon v-else class="w-5 h-5 text-[#333388] dark:text-[#818cf8]" />
        </button>

        <div class="flex items-center gap-2.5">
          <h1 class="text-3xl font-black text-gray-900 dark:text-white tracking-tight">
            <span class="text-[#333388] dark:text-[#818cf8]">French Verbs</span>
          </h1>
          <div class="inline-flex items-center gap-2">
            <NuxtLink
              to="/activities/spanish-verbs"
              class="inline-flex items-center justify-center min-w-[74px] px-5 py-2 rounded-full text-sm font-bold tracking-wide !text-white bg-[#be185d] opacity-85 hover:opacity-100 transition-opacity leading-none"
              title="Switch to Spanish Verbs"
            >ES</NuxtLink>
            <NuxtLink
              to="/activities/italian-verbs"
              class="inline-flex items-center justify-center min-w-[74px] px-5 py-2 rounded-full text-sm font-bold tracking-wide !text-white bg-[#194d19] opacity-85 hover:opacity-100 transition-opacity leading-none"
              title="Switch to Italian Verbs"
            >IT</NuxtLink>
          </div>
        </div>
      </div>

      <!-- Test Mode Buttons (Desktop) -->
      <div v-if="!searchQuery.trim()" class="flex items-center gap-2">
        <button
          type="button"
          @click="enableStudyMode"
          class="px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer shadow-xs select-none"
          :class="!isTestMode && !isRandomTestMode
            ? 'bg-[#333388] text-white border-[#333388] shadow-sm'
            : 'bg-white dark:bg-[#182030] text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-700 hover:border-[#333388]'"
        >
          <span :class="!isTestMode && !isRandomTestMode && !isAndroidChrome ? 'inline-block -translate-y-[1px]' : ''">Study Mode</span>
        </button>
        <button
          type="button"
          @click="toggleFullTest"
          class="px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer shadow-xs select-none"
          :class="isTestMode
            ? 'bg-[#333388] text-white border-[#333388] shadow-sm'
            : 'bg-white dark:bg-[#182030] text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-700 hover:border-[#333388]'"
        >
          <span :class="isTestMode && !isAndroidChrome ? 'inline-block -translate-y-[1px]' : ''">Full Testing</span>
        </button>
        <button
          type="button"
          @click="toggleRandomTest"
          class="px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer shadow-xs select-none"
          :class="isRandomTestMode
            ? 'bg-[#333388] text-white border-[#333388] shadow-sm'
            : 'bg-white dark:bg-[#182030] text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-700 hover:border-[#333388]'"
        >
          <span :class="isRandomTestMode && !isAndroidChrome ? 'inline-block -translate-y-[1px]' : ''">Random Testing</span>
        </button>
      </div>
    </div>

    <!-- Controls Panel -->
    <div
      v-show="showControls && !isSearching"
      class="hidden sm:block p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#182030] border-2 border-gray-200 dark:border-gray-700 shadow-sm space-y-4 transition-all duration-200"
      :class="!hasLoadedState ? 'blur-[3px] opacity-40 pointer-events-none select-none' : ''"
    >
      <!-- Verbs Selector with Groups -->
      <div class="space-y-3">
        <!-- Groups Section -->
        <div class="space-y-1.5">
          <div class="flex items-center justify-between">
            <span class="text-[11px] font-extrabold uppercase tracking-wider text-gray-500 dark:text-gray-400">
              Groups
            </span>
            <div class="flex items-center gap-3">
              <label class="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300 cursor-pointer select-none leading-none">
                <input
                  type="checkbox"
                  v-model="combineGroups"
                  class="w-3.5 h-3.5 rounded-none border border-gray-400 dark:border-gray-500 text-[#333388] accent-[#333388] focus:ring-[#333388] focus:ring-offset-0 cursor-pointer"
                />
                <span class="-translate-y-[2.5px]">combine</span>
              </label>
              <button
                type="button"
                @click="resetSelectionState"
                class="px-2 py-0.5 rounded-none border border-gray-300 dark:border-gray-600 text-[11px] font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-200/60 dark:hover:bg-gray-700/40 transition-colors cursor-pointer select-none"
                title="Reset to default selection"
              >
                reset
              </button>
            </div>
          </div>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="group in VERB_GROUPS"
              :key="group.id"
              type="button"
              @click="selectVerbGroup(group)"
              class="px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border select-none"
              :class="isGroupActive(group)
                ? 'bg-[#333388] text-white border-[#333388] shadow-xs'
                : 'bg-gray-50 dark:bg-gray-800/60 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-700 hover:bg-gray-200/60 dark:hover:bg-gray-700/40'"
            >
              <span :class="isGroupActive(group) && !isAndroidChrome ? 'inline-block -translate-y-[2px]' : ''">{{ group.name }}</span>
            </button>
          </div>
        </div>

        <!-- Individual Verbs List -->
        <div class="space-y-1.5 pt-1">
          <div class="flex items-center justify-between gap-3 flex-wrap">
            <div class="flex items-center gap-2.5 flex-wrap">
              <span class="text-xs font-extrabold uppercase tracking-wider text-gray-700 dark:text-gray-300">
                Verbs to Show ({{ selectedVerbs.length }} of {{ verbs.length }})
              </span>
              <div class="relative">
                <div class="absolute inset-y-0 left-0 pl-2 flex items-center pointer-events-none text-gray-400">
                  <MagnifyingGlassIcon class="w-3.5 h-3.5" />
                </div>
                <input
                  id="verb-list-filter-input"
                  type="text"
                  :value="verbListFilter"
                  @input="verbListFilter = ($event.target as HTMLInputElement).value"
                  @keydown.esc="verbListFilter = ''"
                  autocomplete="off"
                  autocorrect="off"
                  autocapitalize="off"
                  spellcheck="false"
                  placeholder="Filter verbs..."
                  class="w-44 pl-7 pr-6 py-0.5 text-xs rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-[#121824] text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-[#333388] focus:border-[#333388]"
                />
                <button
                  v-if="verbListFilter"
                  type="button"
                  @click="verbListFilter = ''"
                  class="absolute inset-y-0 right-0 px-1.5 flex items-center text-gray-400 hover:text-gray-700 dark:hover:text-white cursor-pointer"
                  title="Clear filter"
                >
                  <XMarkIcon class="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div class="flex items-center gap-2 text-xs font-semibold">
              <button
                type="button"
                @click="selectAllVerbs"
                class="text-gray-700 dark:text-white hover:underline cursor-pointer"
              >
                select all
              </button>
              <span class="text-gray-400 dark:text-gray-600 select-none">|</span>
              <button
                type="button"
                @click="deselectAllVerbs"
                class="text-gray-700 dark:text-white hover:underline cursor-pointer"
              >
                deselect all
              </button>
            </div>
          </div>
          <div class="flex flex-wrap gap-2 max-h-40 overflow-y-auto p-1.5 rounded-l-none rounded-r-xl border border-gray-300 dark:border-white/25">
            <template v-if="filteredAlphabetizedVerbs.length > 0">
              <button
                v-for="v in filteredAlphabetizedVerbs"
                :key="v.verb"
                type="button"
                @click="toggleIndividualVerb(v.verb)"
                class="px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer border select-none"
                :class="selectedVerbsSet.has(v.verb)
                  ? 'bg-[#333388] text-white border-[#333388]'
                  : 'bg-gray-50 dark:bg-gray-800/60 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-700 hover:bg-gray-200/60 dark:hover:bg-gray-700/40'"
              >
                <span :class="selectedVerbsSet.has(v.verb) && !isAndroidChrome ? 'inline-block -translate-y-[2px]' : ''">{{ v.verb }}</span>
              </button>
            </template>
            <div v-else class="w-full py-2 px-1 flex items-center flex-wrap gap-2 text-xs text-gray-500 dark:text-gray-400">
              <span>No verbs matching "{{ verbListFilter.trim() }}".</span>
              <template v-if="canRequestVerb && verbListFilter.trim()">
                <button
                  type="button"
                  :disabled="verbRequestStates[getVerbRequestKey(verbListFilter)] === 'submitting' || verbRequestStates[getVerbRequestKey(verbListFilter)] === 'requested'"
                  @click="requestVerbAddition(verbListFilter)"
                  class="px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-70 disabled:cursor-not-allowed"
                  :class="verbRequestStates[getVerbRequestKey(verbListFilter)] === 'requested'
                    ? 'bg-emerald-950/30 border-emerald-600 text-emerald-400'
                    : 'bg-[#333388] hover:bg-[#133b13] text-white border-[#333388]'"
                >
                  <ArrowPathIcon
                    v-if="verbRequestStates[getVerbRequestKey(verbListFilter)] === 'submitting'"
                    class="w-3.5 h-3.5 animate-spin shrink-0"
                  />
                  <CheckIcon
                    v-else-if="verbRequestStates[getVerbRequestKey(verbListFilter)] === 'requested'"
                    class="w-3.5 h-3.5 shrink-0"
                  />
                  <span v-if="verbRequestStates[getVerbRequestKey(verbListFilter)] === 'submitting'">
                    Requesting "{{ verbListFilter.trim() }}"...
                  </span>
                  <span v-else-if="verbRequestStates[getVerbRequestKey(verbListFilter)] === 'requested'">
                    Requested "{{ verbListFilter.trim() }}"
                  </span>
                  <span v-else>
                    Request "{{ verbListFilter.trim() }}" be added to the list
                  </span>
                </button>
                <span
                  v-if="verbRequestStates[getVerbRequestKey(verbListFilter)] === 'error'"
                  class="text-rose-500 dark:text-rose-400 font-semibold"
                >
                  {{ verbRequestErrors[getVerbRequestKey(verbListFilter)] || 'Request failed' }}
                </span>
              </template>
            </div>
          </div>
        </div>
      </div>

      <!-- Tenses to test on -->
      <div class="space-y-2">
        <div class="flex items-center justify-between">
          <span class="text-xs font-extrabold uppercase tracking-wider text-gray-700 dark:text-gray-300">
            Tenses to Test ({{ selectedTenses.length }} of {{ TENSES.length }})
          </span>
          <div class="flex items-center gap-2 text-xs font-semibold">
            <button
              type="button"
              @click="selectAllTenses"
              class="text-gray-700 dark:text-white hover:underline cursor-pointer"
            >
              select all
            </button>
            <span class="text-gray-400 dark:text-gray-600 select-none">|</span>
            <button
              type="button"
              @click="deselectAllTenses"
              class="text-gray-700 dark:text-white hover:underline cursor-pointer"
            >
              deselect all
            </button>
          </div>
        </div>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="t in TENSES"
            :key="t.key"
            type="button"
            @click="selectedTenses.includes(t.key) ? selectedTenses = selectedTenses.filter(x => x !== t.key) : selectedTenses.push(t.key)"
            class="px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer border select-none"
            :class="selectedTenses.includes(t.key)
              ? 'bg-gray-800 dark:bg-gray-200 text-white dark:text-gray-900 border-gray-900 dark:border-white font-bold'
              : 'bg-gray-50 dark:bg-gray-800/60 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-700 hover:bg-gray-200/60 dark:hover:bg-gray-700/40'"
          >
            {{ t.label }}
          </button>
        </div>
      </div>

      <!-- Pronouns to test on -->
      <div class="space-y-2">
        <div class="flex items-center justify-between">
          <span class="text-xs font-extrabold uppercase tracking-wider text-gray-700 dark:text-gray-300">
            Pronouns to Test ({{ selectedPronouns.length }} of {{ PRONOUNS.length }})
          </span>
          <div class="flex items-center gap-2 text-xs font-semibold">
            <button
              type="button"
              @click="selectAllPronouns"
              class="text-gray-700 dark:text-white hover:underline cursor-pointer"
            >
              select all
            </button>
            <span class="text-gray-400 dark:text-gray-600 select-none">|</span>
            <button
              type="button"
              @click="deselectAllPronouns"
              class="text-gray-700 dark:text-white hover:underline cursor-pointer"
            >
              deselect all
            </button>
          </div>
        </div>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="p in PRONOUNS"
            :key="p.idx"
            type="button"
            @click="selectedPronouns.includes(p.idx) ? selectedPronouns = selectedPronouns.filter(x => x !== p.idx) : selectedPronouns.push(p.idx)"
            class="px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer border select-none"
            :class="selectedPronouns.includes(p.idx)
              ? 'bg-gray-800 dark:bg-gray-200 text-white dark:text-gray-900 border-gray-900 dark:border-white font-bold'
              : 'bg-gray-50 dark:bg-gray-800/60 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-700 hover:bg-gray-200/60 dark:hover:bg-gray-700/40'"
          >
            {{ p.label }}
          </button>
        </div>
      </div>
    </div>

    <!-- Mobile Filter & Settings Drawer -->
    <div
      v-if="isMobileDrawerOpen"
      class="fixed inset-0 z-50 flex bg-black/60 backdrop-blur-xs sm:hidden"
      @click.self="isMobileDrawerOpen = false"
    >
      <div class="w-full h-full bg-white dark:bg-[#161f30] shadow-2xl flex flex-col">
        <!-- Drawer Header -->
        <div class="px-4 py-3.5 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
          <div class="flex items-center gap-2">
            <AdjustmentsHorizontalIcon class="w-5 h-5 text-[#333388] dark:text-[#818cf8] shrink-0" />
            <h2 class="!mb-0 text-base font-extrabold text-gray-900 dark:text-white leading-none">Filters & Settings</h2>
          </div>
          <button
            type="button"
            @click="isMobileDrawerOpen = false"
            class="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 cursor-pointer"
          >
            <XMarkIcon class="w-5 h-5" />
          </button>
        </div>

        <!-- Drawer Body -->
        <div
          class="flex-1 overflow-y-auto p-4 space-y-5 transition-all duration-200"
          :class="!hasLoadedState ? 'blur-[3px] opacity-40 pointer-events-none select-none' : ''"
        >
          <!-- Groups Section -->
          <div class="space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-[11px] font-extrabold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                Groups
              </span>
              <div class="flex items-center gap-3">
                <label class="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 dark:text-gray-300 cursor-pointer select-none leading-none">
                  <input
                    type="checkbox"
                    v-model="combineGroups"
                    class="w-3.5 h-3.5 rounded-none border border-gray-400 dark:border-gray-500 text-[#333388] accent-[#333388] focus:ring-[#333388] focus:ring-offset-0 cursor-pointer"
                  />
                  <span class="-translate-y-[2.5px]">combine</span>
                </label>
                <button
                  type="button"
                  @click="resetSelectionState"
                  class="px-2 py-0.5 rounded-none border border-gray-300 dark:border-gray-600 text-[11px] font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-200/60 dark:hover:bg-gray-700/40 transition-colors cursor-pointer select-none"
                  title="Reset to default selection"
                >
                  reset
                </button>
              </div>
            </div>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="group in VERB_GROUPS"
                :key="group.id"
                type="button"
                @click="selectVerbGroup(group)"
                class="px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer border select-none"
                :class="isGroupActive(group)
                  ? 'bg-[#333388] text-white border-[#333388] shadow-xs'
                  : 'bg-gray-50 dark:bg-gray-800/60 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-700 hover:bg-gray-200/60 dark:hover:bg-gray-700/40'"
              >
                <span :class="isGroupActive(group) && !isAndroidChrome ? 'inline-block -translate-y-[2px]' : ''">{{ group.name }}</span>
              </button>
            </div>
          </div>

          <!-- Verbs to Show -->
          <div class="space-y-2 pt-2 border-t border-gray-200 dark:border-gray-700">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <span class="text-xs font-extrabold uppercase tracking-wider text-gray-700 dark:text-gray-300">
                Verbs to Show ({{ selectedVerbs.length }}/{{ verbs.length }})
              </span>
              <div class="flex items-center gap-2 text-xs font-semibold">
                <button
                  type="button"
                  @click="selectAllVerbs"
                  class="text-gray-700 dark:text-white hover:underline cursor-pointer"
                >
                  select all
                </button>
                <span class="text-gray-400 dark:text-gray-600 select-none">|</span>
                <button
                  type="button"
                  @click="deselectAllVerbs"
                  class="text-gray-700 dark:text-white hover:underline cursor-pointer"
                >
                  deselect all
                </button>
              </div>
            </div>
            <div class="relative">
              <div class="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-gray-400">
                <MagnifyingGlassIcon class="w-3.5 h-3.5" />
              </div>
              <input
                id="verb-list-filter-input-mobile"
                type="text"
                :value="verbListFilter"
                @input="verbListFilter = ($event.target as HTMLInputElement).value"
                @keydown.esc="verbListFilter = ''"
                autocomplete="off"
                autocorrect="off"
                autocapitalize="off"
                spellcheck="false"
                placeholder="Filter verbs..."
                class="w-full pl-8 pr-7 py-1 text-xs rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-[#121824] text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-[#333388] focus:border-[#333388]"
              />
              <button
                v-if="verbListFilter"
                type="button"
                @click="verbListFilter = ''"
                class="absolute inset-y-0 right-0 px-2 flex items-center text-gray-400 hover:text-gray-700 dark:hover:text-white cursor-pointer"
                title="Clear filter"
              >
                <XMarkIcon class="w-3.5 h-3.5" />
              </button>
            </div>
            <div class="flex flex-wrap gap-1.5 p-1.5 max-h-40 overflow-y-auto bg-gray-50 dark:bg-[#121824]/50 rounded-l-none rounded-r-xl border border-gray-300 dark:border-white/25">
              <template v-if="filteredAlphabetizedVerbs.length > 0">
                <button
                  v-for="v in filteredAlphabetizedVerbs"
                  :key="v.verb"
                  type="button"
                  @click="toggleIndividualVerb(v.verb)"
                  class="px-2 py-0.5 rounded-md text-xs font-semibold transition-colors cursor-pointer border select-none"
                  :class="selectedVerbsSet.has(v.verb)
                    ? 'bg-[#333388] text-white border-[#333388]'
                    : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-700 hover:bg-gray-200/60 dark:hover:bg-gray-700/40'"
                >
                  <span :class="selectedVerbsSet.has(v.verb) && !isAndroidChrome ? 'inline-block -translate-y-[2px]' : ''">{{ v.verb }}</span>
                </button>
              </template>
              <div v-else class="w-full py-2 px-1 flex flex-col items-start gap-2 text-xs text-gray-500 dark:text-gray-400">
                <span>No verbs matching "{{ verbListFilter.trim() }}".</span>
                <template v-if="canRequestVerb && verbListFilter.trim()">
                  <button
                    type="button"
                    :disabled="verbRequestStates[getVerbRequestKey(verbListFilter)] === 'submitting' || verbRequestStates[getVerbRequestKey(verbListFilter)] === 'requested'"
                    @click="requestVerbAddition(verbListFilter)"
                    class="px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-70 disabled:cursor-not-allowed"
                    :class="verbRequestStates[getVerbRequestKey(verbListFilter)] === 'requested'
                      ? 'bg-emerald-950/30 border-emerald-600 text-emerald-400'
                      : 'bg-[#333388] hover:bg-[#133b13] text-white border-[#333388]'"
                  >
                    <ArrowPathIcon
                      v-if="verbRequestStates[getVerbRequestKey(verbListFilter)] === 'submitting'"
                      class="w-3.5 h-3.5 animate-spin shrink-0"
                    />
                    <CheckIcon
                      v-else-if="verbRequestStates[getVerbRequestKey(verbListFilter)] === 'requested'"
                      class="w-3.5 h-3.5 shrink-0"
                    />
                    <span v-if="verbRequestStates[getVerbRequestKey(verbListFilter)] === 'submitting'">
                      Requesting "{{ verbListFilter.trim() }}"...
                    </span>
                    <span v-else-if="verbRequestStates[getVerbRequestKey(verbListFilter)] === 'requested'">
                      Requested "{{ verbListFilter.trim() }}"
                    </span>
                    <span v-else>
                      Request "{{ verbListFilter.trim() }}" be added to the list
                    </span>
                  </button>
                  <span
                    v-if="verbRequestStates[getVerbRequestKey(verbListFilter)] === 'error'"
                    class="text-rose-500 dark:text-rose-400 font-semibold"
                  >
                    {{ verbRequestErrors[getVerbRequestKey(verbListFilter)] || 'Request failed' }}
                  </span>
                </template>
              </div>
            </div>
          </div>

          <!-- Tenses to Test -->
          <div class="space-y-2 pt-2 border-t border-gray-200 dark:border-gray-700">
            <div class="flex items-center justify-between">
              <span class="text-xs font-extrabold uppercase tracking-wider text-gray-700 dark:text-gray-300">
                Tenses ({{ selectedTenses.length }}/{{ TENSES.length }})
              </span>
              <div class="flex items-center gap-2 text-xs font-semibold">
                <button
                  type="button"
                  @click="selectAllTenses"
                  class="text-gray-700 dark:text-white hover:underline cursor-pointer"
                >
                  select all
                </button>
                <span class="text-gray-400 dark:text-gray-600 select-none">|</span>
                <button
                  type="button"
                  @click="deselectAllTenses"
                  class="text-gray-700 dark:text-white hover:underline cursor-pointer"
                >
                  deselect all
                </button>
              </div>
            </div>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="t in TENSES"
                :key="t.key"
                type="button"
                @click="selectedTenses.includes(t.key) ? selectedTenses = selectedTenses.filter(x => x !== t.key) : selectedTenses.push(t.key)"
                class="px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer border select-none"
                :class="selectedTenses.includes(t.key)
                  ? 'bg-gray-800 dark:bg-gray-200 text-white dark:text-gray-900 border-gray-900 dark:border-white font-bold'
                  : 'bg-gray-50 dark:bg-gray-800/60 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-700 hover:bg-gray-200/60 dark:hover:bg-gray-700/40'"
              >
                {{ t.label }}
              </button>
            </div>
          </div>

          <!-- Pronouns to Test -->
          <div class="space-y-2 pt-2 border-t border-gray-200 dark:border-gray-700">
            <div class="flex items-center justify-between">
              <span class="text-xs font-extrabold uppercase tracking-wider text-gray-700 dark:text-gray-300">
                Pronouns ({{ selectedPronouns.length }}/{{ PRONOUNS.length }})
              </span>
              <div class="flex items-center gap-2 text-xs font-semibold">
                <button
                  type="button"
                  @click="selectAllPronouns"
                  class="text-gray-700 dark:text-white hover:underline cursor-pointer"
                >
                  select all
                </button>
                <span class="text-gray-400 dark:text-gray-600 select-none">|</span>
                <button
                  type="button"
                  @click="deselectAllPronouns"
                  class="text-gray-700 dark:text-white hover:underline cursor-pointer"
                >
                  deselect all
                </button>
              </div>
            </div>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="p in PRONOUNS"
                :key="p.idx"
                type="button"
                @click="selectedPronouns.includes(p.idx) ? selectedPronouns = selectedPronouns.filter(x => x !== p.idx) : selectedPronouns.push(p.idx)"
                class="px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer border select-none"
                :class="selectedPronouns.includes(p.idx)
                  ? 'bg-gray-800 dark:bg-gray-200 text-white dark:text-gray-900 border-gray-900 dark:border-white font-bold'
                  : 'bg-gray-50 dark:bg-gray-800/60 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-700 hover:bg-gray-200/60 dark:hover:bg-gray-700/40'"
              >
                {{ p.label }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Random Test View (when isRandomTestMode is true and not searching) -->
    <div
      v-if="isRandomTestMode && currentRandomTarget && !isSearching"
      class="space-y-4 transition-all duration-200"
      :class="!hasLoadedState ? 'blur-[3px] opacity-40 pointer-events-none select-none' : ''"
    >
      <!-- Clickable Matching Verbs List when searching returns 1+ verbs -->
      <div
        v-if="isSearching && displayedVerbList.length >= 1"
        class="flex flex-wrap items-center justify-center gap-1.5 px-1"
      >
        <span class="text-[11px] font-semibold text-gray-500 dark:text-gray-400 mr-1">Matches:</span>
        <button
          v-for="mVerb in displayedVerbList"
          :key="`match-chip-${mVerb.verb}`"
          type="button"
          @click="selectSingleVerbFromSearch(mVerb.verb)"
          class="px-2 py-0.5 rounded-lg text-xs font-bold border border-gray-300 dark:border-gray-600 bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white hover:border-[#333388] hover:text-[#333388] dark:hover:border-[#818cf8] dark:hover:text-[#818cf8] transition-colors cursor-pointer"
          :title="`Select ${mVerb.verb}`"
        >
          {{ mVerb.verb }}
        </button>
      </div>

      <!-- Active Words Title when 2+ words selected (hidden if all words are selected) -->
      <div
        v-if="!isSearching && selectedVerbs.length > 1 && selectedVerbs.length < verbs.length"
        :class="[activeVerbListTextClass, 'font-black tracking-wider text-center text-[#333388] dark:text-[#818cf8] leading-snug']"
      >
        <span v-if="activeExactGroupName" class="uppercase text-gray-900 dark:text-white">{{ activeExactGroupName }}: </span><span class="lowercase">{{ activeVerbDisplayNames.join(', ') }}</span>
      </div>

      <!-- Single Verb Table for Random Target -->
      <div class="bg-white dark:bg-[#182030] rounded-2xl border-2 border-gray-200 dark:border-gray-700 shadow-sm overflow-hidden">
        <!-- Verb Header with NEXT > button (Desktop when correct) and Pronoun Arrows (Mobile) -->
        <div class="px-3 sm:px-5 py-2 sm:py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-[#151d2c] flex flex-row items-center justify-between gap-2 sm:gap-4">
          <div class="flex items-baseline flex-wrap gap-x-2.5 gap-y-0.5 min-w-0">
            <h2
              class="!mb-0 text-2xl font-black text-[#333388] dark:text-[#818cf8] tracking-tight inline-block origin-left"
              :class="{ 'animate-verb-zoom': isVerbZooming }"
            >
              {{ currentRandomTarget.verb.verb }}
            </h2>
            <button
              v-if="currentRandomTarget.verb.kind === 'irregular'"
              type="button"
              @click.stop="toggleIrregularHighlight(currentRandomTarget.verb.verb)"
              class="text-[11px] font-semibold px-1.5 py-0.5 rounded-md border transition-colors cursor-pointer select-none"
              :class="isIrregularHighlighted(currentRandomTarget.verb.verb)
                ? 'bg-amber-500/20 border-amber-500/70 text-amber-700 dark:text-amber-300'
                : 'border-transparent text-gray-400 dark:text-gray-500 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-500/10'"
              :title="isIrregularHighlighted(currentRandomTarget.verb.verb) ? 'Hide irregular form highlights' : 'Highlight irregular forms'"
            >
              irregular
            </button>
            <span
              v-else
              class="text-[11px] font-medium text-gray-400 dark:text-gray-500 select-none"
            >
              regular
            </span>
            <button
              v-if="currentRandomTarget.verb.english"
              type="button"
              @click.stop="toggleEnglishReveal(currentRandomTarget.verb.verb)"
              class="text-sm sm:text-base font-medium cursor-pointer select-none text-left rounded px-1.5"
              :class="isEnglishRevealed(currentRandomTarget.verb.verb)
                ? 'text-gray-500 dark:text-gray-400'
                : 'bg-gray-900/8 dark:bg-white/8 hover:bg-gray-900/12 dark:hover:bg-white/12 text-transparent'"
              :title="isEnglishRevealed(currentRandomTarget.verb.verb) ? 'Click to hide English translation' : 'Click to reveal English translation'"
            >
              {{ currentRandomTarget.verb.english }}
            </button>
          </div>

          <!-- Mobile: Peek, Hint, < and > buttons in title area -->
          <div class="flex sm:hidden items-center gap-1.5 shrink-0">
            <button
              type="button"
              @click.stop="triggerPeek"
              class="h-6 px-2.5 rounded-lg text-[11px] font-bold bg-gray-200/70 dark:bg-gray-700/70 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-gray-600 active:scale-95 transition-all cursor-pointer inline-flex items-center justify-center shrink-0 select-none touch-manipulation"
            >
              Peek
            </button>
            <button
              type="button"
              @click.stop="triggerMobileHint"
              :disabled="waitingForNextRandomKey || isMobileRandomRevealed"
              class="h-6 px-2.5 rounded-lg text-[11px] font-bold bg-gray-200/70 dark:bg-gray-700/70 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-gray-600 active:scale-95 transition-all cursor-pointer inline-flex items-center justify-center shrink-0 select-none touch-manipulation disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none"
            >
              Hint
            </button>
            <button
              type="button"
              @pointerdown="blurActiveSearchInput"
              @keydown.enter.prevent.stop="prevMobilePronoun"
              @keydown.space.prevent.stop="prevMobilePronoun"
              @click.stop.prevent="prevMobilePronoun"
              class="w-8 h-6 rounded-lg text-xs font-bold bg-gray-200/70 dark:bg-gray-700/70 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-gray-600 cursor-pointer inline-flex items-center justify-center shrink-0 select-none touch-manipulation"
              title="Previous pronoun"
            >
              <ChevronLeftIcon class="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              @pointerdown="blurActiveSearchInput"
              @keydown.enter.prevent.stop="nextMobilePronoun"
              @keydown.space.prevent.stop="nextMobilePronoun"
              @click.stop.prevent="nextMobilePronoun"
              class="w-8 h-6 rounded-lg text-xs font-bold bg-gray-200/70 dark:bg-gray-700/70 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-gray-600 cursor-pointer inline-flex items-center justify-center shrink-0 select-none touch-manipulation"
              title="Next pronoun"
            >
              <ChevronRightIcon class="w-3.5 h-3.5" />
            </button>
          </div>

          <!-- Desktop: Note & NEXT > button when correct -->
          <div class="hidden sm:flex items-center justify-end gap-3 shrink-0" :class="showNextRandomControls ? 'opacity-100 transition-opacity duration-300' : 'opacity-0 pointer-events-none'">
            <span class="font-mono text-xs font-bold text-gray-500 dark:text-gray-400 tracking-tight select-none">
              ENTER=next | ALT-ENTER=examples
            </span>
            <button
              type="button"
              @click.stop="pickNextRandomTarget()"
              class="pl-3.5 pr-2.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors shadow-xs inline-flex items-center justify-center gap-1 whitespace-nowrap bg-[#333388] text-white hover:bg-[#133b13] select-none"
            >
              <span class="leading-none -translate-y-[1px] translate-x-[1px]">NEXT</span>
              <ChevronRightIcon class="w-4 h-4 shrink-0 -translate-y-[1px] translate-x-[1px]" />
            </button>
          </div>
        </div>

        <!-- Finite Conjugation Table -->
        <div
          @touchstart.passive="handleVerbTouchStart"
          @touchend.passive="handleVerbTouchEnd($event)"
        >
          <!-- Mobile Row: GER[___] and PAR[___] on left, red pronoun text centered above verb column -->
          <div class="sm:hidden relative px-2.5 py-2 border-b border-gray-200 dark:border-gray-700 bg-gray-100/60 dark:bg-[#121824]/60 flex items-center justify-between gap-1.5">
            <!-- Left side: GER[___] and PAR[___] on one line -->
            <div class="flex items-center gap-2 min-w-0">
              <!-- GER inline -->
              <div class="inline-flex items-center gap-1">
                <span
                  class="font-mono text-[10px] uppercase font-bold translate-y-[1px] inline-block"
                  :class="currentRandomTarget.tenseKey === 'gerund'
                    ? ['text-[#333388] dark:text-[#818cf8]', isPillPulsing ? 'animate-pulse-gentle' : '']
                    : 'text-gray-600 dark:text-gray-400'"
                >
                  {{ shouldShortenMobileGerPar(currentRandomTarget.verb) ? 'G:' : 'GER' }}
                </span>
                <span
                  v-if="isPageLoading"
                  class="inline-block h-[22px] w-[54px] rounded-md bg-gray-200/80 dark:bg-gray-700/60 animate-pulse"
                ></span>
                <div v-else-if="currentRandomTarget.tenseKey === 'gerund'" class="relative inline-flex items-center gap-1 h-[24px] align-middle">
                  <button
                    v-if="!isMobileRandomRevealed"
                    type="button"
                    @click.stop="revealMobileRandomTarget"
                    class="min-w-[54px] h-[24px] px-1.5 py-0.5 text-[11px] font-mono font-bold rounded-md border border-dashed border-[#333388] dark:border-[#818cf8] cursor-pointer select-none active:scale-95"
                    :class="randomTestAnswer
                      ? (isHintActive(randomKey) ? 'text-emerald-500 dark:text-emerald-400' : 'text-gray-900 dark:text-white')
                      : 'text-gray-400 dark:text-gray-500'"
                  >
                    {{ randomTestAnswer || '???' }}
                  </button>
                  <template v-else>
                    <button
                      type="button"
                      @click.stop="openGoogleExamples(currentRandomTarget.expected, { verb: currentRandomTarget.verb.verb, tenseKey: currentRandomTarget.tenseKey, tenseLabel: currentRandomTarget.tenseLabel, pronounLabel: PRONOUNS[currentRandomTarget.pronounIdx]?.label })"
                      class="min-w-[54px] h-[24px] px-1.5 py-0.5 text-[11px] font-bold rounded-md bg-gray-100/90 dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700/80 text-gray-900 dark:text-white inline-flex items-center justify-center font-mono cursor-pointer hover:bg-gray-200/80 dark:hover:bg-gray-700/80 transition-colors"
                      title="Click for 3 example sentences"
                    >
                      {{ currentRandomTarget.expected.split('/')[0].trim() }}
                    </button>
                    <button
                      type="button"
                      @click.stop="pickNextRandomTarget()"
                      class="w-[24px] h-[24px] rounded-md bg-[#333388] hover:bg-[#133b13] text-white font-black text-xs inline-flex items-center justify-center cursor-pointer shadow-xs active:scale-95 transition-all select-none shrink-0 z-10"
                      title="Next"
                    >
                      <ChevronRightIcon class="w-3.5 h-3.5" />
                    </button>
                  </template>
                </div>
                <button
                  v-else
                  type="button"
                  @click.stop="handleDashCellClick(getCellKey(currentRandomTarget.verb.verb, 'gerund', 0), currentRandomTarget.verb.gerund, { verb: currentRandomTarget.verb.verb, tenseKey: 'gerund', tenseLabel: 'Part. prés.' })"
                  class="px-1.5 py-0.5 rounded-md text-[11px] font-mono font-bold select-none min-w-[50px] h-[24px] inline-flex items-center justify-center text-center cursor-pointer bg-gray-100/90 dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700/80"
                  :class="isPeeking
                    ? (peekFading ? 'text-amber-500 dark:text-amber-400 italic opacity-0' : 'text-amber-500 dark:text-amber-400 italic opacity-100')
                    : isMobileCellRevealed(getCellKey(currentRandomTarget.verb.verb, 'gerund', 0))
                      ? 'text-gray-900 dark:text-white opacity-100'
                      : 'text-gray-400 dark:text-gray-500 hover:bg-gray-200/60 dark:hover:bg-gray-700/60 opacity-100'"
                >
                  {{ (isPeeking || isMobileCellRevealed(getCellKey(currentRandomTarget.verb.verb, 'gerund', 0))) ? currentRandomTarget.verb.gerund : '---' }}
                </button>
              </div>

              <!-- PAR inline -->
              <div class="inline-flex items-center gap-1">
                <span
                  class="font-mono text-[10px] uppercase font-bold translate-y-[1px] inline-block"
                  :class="currentRandomTarget.tenseKey === 'pastParticiple'
                    ? ['text-[#333388] dark:text-[#818cf8]', isPillPulsing ? 'animate-pulse-gentle' : '']
                    : 'text-gray-600 dark:text-gray-400'"
                >
                  {{ shouldShortenMobileGerPar(currentRandomTarget.verb) ? 'P:' : 'PAR' }}
                </span>
                <span
                  v-if="isPageLoading"
                  class="inline-block h-[22px] w-[54px] rounded-md bg-gray-200/80 dark:bg-gray-700/60 animate-pulse"
                ></span>
                <div v-else-if="currentRandomTarget.tenseKey === 'pastParticiple'" class="relative inline-flex items-center gap-1 h-[24px] align-middle">
                  <button
                    v-if="!isMobileRandomRevealed"
                    type="button"
                    @click.stop="revealMobileRandomTarget"
                    class="min-w-[54px] h-[24px] px-1.5 py-0.5 text-[11px] font-mono font-bold rounded-md border border-dashed border-[#333388] dark:border-[#818cf8] cursor-pointer select-none active:scale-95"
                    :class="randomTestAnswer
                      ? (isHintActive(randomKey) ? 'text-emerald-500 dark:text-emerald-400' : 'text-gray-900 dark:text-white')
                      : 'text-gray-400 dark:text-gray-500'"
                  >
                    {{ randomTestAnswer || '???' }}
                  </button>
                  <template v-else>
                    <button
                      type="button"
                      @click.stop="openGoogleExamples(currentRandomTarget.expected, { verb: currentRandomTarget.verb.verb, tenseKey: currentRandomTarget.tenseKey, tenseLabel: currentRandomTarget.tenseLabel, pronounLabel: PRONOUNS[currentRandomTarget.pronounIdx]?.label })"
                      class="min-w-[54px] h-[24px] px-1.5 py-0.5 text-[11px] font-bold rounded-md bg-gray-100/90 dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700/80 text-gray-900 dark:text-white inline-flex items-center justify-center font-mono cursor-pointer hover:bg-gray-200/80 dark:hover:bg-gray-700/80 transition-colors"
                      title="Click for 3 example sentences"
                    >
                      {{ currentRandomTarget.expected.split('/')[0].trim() }}
                    </button>
                    <button
                      type="button"
                      @click.stop="pickNextRandomTarget()"
                      class="w-[24px] h-[24px] rounded-md bg-[#333388] hover:bg-[#133b13] text-white font-black text-xs inline-flex items-center justify-center cursor-pointer shadow-xs active:scale-95 transition-all select-none shrink-0 z-10"
                      title="Next"
                    >
                      <ChevronRightIcon class="w-3.5 h-3.5" />
                    </button>
                  </template>
                </div>
                <button
                  v-else
                  type="button"
                  @click.stop="handleDashCellClick(getCellKey(currentRandomTarget.verb.verb, 'pastParticiple', 0), currentRandomTarget.verb.pastParticiple, { verb: currentRandomTarget.verb.verb, tenseKey: 'pastParticiple', tenseLabel: 'Part. passé' })"
                  class="px-1.5 py-0.5 rounded-md text-[11px] font-mono font-bold select-none min-w-[50px] h-[24px] inline-flex items-center justify-center text-center cursor-pointer bg-gray-100/90 dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700/80"
                  :class="isPeeking
                    ? (peekFading ? 'text-amber-500 dark:text-amber-400 italic opacity-0' : 'text-amber-500 dark:text-amber-400 italic opacity-100')
                    : isMobileCellRevealed(getCellKey(currentRandomTarget.verb.verb, 'pastParticiple', 0))
                      ? 'text-gray-900 dark:text-white opacity-100'
                      : 'text-gray-400 dark:text-gray-500 hover:bg-gray-200/60 dark:hover:bg-gray-700/60 opacity-100'"
                >
                  {{ (isPeeking || isMobileCellRevealed(getCellKey(currentRandomTarget.verb.verb, 'pastParticiple', 0))) ? currentRandomTarget.verb.pastParticiple : '---' }}
                </button>
              </div>
            </div>

            <!-- Right side: Pronoun centered above verb column -->
            <div class="absolute inset-y-0 right-0 w-[64%] flex items-center justify-center px-2 pr-7 pointer-events-none">
              <span
                v-if="isPageLoading"
                class="inline-block h-3.5 w-8 rounded bg-gray-200/80 dark:bg-gray-700/60 animate-pulse"
              ></span>
              <span
                v-else
                class="font-mono text-[10px] uppercase font-bold inline-block"
                :class="currentRandomTarget.tenseKey !== 'gerund' && currentRandomTarget.tenseKey !== 'pastParticiple'
                  ? ['text-[#333388] dark:text-[#818cf8]', isPillPulsing ? 'animate-pulse-gentle' : '']
                  : 'text-gray-600 dark:text-gray-400'"
              >
                {{ (PRONOUNS[currentMobilePronounIdx] || PRONOUNS[0]).label }}
              </span>
            </div>
          </div>

          <div class="overflow-x-auto sm:overflow-visible">
            <table class="w-full table-fixed text-left text-xs sm:text-sm border-collapse sm:min-w-[820px]">
              <thead class="hidden sm:table-header-group">
                <tr class="border-b border-gray-200 dark:border-gray-700 bg-gray-100/60 dark:bg-[#121824]/60 text-gray-600 dark:text-gray-400 font-bold">
                  <th class="py-2 px-3 sm:px-4 font-mono uppercase text-[11px] tracking-wider w-[36%] sm:w-72 shrink-0 align-middle">
                    <div class="flex items-center gap-2.5 min-w-0">
                      <!-- GER inline -->
                      <div class="inline-flex items-center gap-1">
                        <span
                          class="font-mono text-[10px] uppercase font-bold translate-y-[1px] inline-block"
                          :class="currentRandomTarget.tenseKey === 'gerund'
                            ? ['text-[#333388] dark:text-[#818cf8]', isPillPulsing ? 'animate-pulse-gentle' : '']
                            : 'text-gray-600 dark:text-gray-400'"
                        >
                          GER
                        </span>
                        <span
                          v-if="isPageLoading"
                          class="inline-block h-[22px] w-[54px] rounded-md bg-gray-200/80 dark:bg-gray-700/60 animate-pulse"
                        ></span>
                        <div v-else-if="currentRandomTarget.tenseKey === 'gerund'" class="relative inline-flex items-center gap-1 h-[24px] align-middle">
                          <input
                            id="random-test-input"
                            ref="randomTestInputRef"
                            type="text"
                            v-model="randomTestAnswer"
                            @input="handleRandomInput"
                            @keydown="handleRandomInputKeyDown"
                            @blur="handleRandomBlur($event)"
                            @focus="handleCellFocus"
                            @click="handleCellClick($event, currentRandomTarget.expected, waitingForNextRandomKey || randomTestStatus === 'correct', { verb: currentRandomTarget.verb.verb, tenseKey: currentRandomTarget.tenseKey, tenseLabel: currentRandomTarget.tenseLabel, pronounLabel: PRONOUNS[currentRandomTarget.pronounIdx]?.label })"
                            class="w-24 h-[24px] px-1.5 py-0.5 text-xs text-center rounded-md border font-medium transition-all text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-white focus:border-white"
                            :class="{
                              'bg-white dark:bg-[#121824] border-white ring-2 ring-white': !randomTestStatus && !isHintActive(randomKey),
                              'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 !text-emerald-500 font-bold ring-2 ring-white': isHintActive(randomKey),
                              'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 ring-2 ring-emerald-500 text-emerald-800 dark:text-emerald-200 font-bold cursor-pointer': !isHintActive(randomKey) && randomTestStatus === 'correct',
                              'bg-rose-50 dark:bg-rose-950/40 border-rose-500 ring-2 ring-rose-500 text-rose-800 dark:text-rose-200 font-bold': !isHintActive(randomKey) && randomTestStatus === 'incorrect'
                            }"
                          />
                        </div>
                        <button
                          v-else
                          type="button"
                          @click.stop="handleDashCellClick(getCellKey(currentRandomTarget.verb.verb, 'gerund', 0), currentRandomTarget.verb.gerund)"
                          class="px-1.5 py-0.5 rounded-md text-[11px] font-mono font-bold select-none min-w-[54px] h-[24px] inline-flex items-center justify-center text-center cursor-pointer bg-gray-100/90 dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700/80"
                          :class="isPeeking
                            ? (peekFading ? 'text-amber-500 dark:text-amber-400 italic opacity-0' : 'text-amber-500 dark:text-amber-400 italic opacity-100')
                            : isMobileCellRevealed(getCellKey(currentRandomTarget.verb.verb, 'gerund', 0))
                              ? 'text-gray-900 dark:text-white opacity-100'
                              : 'text-gray-400 dark:text-gray-500 hover:bg-gray-200/60 dark:hover:bg-gray-700/60 opacity-100'"
                        >
                          {{ (isPeeking || isMobileCellRevealed(getCellKey(currentRandomTarget.verb.verb, 'gerund', 0))) ? currentRandomTarget.verb.gerund : '---' }}
                        </button>
                      </div>

                      <!-- PAR inline -->
                      <div class="inline-flex items-center gap-1">
                        <span
                          class="font-mono text-[10px] uppercase font-bold translate-y-[1px] inline-block"
                          :class="currentRandomTarget.tenseKey === 'pastParticiple'
                            ? ['text-[#333388] dark:text-[#818cf8]', isPillPulsing ? 'animate-pulse-gentle' : '']
                            : 'text-gray-600 dark:text-gray-400'"
                        >
                          PAR
                        </span>
                        <span
                          v-if="isPageLoading"
                          class="inline-block h-[22px] w-[54px] rounded-md bg-gray-200/80 dark:bg-gray-700/60 animate-pulse"
                        ></span>
                        <div v-else-if="currentRandomTarget.tenseKey === 'pastParticiple'" class="relative inline-flex items-center gap-1 h-[24px] align-middle">
                          <input
                            id="random-test-input"
                            ref="randomTestInputRef"
                            type="text"
                            v-model="randomTestAnswer"
                            @input="handleRandomInput"
                            @keydown="handleRandomInputKeyDown"
                            @blur="handleRandomBlur($event)"
                            @focus="handleCellFocus"
                            @click="handleCellClick($event, currentRandomTarget.expected, waitingForNextRandomKey || randomTestStatus === 'correct', { verb: currentRandomTarget.verb.verb, tenseKey: currentRandomTarget.tenseKey, tenseLabel: currentRandomTarget.tenseLabel, pronounLabel: PRONOUNS[currentRandomTarget.pronounIdx]?.label })"
                            class="w-24 h-[24px] px-1.5 py-0.5 text-xs text-center rounded-md border font-medium transition-all text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-white focus:border-white"
                            :class="{
                              'bg-white dark:bg-[#121824] border-white ring-2 ring-white': !randomTestStatus && !isHintActive(randomKey),
                              'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 !text-emerald-500 font-bold ring-2 ring-white': isHintActive(randomKey),
                              'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 ring-2 ring-emerald-500 text-emerald-800 dark:text-emerald-200 font-bold cursor-pointer': !isHintActive(randomKey) && randomTestStatus === 'correct',
                              'bg-rose-50 dark:bg-rose-950/40 border-rose-500 ring-2 ring-rose-500 text-rose-800 dark:text-rose-200 font-bold': !isHintActive(randomKey) && randomTestStatus === 'incorrect'
                            }"
                          />
                        </div>
                        <button
                          v-else
                          type="button"
                          @click.stop="handleDashCellClick(getCellKey(currentRandomTarget.verb.verb, 'pastParticiple', 0), currentRandomTarget.verb.pastParticiple)"
                          class="px-1.5 py-0.5 rounded-md text-[11px] font-mono font-bold select-none min-w-[54px] h-[24px] inline-flex items-center justify-center text-center cursor-pointer bg-gray-100/90 dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700/80"
                          :class="isPeeking
                            ? (peekFading ? 'text-amber-500 dark:text-amber-400 italic opacity-0' : 'text-amber-500 dark:text-amber-400 italic opacity-100')
                            : isMobileCellRevealed(getCellKey(currentRandomTarget.verb.verb, 'pastParticiple', 0))
                              ? 'text-gray-900 dark:text-white opacity-100'
                              : 'text-gray-400 dark:text-gray-500 hover:bg-gray-200/60 dark:hover:bg-gray-700/60 opacity-100'"
                        >
                          {{ (isPeeking || isMobileCellRevealed(getCellKey(currentRandomTarget.verb.verb, 'pastParticiple', 0))) ? currentRandomTarget.verb.pastParticiple : '---' }}
                        </button>
                      </div>
                    </div>
                  </th>
                  <th
                    v-for="p in displayedPronouns"
                    :key="p.idx"
                    class="py-2 px-2 text-center align-middle"
                    :class="[
                      isMobile ? 'w-[64%] pr-7' : 'w-[58%] sm:w-[calc((100%-18rem)/6)]' + (p.idx === 2 ? ' border-r border-dotted border-gray-300 dark:border-gray-600' : ''),
                      p.idx !== currentMobilePronounIdx ? 'hidden sm:table-cell' : ''
                    ]"
                  >
                    <span
                      v-if="isPageLoading"
                      class="inline-block h-3.5 w-10 rounded bg-gray-200/80 dark:bg-gray-700/60 animate-pulse align-middle"
                    ></span>
                    <span
                      v-else
                      class="font-mono text-[11px] uppercase font-bold inline-block"
                      :class="currentRandomTarget.tenseKey !== 'gerund' && currentRandomTarget.tenseKey !== 'pastParticiple' && currentRandomTarget.pronounIdx === p.idx
                        ? ['text-[#333388] dark:text-[#818cf8]', isPillPulsing ? 'animate-pulse-gentle' : '']
                        : 'text-gray-600 dark:text-gray-400'"
                    >
                      {{ p.label }}
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-200 dark:divide-gray-700">
                <tr
                  v-for="tense in FINITE_TENSES"
                  :key="tense.key"
                  class="group transition-colors"
                  :class="getRowGroupBgClass(tense.key)"
                >
                  <td
                    class="py-2.5 px-3 sm:px-4 font-mono text-[10px] sm:text-[11px] uppercase font-bold text-gray-600 dark:text-gray-400 whitespace-nowrap w-[36%] sm:w-72 transition-colors"
                    :class="!isRowTinted(tense.key) ? 'bg-gray-50/30 dark:bg-[#151d2c]/30 group-hover:bg-transparent dark:group-hover:bg-transparent' : ''"
                  >
                    <span
                      class="inline-block"
                      :class="currentRandomTarget.tenseKey === tense.key
                        ? ['text-[#333388] dark:text-[#818cf8] font-bold', isPillPulsing ? 'animate-pulse-gentle' : '']
                        : ''"
                    >
                      {{ tense.label }}
                    </span>
                  </td>

                  <td
                    v-for="p in displayedPronouns"
                    :key="p.idx"
                    class="py-2 text-center"
                    :class="[
                      isCompoundTense(tense.key) ? 'px-1 sm:px-1.5' : 'px-2 sm:px-3',
                      isMobile ? 'w-[64%] pr-7' : 'w-[58%] sm:w-[calc((100%-18rem)/6)]',
                      p.idx !== currentMobilePronounIdx ? 'hidden sm:table-cell' : '',
                      { 'border-r border-dotted border-gray-300 dark:border-gray-600': !isMobile && p.idx === 2 }
                    ]"
                  >
                  <!-- Defective Form ('-') Displays 'n/a' in light grey -->
                  <span
                    v-if="(((currentRandomTarget.verb as any)[tense.key] || [])[p.idx]) === '-'"
                    class="inline-flex items-center justify-center w-full h-[26px] py-0.5 leading-tight border border-transparent align-middle text-xs font-mono select-none text-gray-400/60 dark:text-gray-600"
                  >
                    n/a
                  </span>

                  <!-- If this cell is the tested one -->
                  <div
                    v-else-if="currentRandomTarget.tenseKey === tense.key && currentRandomTarget.pronounIdx === p.idx"
                    class="relative inline-block w-full align-middle text-center"
                    :class="isCompoundTense(tense.key) ? 'min-h-[28px]' : 'max-w-[130px] h-[26px]'"
                  >
                    <template v-if="isMobile">
                      <button
                        v-if="!isMobileRandomRevealed"
                        type="button"
                        @click.stop="revealMobileRandomTarget"
                        class="w-full min-h-[26px] px-2 py-0.5 text-xs leading-tight font-mono font-bold rounded-lg border border-dashed border-[#333388] dark:border-[#818cf8] cursor-pointer select-none active:scale-95"
                        :class="randomTestAnswer
                          ? (isHintActive(randomKey) ? 'text-emerald-500 dark:text-emerald-400' : 'text-gray-900 dark:text-white')
                          : 'text-gray-400 dark:text-gray-500'"
                      >
                        {{ randomTestAnswer || '???' }}
                      </button>
                      <template v-else>
                        <button
                          type="button"
                          @click.stop="openGoogleExamples(currentRandomTarget.expected, { verb: currentRandomTarget.verb.verb, tenseKey: currentRandomTarget.tenseKey, tenseLabel: currentRandomTarget.tenseLabel, pronounLabel: PRONOUNS[currentRandomTarget.pronounIdx]?.label })"
                          class="w-full min-h-[26px] px-2 py-1 text-xs leading-tight font-bold rounded-lg bg-gray-100/90 dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700/80 text-gray-900 dark:text-white inline-flex items-center justify-center font-mono cursor-pointer hover:bg-gray-200/80 dark:hover:bg-gray-700/80 transition-colors"
                          title="Click for 3 example sentences"
                        >
                          {{ currentRandomTarget.expected.split('/')[0].trim() }}
                        </button>
                        <button
                          type="button"
                          @click.stop="pickNextRandomTarget()"
                          class="absolute left-full top-0 ml-1.5 w-[26px] h-[26px] rounded-lg bg-[#333388] hover:bg-[#133b13] text-white font-black text-xs inline-flex items-center justify-center cursor-pointer shadow-xs active:scale-95 transition-all select-none z-10"
                          title="Next"
                        >
                          <ChevronRightIcon class="w-4 h-4" />
                        </button>
                      </template>
                    </template>
                    <span
                      v-else-if="isPeeking && peekingExcludedInputId !== 'random-test-input'"
                      @click.stop="openGoogleExamples(currentRandomTarget.expected, { verb: currentRandomTarget.verb.verb, tenseKey: currentRandomTarget.tenseKey, tenseLabel: currentRandomTarget.tenseLabel, pronounLabel: PRONOUNS[currentRandomTarget.pronounIdx]?.label })"
                      class="w-full min-h-[26px] py-1 text-xs leading-tight border border-transparent font-medium select-none font-mono inline-flex items-center justify-center cursor-pointer text-amber-500 dark:text-amber-400 italic"
                      :class="isCompoundTense(tense.key) ? 'px-1' : 'px-2'"
                    >
                      {{ currentRandomTarget.expected.split('/')[0].trim() }}
                    </span>
                    <input
                      v-else
                      id="random-test-input"
                      ref="randomTestInputRef"
                      type="text"
                      v-model="randomTestAnswer"
                      @input="handleRandomInput"
                      @keydown="handleRandomInputKeyDown"
                      @blur="handleRandomBlur($event)"
                      @focus="handleCellFocus"
                      @click="handleCellClick($event, currentRandomTarget.expected, waitingForNextRandomKey || randomTestStatus === 'correct', { verb: currentRandomTarget.verb.verb, tenseKey: currentRandomTarget.tenseKey, tenseLabel: currentRandomTarget.tenseLabel, pronounLabel: PRONOUNS[currentRandomTarget.pronounIdx]?.label })"
                      class="w-full text-xs text-center rounded-lg border font-medium transition-all text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-white focus:border-white"
                      :class="[
                        isCompoundTense(tense.key) ? 'h-[28px] px-1.5 py-1' : 'h-[26px] px-2 py-1',
                        {
                          'bg-white dark:bg-[#121824] border-white ring-2 ring-white': !randomTestStatus && !isHintActive(randomKey),
                          'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 !text-emerald-500 font-bold ring-2 ring-white': isHintActive(randomKey),
                          'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 ring-2 ring-emerald-500 text-emerald-800 dark:text-emerald-200 font-bold cursor-pointer': !isHintActive(randomKey) && randomTestStatus === 'correct',
                          'bg-rose-50 dark:bg-rose-950/40 border-rose-500 ring-2 ring-rose-500 text-rose-800 dark:text-rose-200 font-bold': !isHintActive(randomKey) && randomTestStatus === 'incorrect'
                        }
                      ]"
                    />
                  </div>

                  <!-- Untested cell in Random Test Mode: shows '---' or peeks/reveals answer -->
                  <button
                    v-else
                    type="button"
                    @click.stop="handleDashCellClick(getCellKey(currentRandomTarget.verb.verb, tense.key, p.idx), ((currentRandomTarget.verb as any)[tense.key] || [])[p.idx])"
                    class="w-full text-xs leading-tight rounded-lg font-bold select-none font-mono inline-flex items-center justify-center cursor-pointer bg-gray-100/90 dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700/80"
                    :class="[
                      isCompoundTense(tense.key) ? 'min-h-[28px] px-1.5 py-1' : 'max-w-[130px] h-[26px] px-2.5 py-0.5',
                      isPeeking
                        ? 'text-amber-500 dark:text-amber-400 italic'
                        : isMobileCellRevealed(getCellKey(currentRandomTarget.verb.verb, tense.key, p.idx))
                          ? 'text-gray-900 dark:text-white'
                          : 'text-gray-400 dark:text-gray-500 hover:bg-gray-200/60 dark:hover:bg-gray-700/60'
                    ]"
                  >
                    {{ (isPeeking || isMobileCellRevealed(getCellKey(currentRandomTarget.verb.verb, tense.key, p.idx))) ? ((((currentRandomTarget.verb as any)[tense.key] || [])[p.idx] || '—').split('/')[0].trim()) : '---' }}
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <!-- External Links Footer -->
        <div class="px-3 sm:px-5 py-2 border-t border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#151d2c]/60 flex items-center flex-wrap gap-3 text-xs">
          <span class="font-mono uppercase text-[10px] font-bold tracking-wider text-gray-500 dark:text-gray-400 select-none">Links:</span>
          <a
            :href="`https://conjugator.reverso.net/conjugation-french-verb-${encodeURIComponent(currentRandomTarget.verb.verb)}.html`"
            target="_blank"
            rel="noopener noreferrer"
            @click.stop
            class="font-semibold !text-gray-700 dark:!text-gray-200 hover:!text-gray-900 dark:hover:!text-white hover:underline inline-flex items-center gap-1 transition-colors"
          >
            Reverso ↗
          </a>
          <a
            :href="`https://www.lawlessfrench.com/verb-conjugations/${getLawlessVerbSlug(currentRandomTarget.verb.verb)}`"
            target="_blank"
            rel="noopener noreferrer"
            @click.stop
            class="font-semibold !text-gray-700 dark:!text-gray-200 hover:!text-gray-900 dark:hover:!text-white hover:underline inline-flex items-center gap-1 transition-colors"
          >
            Lawless ↗
          </a>
          <a
            href="https://tanguay.info/fv"
            target="_blank"
            rel="noopener noreferrer"
            @click.stop
            class="font-semibold !text-gray-700 dark:!text-gray-200 hover:!text-gray-900 dark:hover:!text-white hover:underline inline-flex items-center gap-1 transition-colors"
          >
            Verb Groups ↗
          </a>
          <button
            v-if="isTestMode"
            type="button"
            @click.stop="resetVerbTestInputs(verb.verb)"
            class="ml-auto px-2 py-0.5 rounded-lg text-[11px] font-bold border border-gray-300 dark:border-gray-600 bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors cursor-pointer"
            title="Reset all test cells for this verb to blank"
          >
            Reset
          </button>
        </div>
      </div>
    </div>
  </div>

    <!-- Empty State -->
    <div
      v-else-if="filteredVerbList.length === 0"
      class="text-center py-16 bg-white dark:bg-[#182030] rounded-2xl border-2 border-gray-200 dark:border-gray-700 p-8 space-y-4"
    >
      <p v-if="isSearching" class="text-gray-700 dark:text-gray-300 font-bold text-base">
        No verbs or conjugations found matching "<span class="text-[#333388] dark:text-[#818cf8] font-extrabold">{{ searchQuery }}</span>"
      </p>
      <p v-else class="text-gray-700 dark:text-gray-300 font-bold text-base">No verbs selected.</p>

      <!-- Request buttons for unmatched search tokens (members & admins only) -->
      <div
        v-if="isSearching && canRequestVerb && unmatchedSearchTokens.length > 0"
        class="flex flex-wrap items-center justify-center gap-2 pt-1"
      >
        <div
          v-for="token in unmatchedSearchTokens"
          :key="token"
          class="inline-flex flex-col items-center gap-1"
        >
          <button
            type="button"
            :disabled="verbRequestStates[getVerbRequestKey(token)] === 'submitting' || verbRequestStates[getVerbRequestKey(token)] === 'requested'"
            @click="requestVerbAddition(token)"
            class="px-4 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-70 disabled:cursor-not-allowed"
            :class="verbRequestStates[getVerbRequestKey(token)] === 'requested'
              ? 'bg-emerald-950/30 border-emerald-600 text-emerald-400'
              : 'bg-[#333388] hover:bg-[#133b13] text-white border-[#333388]'"
          >
            <ArrowPathIcon
              v-if="verbRequestStates[getVerbRequestKey(token)] === 'submitting'"
              class="w-3.5 h-3.5 animate-spin shrink-0"
            />
            <CheckIcon
              v-else-if="verbRequestStates[getVerbRequestKey(token)] === 'requested'"
              class="w-3.5 h-3.5 shrink-0"
            />
            <span v-if="verbRequestStates[getVerbRequestKey(token)] === 'submitting'">
              Requesting "{{ token }}"...
            </span>
            <span v-else-if="verbRequestStates[getVerbRequestKey(token)] === 'requested'">
              Requested "{{ token }}"
            </span>
            <span v-else>
              Request that "{{ token }}" be added
            </span>
          </button>
          <span
            v-if="verbRequestStates[getVerbRequestKey(token)] === 'error'"
            class="text-[11px] text-rose-500 dark:text-rose-400 font-semibold"
          >
            {{ verbRequestErrors[getVerbRequestKey(token)] || 'Request failed' }}
          </span>
        </div>
      </div>

      <div v-if="isSearching" class="flex flex-wrap items-center justify-center gap-2">
        <a
          :href="`https://conjugator.reverso.net/conjugation-french-verb-${encodeURIComponent(searchQuery.trim())}.html`"
          target="_blank"
          rel="noopener noreferrer"
          class="px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors bg-[#333388]/15 text-[#333388] dark:text-[#818cf8] border-[#333388]/40 hover:bg-[#333388]/25"
        >
          Lookup at Reverso ↗
        </a>
        <button
          type="button"
          @click="clearSearch(true)"
          class="px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-900 dark:text-white border-gray-300 dark:border-gray-600 cursor-pointer"
        >
          Clear Search
        </button>
      </div>
      <div v-else>
        <button
          type="button"
          @click="selectedVerbs = verbs.map(v => v.verb)"
          class="text-xs font-bold text-[#333388] dark:text-[#818cf8] underline cursor-pointer"
        >
          Select All Verbs
        </button>
      </div>
    </div>

    <!-- Verb Tables: Vertically Stacked -->
    <div
      v-else
      class="space-y-3 sm:space-y-8 transition-all duration-200"
      :class="!hasLoadedState ? 'blur-[3px] opacity-40 pointer-events-none select-none' : ''"
    >
      <!-- Unmatched tokens bar when multi-verb search has partial matches (members & admins only) -->
      <div
        v-if="isSearching && canRequestVerb && unmatchedSearchTokens.length > 0"
        class="p-3 rounded-xl bg-white dark:bg-[#182030] border border-gray-200 dark:border-gray-700 flex items-center flex-wrap gap-2 text-xs"
      >
        <span class="text-gray-600 dark:text-gray-400 font-semibold">Not found:</span>
        <template v-for="token in unmatchedSearchTokens" :key="token">
          <button
            type="button"
            :disabled="verbRequestStates[getVerbRequestKey(token)] === 'submitting' || verbRequestStates[getVerbRequestKey(token)] === 'requested'"
            @click="requestVerbAddition(token)"
            class="px-3 py-1 rounded-lg text-xs font-bold border transition-colors cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-70 disabled:cursor-not-allowed"
            :class="verbRequestStates[getVerbRequestKey(token)] === 'requested'
              ? 'bg-emerald-950/30 border-emerald-600 text-emerald-400'
              : 'bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-900 dark:text-white border-gray-300 dark:border-gray-600'"
          >
            <ArrowPathIcon
              v-if="verbRequestStates[getVerbRequestKey(token)] === 'submitting'"
              class="w-3.5 h-3.5 animate-spin shrink-0"
            />
            <CheckIcon
              v-else-if="verbRequestStates[getVerbRequestKey(token)] === 'requested'"
              class="w-3.5 h-3.5 shrink-0"
            />
            <span v-if="verbRequestStates[getVerbRequestKey(token)] === 'submitting'">
              Requesting "{{ token }}"...
            </span>
            <span v-else-if="verbRequestStates[getVerbRequestKey(token)] === 'requested'">
              Requested "{{ token }}"
            </span>
            <span v-else>
              Request that "{{ token }}" be added
            </span>
          </button>
          <span
            v-if="verbRequestStates[getVerbRequestKey(token)] === 'error'"
            class="text-[11px] text-rose-500 dark:text-rose-400 font-semibold"
          >
            {{ verbRequestErrors[getVerbRequestKey(token)] || 'Request failed' }}
          </span>
        </template>
      </div>

      <!-- Clickable Matching Verbs List when searching returns 1+ verbs -->
      <div
        v-if="isSearching && displayedVerbList.length >= 1"
        class="flex flex-wrap items-center justify-center gap-1.5 px-1"
      >
        <span class="text-[11px] font-semibold text-gray-500 dark:text-gray-400 mr-1">Matches:</span>
        <button
          v-for="mVerb in displayedVerbList"
          :key="`match-chip-${mVerb.verb}`"
          type="button"
          @click="selectSingleVerbFromSearch(mVerb.verb)"
          class="px-2 py-0.5 rounded-lg text-xs font-bold border border-gray-300 dark:border-gray-600 bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white hover:border-[#333388] hover:text-[#333388] dark:hover:border-[#818cf8] dark:hover:text-[#818cf8] transition-colors cursor-pointer"
          :title="`Select ${mVerb.verb}`"
        >
          {{ mVerb.verb }}
        </button>
      </div>

      <!-- Active Words Title when 2+ words selected (hidden if all words are selected) -->
      <div
        v-if="!isSearching && selectedVerbs.length > 1 && selectedVerbs.length < verbs.length"
        :class="[activeVerbListTextClass, 'font-black tracking-wider text-center text-[#333388] dark:text-[#818cf8] leading-snug']"
      >
        <span v-if="activeExactGroupName" class="uppercase text-gray-900 dark:text-white">{{ activeExactGroupName }}: </span><span class="lowercase"><template v-for="(vName, idx) in activeVerbDisplayNames" :key="vName"><button type="button" @click="scrollToVerbCard(vName)" class="hover:underline cursor-pointer bg-transparent border-0 p-0 font-inherit text-inherit" :title="`Scroll to ${vName}`">{{ vName }}</button><span v-if="idx < activeVerbDisplayNames.length - 1">, </span></template></span>
      </div>

      <div
        v-for="(verb, verbIdx) in displayedVerbList"
        :key="verb.verb"
        :id="`verb-card-${verb.verb}`"
        @click="handleVerbCardClick(verb.verb)"
        class="bg-white dark:bg-[#182030] rounded-2xl border-2 border-gray-200 dark:border-gray-700 shadow-sm overflow-hidden transition-all cursor-pointer scroll-mt-24"
        :class="activeStudyVerb === verb.verb ? 'ring-2 ring-[#333388]/40' : ''"
      >
        <!-- Verb Header & Action Buttons (Mobile) -->
        <div class="px-3 sm:px-5 py-2.5 sm:py-4 border-b border-gray-200 dark:border-gray-700 bg-gray-50/70 dark:bg-[#151d2c] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-4">
          <div class="flex items-baseline flex-wrap gap-x-2.5 gap-y-0.5 min-w-0">
            <h2
              v-if="isSearching && cellMatchesSearch(verb.verb)"
              @click.stop="openGoogleExamples(verb.verb, { verb: verb.verb, tenseKey: 'infinitive' })"
              class="!mb-0 inline-block px-3.5 py-1 rounded-xl text-xl sm:text-2xl font-black border tracking-tight cursor-pointer"
              :class="getSearchCellClass(verb.verb)"
              v-html="highlightText(verb.verb)"
            ></h2>
            <h2
              v-else
              @click.stop="openGoogleExamples(verb.verb, { verb: verb.verb, tenseKey: 'infinitive' })"
              class="!mb-0 text-2xl font-black text-[#333388] dark:text-[#818cf8] tracking-tight cursor-pointer hover:opacity-80 transition-opacity"
              title="Click for 3 examples using this verb as an infinitive"
            >
              {{ verb.verb }}
            </h2>
            <button
              v-if="verb.kind === 'irregular'"
              type="button"
              @click.stop="toggleIrregularHighlight(verb.verb)"
              class="text-[11px] font-semibold px-1.5 py-0.5 rounded-md border transition-colors cursor-pointer select-none"
              :class="isIrregularHighlighted(verb.verb)
                ? 'bg-amber-500/20 border-amber-500/70 text-amber-700 dark:text-amber-300'
                : 'border-transparent text-gray-400 dark:text-gray-500 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-500/10'"
              :title="isIrregularHighlighted(verb.verb) ? 'Hide irregular form highlights' : 'Highlight irregular forms'"
            >
              irregular
            </button>
            <span
              v-else
              class="text-[11px] font-medium text-gray-400 dark:text-gray-500 select-none"
            >
              regular
            </span>
            <button
              v-if="verb.english"
              type="button"
              @click.stop="toggleEnglishReveal(verb.verb)"
              class="text-sm sm:text-base font-medium cursor-pointer select-none text-left rounded px-1.5"
              :class="isEnglishRevealed(verb.verb)
                ? 'text-gray-500 dark:text-gray-400'
                : 'bg-gray-900/8 dark:bg-white/8 hover:bg-gray-900/12 dark:hover:bg-white/12 text-transparent'"
              :title="isEnglishRevealed(verb.verb) ? 'Click to hide English translation' : 'Click to reveal English translation'"
            >
              {{ verb.english }}
            </button>
          </div>

          <div class="flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto">
            <!-- Study Mode Tense View Switcher (Standard / Past / Future) -->
            <div
              v-if="showStudyTenseSwitcher"
              class="flex items-center gap-1 bg-gray-200/70 dark:bg-gray-800/80 p-0.5 rounded-lg border border-gray-300/70 dark:border-gray-700 shrink-0"
              @click.stop
            >
              <button
                v-for="modeOption in (['standard', 'past', 'future'] as const)"
                :key="modeOption"
                type="button"
                @click.stop="studyTenseMode = modeOption"
                class="px-2.5 py-1 rounded-md text-[11px] font-bold capitalize transition-all cursor-pointer select-none"
                :class="studyTenseMode === modeOption
                  ? 'bg-[#333388] text-white shadow-xs'
                  : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'"
              >
                {{ modeOption }}
              </button>
            </div>

            <!-- Mobile: Peek, Hint (in Full Testing) and <, > buttons -->
            <div class="flex sm:hidden items-center gap-1.5 shrink-0 ml-auto">
              <template v-if="isTestMode && !isSearching">
                <button
                  type="button"
                  @click.stop="triggerPeekForVerb(verb.verb)"
                  class="h-6 px-2.5 rounded-lg text-[11px] font-bold bg-gray-200/70 dark:bg-gray-700/70 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-gray-600 active:scale-95 transition-all cursor-pointer inline-flex items-center justify-center shrink-0 select-none touch-manipulation"
                >
                  Peek
                </button>
                <button
                  type="button"
                  @click.stop="triggerMobileHintForVerb(verb.verb)"
                  class="h-6 px-2.5 rounded-lg text-[11px] font-bold bg-gray-200/70 dark:bg-gray-700/70 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-gray-600 active:scale-95 transition-all cursor-pointer inline-flex items-center justify-center shrink-0 select-none touch-manipulation"
                >
                  Hint
                </button>
              </template>
              <button
                type="button"
                @pointerdown="blurActiveSearchInput"
                @keydown.enter.prevent.stop="prevVerbMobilePronoun(verb.verb)"
                @keydown.space.prevent.stop="prevVerbMobilePronoun(verb.verb)"
                @click.stop.prevent="prevVerbMobilePronoun(verb.verb)"
                class="w-8 h-6 rounded-lg text-xs font-bold bg-gray-200/70 dark:bg-gray-700/70 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-gray-600 cursor-pointer inline-flex items-center justify-center shrink-0 select-none touch-manipulation"
                title="Previous pronoun"
              >
                <ChevronLeftIcon class="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                @pointerdown="blurActiveSearchInput"
                @keydown.enter.prevent.stop="nextVerbMobilePronoun(verb.verb)"
                @keydown.space.prevent.stop="nextVerbMobilePronoun(verb.verb)"
                @click.stop.prevent="nextVerbMobilePronoun(verb.verb)"
                class="w-8 h-6 rounded-lg text-xs font-bold bg-gray-200/70 dark:bg-gray-700/70 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-gray-600 cursor-pointer inline-flex items-center justify-center shrink-0 select-none touch-manipulation"
                title="Next pronoun"
              >
                <ChevronRightIcon class="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        <!-- Conjugation Table -->
        <div
          @touchstart.passive="handleVerbTouchStart"
          @touchend.passive="handleVerbTouchEnd($event, verb.verb)"
        >
          <!-- Mobile Row: GER[___] and PAR[___] on left, red pronoun text centered above verb column -->
          <div class="sm:hidden relative px-2.5 py-2 border-b border-gray-200 dark:border-gray-700 bg-gray-100/60 dark:bg-[#121824]/60 flex items-center justify-between gap-1.5">
            <!-- Left side: GER[___] and PAR[___] on one line -->
            <div class="flex items-center gap-2 min-w-0">
              <!-- GER inline -->
              <div class="inline-flex items-center gap-1">
                <span class="text-gray-600 dark:text-gray-400 font-mono text-[10px] uppercase font-bold translate-y-[1px] inline-block">
                  {{ shouldShortenMobileGerPar(verb) ? 'G:' : 'GER' }}
                </span>
                <span
                  v-if="isPageLoading"
                  class="inline-block h-[22px] w-[54px] rounded-md bg-gray-200/80 dark:bg-gray-700/60 animate-pulse"
                ></span>
                <div v-else-if="!isSearching && isTestMode && selectedTenses.includes('gerund')" class="relative inline-flex items-center h-[24px] text-center align-middle">
                  <span
                    v-if="isCellPeeking(`input-${verb.verb}-gerund`, verb.verb)"
                    @click.stop="openGoogleExamples(verb.gerund, { verb: verb.verb, tenseKey: 'gerund', tenseLabel: 'Part. prés.' })"
                    class="min-w-[54px] h-[24px] px-1.5 py-0.5 text-[11px] border border-transparent font-mono font-bold select-none text-center inline-flex items-center justify-center cursor-pointer text-amber-500 dark:text-amber-400 italic"
                  >
                    {{ verb.gerund }}
                  </span>
                  <button
                    v-else-if="!isMobileCellRevealed(getCellKey(verb.verb, 'gerund', 0))"
                    type="button"
                    @click.stop="revealMobileCell(getCellKey(verb.verb, 'gerund', 0))"
                    class="min-w-[54px] h-[24px] px-1.5 py-0.5 text-[11px] font-mono font-bold rounded-md border border-dashed border-[#333388] dark:border-[#818cf8] cursor-pointer select-none active:scale-95"
                    :class="userAnswers[getCellKey(verb.verb, 'gerund', 0)]
                      ? (isHintActive(getCellKey(verb.verb, 'gerund', 0)) ? 'text-emerald-500 dark:text-emerald-400' : 'text-gray-900 dark:text-white')
                      : 'text-gray-400 dark:text-gray-500 hover:text-[#333388]'"
                  >
                    {{ userAnswers[getCellKey(verb.verb, 'gerund', 0)] || '???' }}
                  </button>
                  <button
                    v-else
                    type="button"
                    @click.stop="openGoogleExamples(verb.gerund, { verb: verb.verb, tenseKey: 'gerund', tenseLabel: 'Part. prés.' })"
                    class="min-w-[54px] h-[24px] px-1.5 py-0.5 text-[11px] font-bold rounded-md bg-gray-100/90 dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700/80 text-gray-900 dark:text-white inline-flex items-center justify-center font-mono cursor-pointer hover:bg-gray-200/80 dark:hover:bg-gray-700/80 transition-colors"
                    title="Click for 3 example sentences"
                  >
                    {{ verb.gerund }}
                  </button>
                </div>
                <button
                  v-else-if="!isSearching && (isTestMode || !selectedTenses.includes('gerund'))"
                  type="button"
                  @click.stop="handleDashCellClick(getCellKey(verb.verb, 'gerund', 0), verb.gerund, { verb: verb.verb, tenseKey: 'gerund', tenseLabel: 'Part. prés.' })"
                  class="px-1.5 py-0.5 rounded-md text-[11px] font-mono font-bold select-none min-w-[50px] h-[24px] inline-flex items-center justify-center text-center cursor-pointer bg-gray-100/90 dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700/80"
                  :class="isVerbPeeking(verb.verb)
                    ? (peekFading ? 'text-amber-500 dark:text-amber-400 italic opacity-0' : 'text-amber-500 dark:text-amber-400 italic opacity-100')
                    : isMobileCellRevealed(getCellKey(verb.verb, 'gerund', 0))
                      ? 'text-gray-900 dark:text-white opacity-100'
                      : 'text-gray-400 dark:text-gray-500 hover:bg-gray-200/60 dark:hover:bg-gray-700/60 opacity-100'"
                >
                  {{ (isVerbPeeking(verb.verb) || isMobileCellRevealed(getCellKey(verb.verb, 'gerund', 0))) ? verb.gerund : '---' }}
                </button>
                <span
                  v-else
                  @click.stop="openGoogleExamples(verb.gerund, { verb: verb.verb, tenseKey: 'gerund', tenseLabel: 'Part. prés.' })"
                  class="px-1.5 pt-[2px] pb-[2px] rounded-md text-[11px] font-bold border min-w-[50px] text-center cursor-pointer"
                  :class="[getSearchCellClass(verb.gerund), getIrregularCellHighlightClass(verb, 'gerund')]"
                  v-html="highlightText(verb.gerund)"
                >
                </span>
              </div>

              <!-- PAR inline -->
              <div class="inline-flex items-center gap-1">
                <span class="text-gray-600 dark:text-gray-400 font-mono text-[10px] uppercase font-bold translate-y-[1px] inline-block">
                  {{ shouldShortenMobileGerPar(verb) ? 'P:' : 'PAR' }}
                </span>
                <span
                  v-if="isPageLoading"
                  class="inline-block h-[22px] w-[54px] rounded-md bg-gray-200/80 dark:bg-gray-700/60 animate-pulse"
                ></span>
                <div v-else-if="!isSearching && isTestMode && selectedTenses.includes('pastParticiple')" class="relative inline-flex items-center h-[24px] text-center align-middle">
                  <span
                    v-if="isCellPeeking(`input-${verb.verb}-pastParticiple`, verb.verb)"
                    @click.stop="openGoogleExamples(verb.pastParticiple, { verb: verb.verb, tenseKey: 'pastParticiple', tenseLabel: 'Part. passé' })"
                    class="min-w-[54px] h-[24px] px-1.5 py-0.5 text-[11px] border border-transparent font-mono font-bold select-none text-center inline-flex items-center justify-center cursor-pointer text-amber-500 dark:text-amber-400 italic"
                  >
                    {{ verb.pastParticiple }}
                  </span>
                  <button
                    v-else-if="!isMobileCellRevealed(getCellKey(verb.verb, 'pastParticiple', 0))"
                    type="button"
                    @click.stop="revealMobileCell(getCellKey(verb.verb, 'pastParticiple', 0))"
                    class="min-w-[54px] h-[24px] px-1.5 py-0.5 text-[11px] font-mono font-bold rounded-md border border-dashed border-[#333388] dark:border-[#818cf8] cursor-pointer select-none active:scale-95"
                    :class="userAnswers[getCellKey(verb.verb, 'pastParticiple', 0)]
                      ? (isHintActive(getCellKey(verb.verb, 'pastParticiple', 0)) ? 'text-emerald-500 dark:text-emerald-400' : 'text-gray-900 dark:text-white')
                      : 'text-gray-400 dark:text-gray-500 hover:text-[#333388]'"
                  >
                    {{ userAnswers[getCellKey(verb.verb, 'pastParticiple', 0)] || '???' }}
                  </button>
                  <button
                    v-else
                    type="button"
                    @click.stop="openGoogleExamples(verb.pastParticiple, { verb: verb.verb, tenseKey: 'pastParticiple', tenseLabel: 'Part. passé' })"
                    class="min-w-[54px] h-[24px] px-1.5 py-0.5 text-[11px] font-bold rounded-md bg-gray-100/90 dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700/80 text-gray-900 dark:text-white inline-flex items-center justify-center font-mono cursor-pointer hover:bg-gray-200/80 dark:hover:bg-gray-700/80 transition-colors"
                    title="Click for 3 example sentences"
                  >
                    {{ verb.pastParticiple }}
                  </button>
                </div>
                <button
                  v-else-if="!isSearching && (isTestMode || !selectedTenses.includes('pastParticiple'))"
                  type="button"
                  @click.stop="handleDashCellClick(getCellKey(verb.verb, 'pastParticiple', 0), verb.pastParticiple, { verb: verb.verb, tenseKey: 'pastParticiple', tenseLabel: 'Part. passé' })"
                  class="px-1.5 py-0.5 rounded-md text-[11px] font-mono font-bold select-none min-w-[50px] h-[24px] inline-flex items-center justify-center text-center cursor-pointer bg-gray-100/90 dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700/80"
                  :class="isVerbPeeking(verb.verb)
                    ? (peekFading ? 'text-amber-500 dark:text-amber-400 italic opacity-0' : 'text-amber-500 dark:text-amber-400 italic opacity-100')
                    : isMobileCellRevealed(getCellKey(verb.verb, 'pastParticiple', 0))
                      ? 'text-gray-900 dark:text-white opacity-100'
                      : 'text-gray-400 dark:text-gray-500 hover:bg-gray-200/60 dark:hover:bg-gray-700/60 opacity-100'"
                >
                  {{ (isVerbPeeking(verb.verb) || isMobileCellRevealed(getCellKey(verb.verb, 'pastParticiple', 0))) ? verb.pastParticiple : '---' }}
                </button>
                <span
                  v-else
                  @click.stop="openGoogleExamples(verb.pastParticiple, { verb: verb.verb, tenseKey: 'pastParticiple', tenseLabel: 'Part. passé' })"
                  class="px-1.5 pt-[2px] pb-[2px] rounded-md text-[11px] font-bold border min-w-[50px] text-center cursor-pointer"
                  :class="[getSearchCellClass(verb.pastParticiple), getIrregularCellHighlightClass(verb, 'pastParticiple')]"
                  v-html="highlightText(verb.pastParticiple)"
                >
                </span>
              </div>
            </div>

            <!-- Right side: Pronoun text + subtle swipe cue & pagination dots above verb column -->
            <div
              class="absolute inset-y-0 right-0 w-[58%] flex flex-col items-center justify-center pointer-events-none gap-0.5"
              :class="isPastOrFutureStudyView
                ? 'items-end pr-3'
                : 'items-center px-2'"
            >
              <span
                v-if="isPageLoading"
                class="inline-block h-3.5 w-8 rounded bg-gray-200/80 dark:bg-gray-700/60 animate-pulse"
              ></span>
              <template v-else>
                <span
                  class="inline-flex items-center gap-1 font-mono text-[10px] uppercase font-bold text-[#333388] dark:text-[#818cf8]"
                >
                  <span
                    class="text-[9px] leading-none"
                    :class="mobileSwipeDir === 'right' ? 'animate-mobile-chevron-flash' : 'opacity-45'"
                  >‹</span>
                  <span :class="mobileSwipeDir ? 'animate-mobile-swipe-fade' : ''">{{ getVerbMobilePronoun(verb.verb).label }}</span>
                  <span
                    class="text-[9px] leading-none"
                    :class="mobileSwipeDir === 'left' ? 'animate-mobile-chevron-flash' : 'opacity-45'"
                  >›</span>
                </span>
                <span class="inline-flex items-start gap-1.5">
                  <span
                    v-for="dotIdx in PRONOUNS.length"
                    :key="dotIdx - 1"
                    class="inline-flex flex-col items-center gap-[2px]"
                  >
                    <span
                      class="w-1.5 h-1.5 rounded-full transition-colors duration-200"
                      :class="getMatchingPronounIndicesForVerb(verb).includes(dotIdx - 1)
                        ? 'bg-[#22c55e] dark:bg-[#818cf8]'
                        : 'bg-gray-400/45 dark:bg-gray-500/45'"
                    />
                    <span
                      class="w-0 h-0 border-l-[3px] border-r-[3px] border-b-[4px] border-l-transparent border-r-transparent transition-opacity duration-200"
                      :class="getVerbMobilePronounIdx(verb.verb) === dotIdx - 1
                        ? 'border-b-gray-700 dark:border-b-white opacity-100'
                        : 'border-b-transparent opacity-0'"
                    />
                  </span>
                </span>
              </template>
            </div>

            <!-- Far right (Full Testing): Technical revealed percentage -->
            <span
              v-if="isTestMode && !isSearching"
              class="relative z-10 text-[11px] font-bold text-white tracking-tighter select-none shrink-0"
              style="font-family: 'Courier New', Courier, monospace;"
            >
              {{ getVerbRevealedPercent(verb) }}%
            </span>
          </div>

          <div class="overflow-x-auto sm:overflow-visible">
            <table class="w-full table-fixed text-left text-xs sm:text-sm border-collapse sm:min-w-[820px]">
              <thead class="hidden sm:table-header-group">
                <tr class="border-b border-gray-200 dark:border-gray-700 bg-gray-100/60 dark:bg-[#121824]/60 text-gray-600 dark:text-gray-400 font-bold">
                  <th class="py-2 px-3 sm:px-4 font-mono uppercase text-[11px] tracking-wider w-[42%] sm:w-72 shrink-0 align-middle">
                    <div class="flex items-center gap-2.5 min-w-0">
                      <!-- GER inline -->
                      <div class="inline-flex items-center gap-1">
                        <span
                          class="font-mono text-[10px] uppercase font-bold translate-y-[1px] inline-block"
                          :class="isTestMode && activeFocusedVerb === verb.verb && activeFocusedTenseKey === 'gerund'
                            ? 'text-[#333388] dark:text-[#818cf8]'
                            : 'text-gray-600 dark:text-gray-400'"
                        >
                          GER
                        </span>
                        <span
                          v-if="isPageLoading"
                          class="inline-block h-[22px] w-[54px] rounded-md bg-gray-200/80 dark:bg-gray-700/60 animate-pulse"
                        ></span>
                        <div v-else-if="!isSearching && isTestMode && selectedTenses.includes('gerund')" class="relative inline-flex items-center h-[24px] text-center align-middle">
                          <span
                            v-if="isCellPeeking(`input-${verb.verb}-gerund`, verb.verb)"
                            @click.stop="openGoogleExamples(verb.gerund, { verb: verb.verb, tenseKey: 'gerund', tenseLabel: 'Part. prés.' })"
                            class="w-24 h-[24px] px-1.5 py-0.5 text-[11px] border border-transparent font-mono font-bold select-none text-center inline-flex items-center justify-center cursor-pointer text-amber-500 dark:text-amber-400 italic"
                          >
                            {{ verb.gerund }}
                          </span>
                          <input
                            v-else
                            v-show="!isCellPeeking(`input-${verb.verb}-gerund`, verb.verb)"
                            :id="`input-${verb.verb}-gerund`"
                            type="text"
                            v-model="userAnswers[getCellKey(verb.verb, 'gerund', 0)]"
                            @input="handleInput(getCellKey(verb.verb, 'gerund', 0))"
                            @keydown="handleKeyDown(verbIdx, 'gerund', 0, verb, $event)"
                            @blur="handleBlur(verb, 'gerund', 0, $event)"
                            @focus="handleCellFocus"
                            @click="handleCellClick($event, verb.gerund, answerStatuses[getCellKey(verb.verb, 'gerund', 0)] === 'correct', { verb: verb.verb, tenseKey: 'gerund', tenseLabel: 'Part. prés.' })"
                            class="w-24 h-[24px] px-1.5 py-0.5 text-xs text-center rounded-md border font-medium focus:outline-none focus:ring-2 focus:ring-white focus:border-white transition-all text-gray-900 dark:text-white"
                            :class="{
                              'bg-white dark:bg-[#121824] border-gray-300 dark:border-gray-600': !answerStatuses[getCellKey(verb.verb, 'gerund', 0)] && !isHintActive(getCellKey(verb.verb, 'gerund', 0)),
                              'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 !text-emerald-500 font-bold': isHintActive(getCellKey(verb.verb, 'gerund', 0)),
                              'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-800 dark:text-emerald-200 font-bold cursor-pointer': !isHintActive(getCellKey(verb.verb, 'gerund', 0)) && answerStatuses[getCellKey(verb.verb, 'gerund', 0)] === 'correct',
                              'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-800 dark:text-rose-200 font-bold': !isHintActive(getCellKey(verb.verb, 'gerund', 0)) && answerStatuses[getCellKey(verb.verb, 'gerund', 0)] === 'incorrect'
                            }"
                          />
                        </div>
                        <button
                          v-else-if="!isSearching && (isTestMode || !selectedTenses.includes('gerund'))"
                          type="button"
                          @click.stop="handleDashCellClick(getCellKey(verb.verb, 'gerund', 0), verb.gerund, { verb: verb.verb, tenseKey: 'gerund', tenseLabel: 'Part. prés.' })"
                          class="px-1.5 py-0.5 rounded-md text-[11px] font-mono font-bold select-none min-w-[54px] h-[24px] inline-flex items-center justify-center text-center cursor-pointer bg-gray-100/90 dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700/80"
                          :class="isVerbPeeking(verb.verb)
                            ? (peekFading ? 'text-amber-500 dark:text-amber-400 italic opacity-0' : 'text-amber-500 dark:text-amber-400 italic opacity-100')
                            : isMobileCellRevealed(getCellKey(verb.verb, 'gerund', 0))
                              ? 'text-gray-900 dark:text-white opacity-100'
                              : 'text-gray-400 dark:text-gray-500 hover:bg-gray-200/60 dark:hover:bg-gray-700/60 opacity-100'"
                        >
                          {{ (isVerbPeeking(verb.verb) || isMobileCellRevealed(getCellKey(verb.verb, 'gerund', 0))) ? verb.gerund : '---' }}
                        </button>
                        <span
                          v-else
                          @click.stop="openGoogleExamples(verb.gerund, { verb: verb.verb, tenseKey: 'gerund', tenseLabel: 'Part. prés.' })"
                          class="px-1.5 pt-[2px] pb-[2px] rounded-md text-[11px] font-bold border min-w-[54px] text-center cursor-pointer"
                          :class="[getSearchCellClass(verb.gerund), getIrregularCellHighlightClass(verb, 'gerund')]"
                          v-html="highlightText(verb.gerund)"
                        >
                        </span>
                      </div>

                      <!-- PAR inline -->
                      <div class="inline-flex items-center gap-1">
                        <span
                          class="font-mono text-[10px] uppercase font-bold translate-y-[1px] inline-block"
                          :class="isTestMode && activeFocusedVerb === verb.verb && activeFocusedTenseKey === 'pastParticiple'
                            ? 'text-[#333388] dark:text-[#818cf8]'
                            : 'text-gray-600 dark:text-gray-400'"
                        >
                          PAR
                        </span>
                        <span
                          v-if="isPageLoading"
                          class="inline-block h-[22px] w-[54px] rounded-md bg-gray-200/80 dark:bg-gray-700/60 animate-pulse"
                        ></span>
                        <div v-else-if="!isSearching && isTestMode && selectedTenses.includes('pastParticiple')" class="relative inline-flex items-center h-[24px] text-center align-middle">
                          <span
                            v-if="isCellPeeking(`input-${verb.verb}-pastParticiple`, verb.verb)"
                            @click.stop="openGoogleExamples(verb.pastParticiple, { verb: verb.verb, tenseKey: 'pastParticiple', tenseLabel: 'Part. passé' })"
                            class="w-24 h-[24px] px-1.5 py-0.5 text-[11px] border border-transparent font-mono font-bold select-none text-center inline-flex items-center justify-center cursor-pointer text-amber-500 dark:text-amber-400 italic"
                          >
                            {{ verb.pastParticiple }}
                          </span>
                          <input
                            v-else
                            v-show="!isCellPeeking(`input-${verb.verb}-pastParticiple`, verb.verb)"
                            :id="`input-${verb.verb}-pastParticiple`"
                            type="text"
                            v-model="userAnswers[getCellKey(verb.verb, 'pastParticiple', 0)]"
                            @input="handleInput(getCellKey(verb.verb, 'pastParticiple', 0))"
                            @keydown="handleKeyDown(verbIdx, 'pastParticiple', 3, verb, $event)"
                            @blur="handleBlur(verb, 'pastParticiple', 0, $event)"
                            @focus="handleCellFocus"
                            @click="handleCellClick($event, verb.pastParticiple, answerStatuses[getCellKey(verb.verb, 'pastParticiple', 0)] === 'correct', { verb: verb.verb, tenseKey: 'pastParticiple', tenseLabel: 'Part. passé' })"
                            class="w-24 h-[24px] px-1.5 py-0.5 text-xs text-center rounded-md border font-medium focus:outline-none focus:ring-2 focus:ring-white focus:border-white transition-all text-gray-900 dark:text-white"
                            :class="{
                              'bg-white dark:bg-[#121824] border-gray-300 dark:border-gray-600': !answerStatuses[getCellKey(verb.verb, 'pastParticiple', 0)] && !isHintActive(getCellKey(verb.verb, 'pastParticiple', 0)),
                              'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 !text-emerald-500 font-bold': isHintActive(getCellKey(verb.verb, 'pastParticiple', 0)),
                              'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-800 dark:text-emerald-200 font-bold cursor-pointer': !isHintActive(getCellKey(verb.verb, 'pastParticiple', 0)) && answerStatuses[getCellKey(verb.verb, 'pastParticiple', 0)] === 'correct',
                              'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-800 dark:text-rose-200 font-bold': !isHintActive(getCellKey(verb.verb, 'pastParticiple', 0)) && answerStatuses[getCellKey(verb.verb, 'pastParticiple', 0)] === 'incorrect'
                            }"
                          />
                        </div>
                        <button
                          v-else-if="!isSearching && (isTestMode || !selectedTenses.includes('pastParticiple'))"
                          type="button"
                          @click.stop="handleDashCellClick(getCellKey(verb.verb, 'pastParticiple', 0), verb.pastParticiple, { verb: verb.verb, tenseKey: 'pastParticiple', tenseLabel: 'Part. passé' })"
                          class="px-1.5 py-0.5 rounded-md text-[11px] font-mono font-bold select-none min-w-[54px] h-[24px] inline-flex items-center justify-center text-center cursor-pointer bg-gray-100/90 dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700/80"
                          :class="isVerbPeeking(verb.verb)
                            ? (peekFading ? 'text-amber-500 dark:text-amber-400 italic opacity-0' : 'text-amber-500 dark:text-amber-400 italic opacity-100')
                            : isMobileCellRevealed(getCellKey(verb.verb, 'pastParticiple', 0))
                              ? 'text-gray-900 dark:text-white opacity-100'
                              : 'text-gray-400 dark:text-gray-500 hover:bg-gray-200/60 dark:hover:bg-gray-700/60 opacity-100'"
                        >
                          {{ (isVerbPeeking(verb.verb) || isMobileCellRevealed(getCellKey(verb.verb, 'pastParticiple', 0))) ? verb.pastParticiple : '---' }}
                        </button>
                        <span
                          v-else
                          @click.stop="openGoogleExamples(verb.pastParticiple, { verb: verb.verb, tenseKey: 'pastParticiple', tenseLabel: 'Part. passé' })"
                          class="px-1.5 pt-[2px] pb-[2px] rounded-md text-[11px] font-bold border min-w-[54px] text-center cursor-pointer"
                          :class="[getSearchCellClass(verb.pastParticiple), getIrregularCellHighlightClass(verb, 'pastParticiple')]"
                          v-html="highlightText(verb.pastParticiple)"
                        >
                        </span>
                      </div>
                    </div>
                  </th>
                  <th
                    v-for="p in getDisplayedPronounsForVerb(verb.verb)"
                    :key="p.idx"
                    class="py-2 px-2 text-center align-middle"
                    :class="[
                      isMobile ? 'w-[58%]' : 'w-[58%] sm:w-[calc((100%-18rem)/6)]' + (p.idx === 2 ? ' border-r border-dotted border-gray-300 dark:border-gray-600' : ''),
                      p.idx !== getVerbMobilePronounIdx(verb.verb) ? 'hidden sm:table-cell' : ''
                    ]"
                  >
                    <span
                      v-if="isPageLoading"
                      class="inline-block h-3.5 w-10 rounded bg-gray-200/80 dark:bg-gray-700/60 animate-pulse align-middle"
                    ></span>
                    <span
                      v-else
                      class="font-mono text-[11px] uppercase font-bold inline-block"
                      :class="isTestMode && activeFocusedVerb === verb.verb && activeFocusedPronounIdx === p.idx
                        ? 'text-[#333388] dark:text-[#818cf8]'
                        : 'text-gray-600 dark:text-gray-400'"
                    >
                      {{ p.label }}
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(tense, tenseIdx) in getStudyRowsForVerb(verb)"
                  :key="tense.key"
                  class="group transition-colors"
                  :class="getRowGroupBgClass(tense.key)"
                >
                  <!-- Tense Name Left Column -->
                  <td
                    class="py-2.5 px-3 sm:px-4 font-mono text-[10px] sm:text-[11px] uppercase font-bold w-[42%] sm:w-72 transition-colors"
                    :class="[
                      getRowBorderClass(tense.key, tenseIdx),
                      !isRowTinted(tense.key) ? 'bg-gray-50/30 dark:bg-[#151d2c]/30 group-hover:bg-transparent dark:group-hover:bg-transparent' : '',
                      isPastOrFutureStudyView
                        ? 'whitespace-normal sm:whitespace-nowrap leading-tight'
                        : 'whitespace-nowrap',
                      isTestMode && activeFocusedVerb === verb.verb && activeFocusedTenseKey === tense.key
                        ? 'text-[#333388] dark:text-[#818cf8]'
                        : 'text-gray-600 dark:text-gray-400'
                    ]"
                  >
                    {{ tense.label }}
                  </td>

                  <!-- Pronoun Column(s) -->
                  <td
                    v-for="p in getDisplayedPronounsForVerb(verb.verb)"
                    :key="p.idx"
                    class="py-2 px-1 sm:px-1.5 text-center"
                    :class="[
                      getRowBorderClass(tense.key, tenseIdx),
                      isMobile ? 'w-[58%]' : 'w-[58%] sm:w-[calc((100%-18rem)/6)]',
                      p.idx !== getVerbMobilePronounIdx(verb.verb) ? 'hidden sm:table-cell' : '',
                      isMobile && mobileSwipeDir ? 'animate-mobile-swipe-fade' : '',
                      { 'border-r border-dotted border-gray-300 dark:border-gray-600': !isMobile && p.idx === 2 }
                    ]"
                  >
                    <!-- Skeleton placeholder during initial load -->
                    <span
                      v-if="isPageLoading"
                      class="inline-block h-[22px] sm:h-[26px] w-[58px] sm:w-[90px] rounded-md sm:rounded-xl bg-gray-200/80 dark:bg-gray-700/60 animate-pulse align-middle"
                    ></span>

                    <!-- Defective/Unavailable Form ('-' or '*') Displays 'n/a' in low opacity in all modes -->
                    <span
                      v-else-if="tense.forms[p.idx] === '-' || tense.forms[p.idx] === '*'"
                      class="inline-flex items-center justify-center w-full leading-tight border border-transparent text-xs font-mono select-none text-gray-400 dark:text-gray-500 opacity-35"
                      :class="(isTestMode && !isSearching) ? 'h-[26px] py-0.5 align-middle' : 'min-h-[28px] px-1.5 py-1 sm:px-2 sm:py-1.5'"
                    >
                      n/a
                    </span>

                    <!-- Testing Input Mode -->
                    <div
                      v-else-if="isCellTested(tense.key, p.idx)"
                      class="relative inline-block w-full text-center align-middle"
                      :class="isCompoundTense(tense.key) ? 'min-h-[28px]' : 'max-w-[130px] h-[26px]'"
                    >
                      <span
                        v-if="isCellPeeking(`input-${verb.verb}-${tense.key}-${p.idx}`, verb.verb)"
                        @click.stop="openGoogleExamples(((verb as any)[tense.key] || [])[p.idx], { verb: verb.verb, tenseKey: tense.key, tenseLabel: tense.label, pronounLabel: p.label })"
                        class="w-full min-h-[26px] py-1 text-xs leading-tight border border-transparent font-medium select-none font-mono inline-flex items-center justify-center cursor-pointer text-amber-500 dark:text-amber-400 italic"
                        :class="isCompoundTense(tense.key) ? 'px-1' : 'px-2'"
                      >
                        {{ ((verb as any)[tense.key] || [])[p.idx] || '—' }}
                      </span>
                      <!-- Mobile: click verb cell to reveal -->
                      <template v-else-if="isMobile">
                        <button
                          v-if="!isMobileCellRevealed(getCellKey(verb.verb, tense.key, p.idx))"
                          type="button"
                          @click.stop="revealMobileCell(getCellKey(verb.verb, tense.key, p.idx))"
                          class="w-full min-h-[26px] px-2 py-0.5 text-xs leading-tight font-mono font-bold rounded-lg border border-dashed border-[#333388] dark:border-[#818cf8] cursor-pointer select-none active:scale-95"
                          :class="userAnswers[getCellKey(verb.verb, tense.key, p.idx)]
                            ? (isHintActive(getCellKey(verb.verb, tense.key, p.idx)) ? 'text-emerald-500 dark:text-emerald-400' : 'text-gray-900 dark:text-white')
                            : 'text-gray-400 dark:text-gray-500 hover:text-[#333388]'"
                        >
                          {{ userAnswers[getCellKey(verb.verb, tense.key, p.idx)] || '???' }}
                        </button>
                        <button
                          v-else
                          type="button"
                          @click.stop="openGoogleExamples(((verb as any)[tense.key] || [])[p.idx], { verb: verb.verb, tenseKey: tense.key, tenseLabel: tense.label, pronounLabel: p.label })"
                          class="w-full min-h-[26px] px-2 py-1 text-xs leading-tight font-bold rounded-lg bg-gray-100/90 dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700/80 text-gray-900 dark:text-white inline-flex items-center justify-center font-mono cursor-pointer hover:bg-gray-200/80 dark:hover:bg-gray-700/80 transition-colors"
                          :class="getIrregularCellHighlightClass(verb, tense.key, p.idx)"
                          title="Click for 3 example sentences"
                        >
                          {{ (((verb as any)[tense.key] || [])[p.idx] || '—').split('/')[0].trim() }}
                        </button>
                      </template>
                      <!-- Desktop: standard text input -->
                      <input
                        v-else
                        v-show="!isCellPeeking(`input-${verb.verb}-${tense.key}-${p.idx}`, verb.verb)"
                        :id="`input-${verb.verb}-${tense.key}-${p.idx}`"
                        type="text"
                        v-model="userAnswers[getCellKey(verb.verb, tense.key, p.idx)]"
                        @input="handleInput(getCellKey(verb.verb, tense.key, p.idx))"
                        @keydown="handleKeyDown(verbIdx, tenseIdx, p.idx, verb, $event)"
                        @blur="handleBlur(verb, tense.key, p.idx, $event)"
                        @focus="handleCellFocus"
                        @click="handleCellClick($event, ((verb as any)[tense.key] || [])[p.idx], answerStatuses[getCellKey(verb.verb, tense.key, p.idx)] === 'correct', { verb: verb.verb, tenseKey: tense.key, tenseLabel: tense.label, pronounLabel: p.label })"
                        class="w-full text-xs text-center rounded-lg border font-medium focus:outline-none focus:ring-2 focus:ring-white focus:border-white transition-all text-gray-900 dark:text-white"
                        :class="[
                          isCompoundTense(tense.key) ? 'h-[28px] px-1.5 py-1' : 'h-[26px] px-2 py-1',
                          {
                            'bg-white dark:bg-[#121824] border-gray-300 dark:border-gray-600': !answerStatuses[getCellKey(verb.verb, tense.key, p.idx)] && !isHintActive(getCellKey(verb.verb, tense.key, p.idx)),
                            'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 !text-emerald-500 font-bold': isHintActive(getCellKey(verb.verb, tense.key, p.idx)),
                            'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-800 dark:text-emerald-200 font-bold cursor-pointer': !isHintActive(getCellKey(verb.verb, tense.key, p.idx)) && answerStatuses[getCellKey(verb.verb, tense.key, p.idx)] === 'correct',
                            'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-800 dark:text-rose-200 font-bold': !isHintActive(getCellKey(verb.verb, tense.key, p.idx)) && answerStatuses[getCellKey(verb.verb, tense.key, p.idx)] === 'incorrect'
                          }
                        ]"
                      />
                    </div>

                    <!-- Untested / Hidden Cell ('---' in outline pill) -->
                    <button
                      v-else-if="isCellHidden(tense.key, p.idx)"
                      type="button"
                      @click.stop="handleDashCellClick(getCellKey(verb.verb, tense.key, p.idx), ((verb as any)[tense.key] || [])[p.idx], { verb: verb.verb, tenseKey: tense.key, tenseLabel: tense.label, pronounLabel: p.label })"
                      class="w-full text-xs leading-tight rounded-lg font-bold select-none font-mono inline-flex items-center justify-center cursor-pointer bg-gray-100/90 dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700/80"
                      :class="[
                        isCompoundTense(tense.key) ? 'min-h-[28px] px-1.5 py-1' : 'max-w-[130px] h-[26px] px-2.5 py-0.5',
                        isVerbPeeking(verb.verb)
                          ? 'text-amber-500 dark:text-amber-400 italic'
                          : isMobileCellRevealed(getCellKey(verb.verb, tense.key, p.idx))
                            ? ['text-gray-900 dark:text-white', getIrregularCellHighlightClass(verb, tense.key, p.idx)]
                            : 'text-gray-400 dark:text-gray-500 hover:bg-gray-200/80 dark:hover:bg-gray-700/80'
                      ]"
                    >
                      {{ (isVerbPeeking(verb.verb) || isMobileCellRevealed(getCellKey(verb.verb, tense.key, p.idx))) ? ((((verb as any)[tense.key] || [])[p.idx] || '—').split('/')[0].trim()) : '---' }}
                    </button>

                    <!-- Standard Static Conjugation Mode -->
                    <span
                      v-else
                      @click.stop="openGoogleExamples(tense.forms[p.idx], { verb: verb.verb, tenseKey: tense.key, tenseLabel: tense.label, pronounLabel: p.label })"
                      class="inline-flex items-center justify-center w-full min-h-[28px] px-1.5 pt-[3px] pb-[5px] sm:px-2 sm:pt-[5px] sm:pb-[7px] leading-tight rounded-md sm:rounded-xl text-[11px] sm:text-xs font-bold border text-center cursor-pointer"
                      :class="[getSearchCellClass(tense.forms[p.idx]), getIrregularCellHighlightClass(verb, tense.key, p.idx)]"
                      v-html="highlightText(tense.forms[p.idx] || '—')"
                    >
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- External Links Footer -->
        <div class="px-3 sm:px-5 py-2 border-t border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-[#151d2c]/60 flex items-center flex-wrap gap-3 text-xs">
          <span class="font-mono uppercase text-[10px] font-bold tracking-wider text-gray-500 dark:text-gray-400 select-none">Links:</span>
          <a
            :href="`https://conjugator.reverso.net/conjugation-french-verb-${encodeURIComponent(verb.verb)}.html`"
            target="_blank"
            rel="noopener noreferrer"
            @click.stop
            class="font-semibold !text-gray-700 dark:!text-gray-200 hover:!text-gray-900 dark:hover:!text-white hover:underline inline-flex items-center gap-1 transition-colors"
          >
            Reverso ↗
          </a>
          <a
            :href="`https://www.lawlessfrench.com/verb-conjugations/${getLawlessVerbSlug(verb.verb)}`"
            target="_blank"
            rel="noopener noreferrer"
            @click.stop
            class="font-semibold !text-gray-700 dark:!text-gray-200 hover:!text-gray-900 dark:hover:!text-white hover:underline inline-flex items-center gap-1 transition-colors"
          >
            Lawless ↗
          </a>
          <a
            href="https://tanguay.info/fv"
            target="_blank"
            rel="noopener noreferrer"
            @click.stop
            class="font-semibold !text-gray-700 dark:!text-gray-200 hover:!text-gray-900 dark:hover:!text-white hover:underline inline-flex items-center gap-1 transition-colors"
          >
            Verb Groups ↗
          </a>
          <button
            v-if="isTestMode"
            type="button"
            @click.stop="resetVerbTestInputs(verb.verb)"
            class="ml-auto px-2 py-0.5 rounded-lg text-[11px] font-bold border border-gray-300 dark:border-gray-600 bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors cursor-pointer"
            title="Reset all test cells for this verb to blank"
          >
            Reset
          </button>
        </div>
      </div>
    </div>

    <!-- Retest Difficult Words Modal -->
    <div
      v-if="showRetestModal"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      @click.self="showRetestModal = false; confirmClearDifficult = false"
    >
      <div class="bg-white dark:bg-[#161f30] border border-gray-200 dark:border-gray-700 rounded-2xl p-5 w-full max-w-2xl max-h-[85vh] shadow-2xl flex flex-col space-y-4">
        <!-- Modal Top Bar -->
        <div class="flex items-center justify-between border-b border-gray-200 dark:border-gray-700 pb-3 shrink-0">
          <div class="flex items-center gap-2">
            <h3 class="text-lg font-black text-gray-900 dark:text-white flex items-center gap-2">
              <AcademicCapIcon class="w-5 h-5 text-[#333388]" />
              <span>Retest Difficult Words</span>
            </h3>
            <span
              v-if="activeDifficultWords.length > 0"
              class="text-xs px-2 py-0.5 rounded-full font-bold bg-[#333388]/20 text-[#333388] dark:text-[#818cf8]"
            >
              {{ activeDifficultWords.length }} to review
            </span>
          </div>

          <div class="flex items-center gap-2">
            <!-- Inline Clear All Confirmation -->
            <div v-if="activeDifficultWords.length > 0" class="flex items-center gap-2">
              <div v-if="!confirmClearDifficult">
                <button
                  type="button"
                  @click="confirmClearDifficult = true"
                  class="text-xs font-semibold text-gray-400 hover:text-red-700 dark:hover:text-red-500 transition-colors cursor-pointer"
                >
                  Clear All
                </button>
              </div>
              <div v-else class="flex items-center gap-2 text-xs bg-red-50 dark:bg-red-950/40 px-2 py-0.5 rounded-lg border border-red-200 dark:border-red-900/50">
                <span class="text-gray-700 dark:text-gray-300 font-medium">Are you sure?</span>
                <button
                  type="button"
                  @click="clearAllDifficultWords(); confirmClearDifficult = false"
                  class="font-bold text-red-800 dark:text-red-600 hover:underline cursor-pointer"
                >
                  Yes, clear
                </button>
                <button
                  type="button"
                  @click="confirmClearDifficult = false"
                  class="text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 ml-1 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>

            <button
              type="button"
              @click="showRetestModal = false; confirmClearDifficult = false"
              class="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 text-sm font-bold cursor-pointer p-1"
            >
              ✕
            </button>
          </div>
        </div>

        <!-- Modal Body Content -->
        <div class="overflow-y-auto space-y-3 flex-1 pr-1">
          <div
            v-if="activeDifficultWords.length === 0"
            class="text-center py-12 space-y-2 text-gray-500 dark:text-gray-400"
          >
            <p class="text-sm font-bold">🎉 No difficult words recorded!</p>
            <p class="text-xs">
              When you enter Test Mode and answer any tense/pronoun incorrectly, it will automatically appear here for focused retesting.
            </p>
          </div>

          <div
            v-else
            v-for="item in activeDifficultWords"
            :key="item.id"
            class="p-3.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50/60 dark:bg-[#121824]/60 flex items-center justify-between gap-3 flex-wrap"
          >
            <!-- Word description: Verb name then pill with e.g. "preterite vosotros" or "gerund" -->
            <div class="space-y-0.5 min-w-[160px]">
              <div class="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <span class="capitalize">{{ item.verb }}</span>
                <span class="text-xs px-2 py-0.5 rounded-full bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 font-mono">
                  {{ formatDifficultWordTag(item) }}
                </span>
              </div>
              <div class="text-xs text-rose-500 dark:text-rose-400 font-semibold">
                ({{ item.errorCount }} {{ item.errorCount === 1 ? 'error' : 'errors' }})
              </div>
            </div>

            <!-- Input & Validation Box -->
            <div class="flex items-center gap-2 min-w-[200px]">
              <input
                type="text"
                v-model="retestAnswers[item.id]"
                @input="handleRetestInput(item.id)"
                @keydown.enter="validateRetestItem(item)"
                @blur="validateRetestItem(item)"
                @focus="handleCellFocus"
                @click="handleCellClick($event, item.correctAnswer, retestStatuses[item.id] === 'correct', { verb: item.verb, tenseKey: item.tenseKey, tenseLabel: item.tenseLabel, pronounLabel: PRONOUNS[item.pronounIdx]?.label })"
                placeholder="Type answer..."
                class="px-3 py-1.5 text-xs rounded-xl border font-medium focus:outline-none focus:ring-2 focus:ring-white focus:border-white w-36 transition-all text-gray-900 dark:text-white"
                :class="{
                  'bg-white dark:bg-[#182030] border-gray-300 dark:border-gray-600': !retestStatuses[item.id],
                  'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-800 dark:text-emerald-200 font-bold': retestStatuses[item.id] === 'correct',
                  'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-800 dark:text-rose-200 font-bold': retestStatuses[item.id] === 'incorrect'
                }"
              />

              <!-- "Mark as learned" button -->
              <button
                type="button"
                @click="markAsLearned(item.id)"
                class="px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer shrink-0 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/40"
                title="Mark as learned and remove from list"
              >
                Mark as learned
              </button>
            </div>
          </div>
        </div>

        <!-- Modal Footer -->
        <div class="pt-3 border-t border-gray-200 dark:border-gray-700 flex justify-end shrink-0">
          <button
            type="button"
            @click="showRetestModal = false; confirmClearDifficult = false"
            class="px-4 py-1.5 text-xs font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-xl transition-colors cursor-pointer border border-gray-300 dark:border-gray-700"
          >
            Close
          </button>
        </div>
      </div>
    </div>

    <!-- Generate Examples Switch -->
    <div class="pt-4 pb-2 flex flex-col items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
      <div class="inline-flex items-center gap-2 flex-wrap justify-center">
        <span class="font-semibold text-gray-700 dark:text-gray-300">Example generation mode:</span>
        <div class="inline-flex items-center rounded-xl bg-gray-100 dark:bg-gray-800 border border-gray-300 dark:border-gray-700 p-0.5">
          <button
            type="button"
            @click="setExampleActionMode('site')"
            class="px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer"
            :class="exampleActionMode === 'site' ? 'bg-white dark:bg-[#182030] text-gray-900 dark:text-white shadow-xs' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'"
          >
            search in new tab at Google
          </button>
          <button
            type="button"
            @click="setExampleActionMode('clipboard')"
            class="px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer"
            :class="exampleActionMode === 'clipboard' ? 'bg-white dark:bg-[#182030] text-gray-900 dark:text-white shadow-xs' : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'"
          >
            copy to clipboard
          </button>
        </div>
        <span v-if="exampleCopiedFeedback" class="text-emerald-500 font-bold">Copied!</span>
      </div>
      <p class="text-[11px] text-gray-400 dark:text-gray-500 text-center max-w-md">
        Purpose of this switch: If Google is temporarily not showing AI generation, switch to copy-clipboard mode and paste into an AI chatbot.
      </p>
    </div>

    <!-- Subtle Desktop Keyboard Shortcuts Note -->
    <div class="hidden sm:flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-400 dark:text-gray-500 px-1 pt-2 select-none">
      <span class="font-semibold text-gray-500 dark:text-gray-400">Shortcuts:</span>
      <span><kbd class="px-1 py-0.5 rounded bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 font-mono text-[10px]">Ctrl+Enter</kbd> peek</span>
      <span><kbd class="px-1 py-0.5 rounded bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 font-mono text-[10px]">Alt+Enter</kbd> examples</span>
      <span><kbd class="px-1 py-0.5 rounded bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 font-mono text-[10px]">Esc</kbd> hint / clear search</span>
      <span><kbd class="px-1 py-0.5 rounded bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 font-mono text-[10px]">Enter</kbd> check answer</span>
      <span><kbd class="px-1 py-0.5 rounded bg-gray-100 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 font-mono text-[10px]">↑ ↓</kbd> move cells</span>
    </div>
  </div>
</template>

<style scoped>
@keyframes verb-zoom-highlight {
  0%, 100% {
    transform: scale(1);
  }
  16.67% {
    transform: scale(1.25);
  }
  33.33% {
    transform: scale(1);
  }
  50% {
    transform: scale(1.25);
  }
  66.67% {
    transform: scale(1);
  }
  83.33% {
    transform: scale(1.25);
  }
}

.animate-verb-zoom {
  display: inline-block;
  animation: verb-zoom-highlight 0.6s ease-in-out both;
  will-change: transform;
  z-index: 30;
  position: relative;
}

@keyframes hint-fade-during-zoom {
  0% {
    opacity: 1;
  }
  15% {
    opacity: 0;
  }
  85% {
    opacity: 0;
  }
  100% {
    opacity: 1;
  }
}

.animate-hint-fade-during-zoom {
  animation: hint-fade-during-zoom 1.4s cubic-bezier(0.2, 0.8, 0.2, 1) both;
}

@keyframes pulse-gentle {
  0% {
    transform: scale(1);
    filter: brightness(1);
  }
  35% {
    transform: scale(1.06);
    filter: brightness(1.22);
  }
  70% {
    transform: scale(1.02);
    filter: brightness(1.1);
  }
  100% {
    transform: scale(1);
    filter: brightness(1);
  }
}

.animate-pulse-gentle {
  animation: pulse-gentle 0.7s cubic-bezier(0.16, 1, 0.3, 1) forwards;
}

@keyframes pulse-bright {
  0%, 100% {
    box-shadow: 0 0 15px rgba(255, 255, 255, 0.58);
  }
  50% {
    box-shadow: 0 0 19px rgba(255, 255, 255, 0.72);
  }
}

.animate-pulse-bright {
  animation: pulse-bright 2s ease-in-out infinite;
}

@keyframes mobile-swipe-fade-in {
  0% {
    opacity: 0.35;
  }
  100% {
    opacity: 1;
  }
}

@keyframes mobile-chevron-flash {
  0% {
    opacity: 1;
    text-shadow: 0 0 6px currentColor;
  }
  100% {
    opacity: 0.45;
    text-shadow: none;
  }
}

.animate-mobile-swipe-fade {
  animation: mobile-swipe-fade-in 200ms ease-out both;
}

.animate-mobile-chevron-flash {
  animation: mobile-chevron-flash 200ms ease-out both;
}
</style>
