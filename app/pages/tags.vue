<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { getLanguageColor } from '~/utils/languageColors'
import type { EditModalFlashcard } from '~/components/FlashcardEditModal.vue'

useHead({
  title: 'LangLearn - Tags',
  meta: [
    { name: 'description', content: 'Browse and test your flashcards grouped by tag.' }
  ]
})

const route = useRoute()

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

interface FlashcardTag {
  tag: {
    id: string
    abbreviation: string
    description?: string | null
  }
}

interface Flashcard {
  id: string
  front: string
  back: string
  frontLanguage: string
  backLanguage: string
  pronunciation?: string | null
  memoryHook?: string | null
  status: string
  rank: number
  nextTestTime?: string | null
  tags?: FlashcardTag[]
}

const STORAGE_KEY = 'langlearn_tags_state'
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

// Filter & Sort switches
const learnedFilter = ref<'show_all' | 'hide_learned'>('hide_learned')
const sortMode = ref<'best_first' | 'untested_first'>('untested_first')
const bucketOrderSnapshot = ref<Record<string, number>>({})

type CardStudyState = 'new' | 'testing' | 'learned'

function getCardStudyState(card: Flashcard): CardStudyState {
  if (card.status === 'LEARNED') return 'learned'
  if (!card.nextTestTime) return 'new'
  return 'testing'
}

function captureBucketSnapshot(cards: Flashcard[] = tagCards.value) {
  const snap: Record<string, number> = {}
  for (const c of cards) {
    const st = getCardStudyState(c)
    snap[c.id] = st === 'new' ? 0 : st === 'testing' ? 1 : 2
  }
  bucketOrderSnapshot.value = snap
}

function setSortMode(mode: 'best_first' | 'untested_first') {
  sortMode.value = mode
  if (mode === 'untested_first') {
    captureBucketSnapshot()
  }
}

const LEARNED_COOLDOWN_MS = 5 * 60 * 1000
const LEARNED_COOLDOWN_STORAGE_KEY = 'langlearn_tags_learned_cooldowns'

// Per-card cooldown expiry timestamp (ms) when flipped in testing mode
const learnedCooldowns = ref<Record<string, number>>({})
const cooldownNowMs = ref<number>(Date.now())
let cooldownInterval: ReturnType<typeof setInterval> | null = null

function loadLearnedCooldowns() {
  if (!import.meta.client) return
  try {
    const raw = localStorage.getItem(LEARNED_COOLDOWN_STORAGE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') {
      const now = Date.now()
      const cleaned: Record<string, number> = {}
      for (const [id, exp] of Object.entries(parsed)) {
        if (typeof exp === 'number' && exp > now) {
          cleaned[id] = exp
        }
      }
      learnedCooldowns.value = cleaned
    }
  } catch {
    // Ignore malformed storage
  }
}

function saveLearnedCooldowns() {
  if (!import.meta.client) return
  try {
    const now = Date.now()
    const pruned: Record<string, number> = {}
    for (const [id, exp] of Object.entries(learnedCooldowns.value)) {
      if (exp > now) pruned[id] = exp
    }
    localStorage.setItem(LEARNED_COOLDOWN_STORAGE_KEY, JSON.stringify(pruned))
  } catch {
    // Ignore storage errors
  }
}

function startLearnedCooldown(cardId: string) {
  const now = Date.now()
  const existing = learnedCooldowns.value[cardId]
  // Only start on first flip; do not reset an already-running countdown
  if (typeof existing === 'number' && existing > now) return
  learnedCooldowns.value = {
    ...learnedCooldowns.value,
    [cardId]: now + LEARNED_COOLDOWN_MS
  }
  cooldownNowMs.value = now
  saveLearnedCooldowns()
}

function getLearnedCooldownRemainingMs(cardId: string): number {
  const exp = learnedCooldowns.value[cardId]
  if (typeof exp !== 'number') return 0
  return Math.max(0, exp - cooldownNowMs.value)
}

function formatCooldownMMSS(ms: number): string {
  const totalSeconds = Math.ceil(ms / 1000)
  const mins = Math.floor(totalSeconds / 60)
  const secs = totalSeconds % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

async function setCardStudyState(card: Flashcard, nextState: CardStudyState) {
  const currentState = getCardStudyState(card)
  if (currentState === nextState) return
  if (nextState === 'learned' && getLearnedCooldownRemainingMs(card.id) > 0) return

  const prevStatus = card.status
  const prevNextTestTime = card.nextTestTime ?? null

  const newStatus = nextState === 'learned' ? 'LEARNED' : 'LEARNING'
  const newNextTestTime = nextState === 'new' ? null : (nextState === 'testing' ? new Date().toISOString() : (card.nextTestTime || new Date().toISOString()))

  // Optimistic update
  card.status = newStatus
  card.nextTestTime = newNextTestTime
  savingCardIds.value = { ...savingCardIds.value, [card.id]: true }

  try {
    const updated = await $fetch<Flashcard>(`/api/flashcards/${card.id}`, {
      method: 'PUT',
      body: {
        status: newStatus,
        nextTestTime: nextState === 'new' ? null : (nextState === 'testing' ? 'now' : undefined),
        source: 'Tags page'
      }
    })
    if (updated) {
      card.status = updated.status
      card.nextTestTime = updated.nextTestTime ?? null
    }
  } catch (err) {
    // Revert on error
    card.status = prevStatus
    card.nextTestTime = prevNextTestTime
    console.error('Failed to update card status on Tags page:', err)
    errorMessage.value = 'Failed to update card status. Reverted.'
  } finally {
    const nextSaving = { ...savingCardIds.value }
    delete nextSaving[card.id]
    savingCardIds.value = nextSaving
  }
}

// Permalink copy feedback
const permalinkCopied = ref(false)
let permalinkCopyTimer: ReturnType<typeof setTimeout> | null = null

// Track cards currently saving rank swap or modal edits
const movingCardIds = ref<Record<string, boolean>>({})
const savingCardIds = ref<Record<string, boolean>>({})
const pulsingCardId = ref<string | null>(null)
let pulseTimer: ReturnType<typeof setTimeout> | null = null

// Shared Edit Modal state
const activeModalCard = ref<Flashcard | null>(null)

// Search filter & mobile action bar state
const searchQuery = ref('')
const isSearchActive = computed(() => searchQuery.value.trim().length > 0)
const openMobileMenuCardId = ref<string | null>(null)

function toggleMobileMenu(cardId: string) {
  openMobileMenuCardId.value = openMobileMenuCardId.value === cardId ? null : cardId
}

const sortedTags = computed(() =>
  tags.value
    .filter(t => (t._count?.flashcards ?? 0) > 0)
    .sort((a, b) => a.abbreviation.localeCompare(b.abbreviation, undefined, { sensitivity: 'base' }))
)

const tagCountRange = computed(() => {
  const counts = sortedTags.value.map(t => t._count?.flashcards ?? 0)
  if (counts.length === 0) return { min: 0, max: 0 }
  return {
    min: Math.min(...counts),
    max: Math.max(...counts)
  }
})

function getTagOpacity(count: number): number {
  const { min, max } = tagCountRange.value
  if (max <= min) return 0.7
  const logMin = Math.log(min + 1)
  const logMax = Math.log(max + 1)
  const ratio = (Math.log(count + 1) - logMin) / (logMax - logMin)
  return Number((0.3 + ratio * 0.65).toFixed(3))
}

function getHighlightedParts(text: string): Array<{ text: string; match: boolean }> {
  const raw = text || ''
  const q = searchQuery.value.trim()
  if (!q || !raw) return [{ text: raw, match: false }]
  const lowerRaw = raw.toLowerCase()
  const lowerQ = q.toLowerCase()
  const parts: Array<{ text: string; match: boolean }> = []
  let cursor = 0
  let idx = lowerRaw.indexOf(lowerQ, cursor)
  while (idx !== -1) {
    if (idx > cursor) {
      parts.push({ text: raw.slice(cursor, idx), match: false })
    }
    parts.push({ text: raw.slice(idx, idx + q.length), match: true })
    cursor = idx + q.length
    idx = lowerRaw.indexOf(lowerQ, cursor)
  }
  if (cursor < raw.length) {
    parts.push({ text: raw.slice(cursor), match: false })
  }
  return parts
}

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
  let list = tagCards.value
  if (selectedLanguageFilter.value) {
    list = list.filter(
      c => (c.backLanguage || '').toLowerCase() === selectedLanguageFilter.value
    )
  }
  if (learnedFilter.value === 'hide_learned') {
    list = list.filter(c => c.status !== 'LEARNED')
  }
  const q = searchQuery.value.trim().toLowerCase()
  if (q) {
    list = list.filter(c => {
      const front = (c.front || '').toLowerCase()
      const back = stripStars(c.back || '').toLowerCase()
      const pron = (c.pronunciation || '').toLowerCase()
      return front.includes(q) || back.includes(q) || pron.includes(q)
    })
  }
  const bucketRank = (c: Flashcard) => {
    const snapped = bucketOrderSnapshot.value[c.id]
    if (snapped !== undefined) return snapped
    const st = getCardStudyState(c)
    if (st === 'new') return 0
    if (st === 'testing') return 1
    return 2
  }
  return [...list].sort((a, b) => {
    if (sortMode.value === 'untested_first') {
      const ba = bucketRank(a)
      const bb = bucketRank(b)
      if (ba !== bb) return ba - bb
    }
    return (b.rank ?? 0) - (a.rank ?? 0)
  })
})

let loadCardsReqId = 0

function persistSelection() {
  if (import.meta.client) {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          tag: selectedTag.value,
          lang: selectedLanguageFilter.value,
          viewMode: viewMode.value
        })
      )
    } catch (err) {
      console.error('Failed to persist tags selection:', err)
    }
  }
}

function syncUrlQuery() {
  if (!import.meta.client) return
  const url = new URL(window.location.href)
  url.searchParams.delete('tag')
  url.searchParams.delete('lang')
  if (selectedTag.value) {
    url.searchParams.set('tag', selectedTag.value)
    if (selectedLanguageFilter.value) {
      url.searchParams.set('lang', selectedLanguageFilter.value)
    }
  }
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
}

async function copyPermalink() {
  if (!import.meta.client) return
  try {
    await navigator.clipboard.writeText(window.location.href)
    permalinkCopied.value = true
    if (permalinkCopyTimer) clearTimeout(permalinkCopyTimer)
    permalinkCopyTimer = setTimeout(() => {
      permalinkCopied.value = false
    }, 2000)
  } catch (err) {
    console.error('Failed to copy permalink:', err)
  }
}

async function fetchTags(silent = false) {
  if (!silent) {
    isLoadingTags.value = true
    errorMessage.value = null
  }
  try {
    const res = await $fetch<TagSummary[]>('/api/tags')
    const serverTags = (res || []).filter(t => (t._count?.flashcards ?? 0) > 0)
    // Preserve optimistic newly-created tags while a card save is still in-flight
    if (Object.keys(savingCardIds.value).length > 0) {
      const serverAbbrs = new Set(serverTags.map(t => t.abbreviation))
      const pendingTempTags = tags.value.filter(
        t => t.id.startsWith('temp-') && !serverAbbrs.has(t.abbreviation)
      )
      tags.value = [...serverTags, ...pendingTempTags]
    } else {
      tags.value = serverTags
    }
  } catch (err) {
    if (!silent) {
      console.error('Failed to load tags:', err)
      errorMessage.value = 'Failed to load tags.'
    }
  } finally {
    if (!silent) {
      isLoadingTags.value = false
    }
  }
}

async function selectTag(abbreviation: string, initialLang: string | null = null) {
  selectedTag.value = abbreviation
  selectedLanguageFilter.value = initialLang ? initialLang.toLowerCase() : null
  revealedIds.value = new Set()
  searchQuery.value = ''
  openMobileMenuCardId.value = null
  persistSelection()
  syncUrlQuery()

  const reqId = ++loadCardsReqId
  isLoadingCards.value = true
  errorMessage.value = null
  try {
    const res = await $fetch<Flashcard[]>(`/api/flashcards?all=true&tag=${encodeURIComponent(abbreviation)}`)
    if (reqId !== loadCardsReqId) return
    tagCards.value = (res || []).filter(c => c.status !== 'DELETED')
    captureBucketSnapshot(tagCards.value)

    // If a language filter was restored/provided but doesn't exist in this tag's cards, clear it
    if (
      selectedLanguageFilter.value &&
      !tagCards.value.some(c => (c.backLanguage || '').toLowerCase() === selectedLanguageFilter.value)
    ) {
      selectedLanguageFilter.value = null
      persistSelection()
      syncUrlQuery()
    }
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
  persistSelection()
  syncUrlQuery()
  fetchTags(true)
}

function toggleLanguageFilter(langCode: string) {
  selectedLanguageFilter.value = selectedLanguageFilter.value === langCode ? null : langCode
  persistSelection()
  syncUrlQuery()
}

function setViewMode(mode: 'show' | 'test') {
  viewMode.value = mode
  revealedIds.value = new Set()
  persistSelection()
}

function isCardRevealed(cardId: string): boolean {
  return isSearchActive.value || viewMode.value === 'show' || revealedIds.value.has(cardId)
}

function toggleReveal(cardId: string) {
  if (isSearchActive.value || viewMode.value !== 'test') return
  if (import.meta.client) {
    const selection = window.getSelection()?.toString().trim()
    if (selection) return
  }
  const next = new Set(revealedIds.value)
  if (next.has(cardId)) {
    next.delete(cardId)
  } else {
    next.add(cardId)
    startLearnedCooldown(cardId)
    const card = tagCards.value.find(c => c.id === cardId)
    if (card && getCardStudyState(card) === 'new') {
      setCardStudyState(card, 'testing')
    }
  }
  revealedIds.value = next
}

function stripStars(text: string): string {
  return (text || '').replace(/\*/g, '')
}

function openEditModal(card: Flashcard) {
  errorMessage.value = null
  activeModalCard.value = card
}

function closeEditModal() {
  activeModalCard.value = null
}

function handleModalCardUpdated(updated: EditModalFlashcard) {
  // Optimistically ensure any newly created tags appear in the tag menu right away
  if (updated.tags && updated.tags.length > 0) {
    const missingTags: TagSummary[] = []
    for (const ft of updated.tags) {
      const abbr = ft.tag?.abbreviation
      if (abbr && !tags.value.some(t => t.abbreviation === abbr)) {
        missingTags.push({
          id: ft.tag.id || `temp-${abbr}`,
          abbreviation: abbr,
          description: ft.tag.description ?? null,
          _count: { flashcards: 1 }
        })
      }
    }
    if (missingTags.length > 0) {
      tags.value = [...tags.value, ...missingTags]
    }
  }

  const idx = tagCards.value.findIndex(c => c.id === updated.id)
  const stillHasCurrentTag =
    !selectedTag.value ||
    !updated.tags ||
    updated.tags.some(t => t.tag.abbreviation === selectedTag.value)

  if (!stillHasCurrentTag) {
    if (idx !== -1) {
      tagCards.value = tagCards.value.filter(c => c.id !== updated.id)
      if (selectedLanguageFilter.value && filteredTagCards.value.length === 0 && tagCards.value.length > 0) {
        selectedLanguageFilter.value = null
        persistSelection()
        syncUrlQuery()
      }
    }
  } else if (idx !== -1) {
    tagCards.value[idx] = { ...tagCards.value[idx]!, ...(updated as Flashcard) }
  } else if (selectedTag.value) {
    // Re-added the current tag while modal stayed open
    tagCards.value = [updated as Flashcard, ...tagCards.value]
  }
}

function handleModalCardParked(parked: EditModalFlashcard) {
  handleModalCardUpdated(parked)
}

function handleModalCardDeleted(cardId: string) {
  tagCards.value = tagCards.value.filter(c => c.id !== cardId)
  if (selectedLanguageFilter.value && filteredTagCards.value.length === 0 && tagCards.value.length > 0) {
    selectedLanguageFilter.value = null
    persistSelection()
    syncUrlQuery()
  }
}

async function handleTagsChanged() {
  await fetchTags(true)
  if (selectedTag.value) {
    const tagStillExists = sortedTags.value.some(t => t.abbreviation === selectedTag.value)
    if (!tagStillExists) {
      activeModalCard.value = null
      clearSelectedTag()
    } else if (selectedLanguageFilter.value && filteredTagCards.value.length === 0) {
      selectedLanguageFilter.value = null
      persistSelection()
      syncUrlQuery()
    }
  }
}

function handleModalCardDeleteReverted(card: EditModalFlashcard) {
  if (!tagCards.value.some(c => c.id === card.id)) {
    tagCards.value = [card as Flashcard, ...tagCards.value]
  }
}

function handleModalSavingChange({ cardId, saving }: { cardId: string; saving: boolean }) {
  if (saving) {
    savingCardIds.value[cardId] = true
  } else {
    delete savingCardIds.value[cardId]
  }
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

  // Trigger a subtle pulse on the moved card
  pulsingCardId.value = null
  if (import.meta.client) {
    requestAnimationFrame(() => {
      pulsingCardId.value = cardA.id
      if (pulseTimer) clearTimeout(pulseTimer)
      pulseTimer = setTimeout(() => {
        pulsingCardId.value = null
      }, 520)
    })
  }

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
  if (!loggedIn.value) {
    isLoadingTags.value = false
    return
  }

  // Restore saved state from URL (takes precedence) or localStorage
  let savedTag: string | null = null
  let savedLang: string | null = null
  let savedMode: 'show' | 'test' = 'show'

  if (import.meta.client) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (typeof parsed.tag === 'string' && parsed.tag.trim()) savedTag = parsed.tag.trim()
        if (typeof parsed.lang === 'string' && parsed.lang.trim()) savedLang = parsed.lang.trim().toLowerCase()
        if (parsed.viewMode === 'test' || parsed.viewMode === 'show') savedMode = parsed.viewMode
      }
    } catch {
      // Ignore malformed storage
    }
  }

  viewMode.value = savedMode
  loadLearnedCooldowns()
  if (import.meta.client) {
    cooldownNowMs.value = Date.now()
    cooldownInterval = setInterval(() => {
      cooldownNowMs.value = Date.now()
    }, 1000)
  }

  const urlTag = typeof route.query.tag === 'string' && route.query.tag.trim() ? route.query.tag.trim() : null
  const urlLang = typeof route.query.lang === 'string' && route.query.lang.trim() ? route.query.lang.trim().toLowerCase() : null

  const initialTag = urlTag || savedTag
  const initialLang = urlTag ? urlLang : savedLang

  await fetchTags()

  if (initialTag) {
    await selectTag(initialTag, initialLang)
  }
})

onBeforeUnmount(() => {
  if (permalinkCopyTimer) clearTimeout(permalinkCopyTimer)
  if (pulseTimer) clearTimeout(pulseTimer)
  if (cooldownInterval) clearInterval(cooldownInterval)
})
</script>

<template>
  <div class="max-w-4xl mx-auto px-0 sm:px-4 py-2 sm:py-6 space-y-2 sm:space-y-5">
    <ClientOnly>
      <div v-if="loggedIn" class="space-y-2 sm:space-y-4">
        <!-- Header -->
        <div
          class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
          :class="selectedTag ? 'hidden sm:flex' : ''"
        >
          <div>
            <h1 class="text-2xl font-bold text-gray-900 dark:text-white">Tags</h1>
            <p class="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Click a tag to view or test all matching phrases.
            </p>
          </div>

          <!-- Desktop upper right controls (visible when a tag is selected): Permalink + Show / Test Switch -->
          <div
            v-if="selectedTag"
            class="flex items-center gap-2 self-start sm:self-auto"
          >
            <button
              type="button"
              @click="copyPermalink"
              class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800/80 border border-transparent hover:border-gray-200 dark:hover:border-gray-700/80 transition-colors cursor-pointer"
              title="Copy permalink to this view"
            >
              <svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M13.19 8.688a4.5 4.5 0 011.242 7.244l-4.5 4.5a4.5 4.5 0 01-6.364-6.364l1.757-1.757m13.35-.622l1.757-1.757a4.5 4.5 0 00-6.364-6.364l-4.5 4.5a4.5 4.5 0 001.242 7.244" />
              </svg>
              <span>{{ permalinkCopied ? 'Copied!' : 'permalink' }}</span>
            </button>

            <div
              class="inline-flex items-center rounded-lg bg-gray-100 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700/80 p-0.5 gap-0.5"
            >
              <button
                type="button"
                @click="setViewMode('show')"
                class="px-3.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer"
                :class="(isSearchActive || viewMode === 'show')
                  ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'"
              >
                Show
              </button>
              <button
                type="button"
                @click="setViewMode('test')"
                class="px-3.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer"
                :class="(!isSearchActive && viewMode === 'test')
                  ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'"
              >
                Test
              </button>
            </div>
          </div>
        </div>

        <!-- Error Banner -->
        <div
          v-if="errorMessage"
          class="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300"
        >
          {{ errorMessage }}
        </div>

        <!-- Mobile Top Header (Line 1): centered #tag (N) | Show/Test | Permalink -->
        <div
          v-if="selectedTag && !isLoadingTags"
          class="flex sm:hidden items-center justify-center flex-wrap gap-2 px-1"
        >
          <button
            type="button"
            @click="clearSelectedTag"
            class="px-2.5 py-1 rounded-xl text-xs font-semibold bg-gray-900 dark:bg-white text-white dark:text-gray-900 border border-gray-900 dark:border-white shadow-xs flex items-center gap-1 cursor-pointer"
            title="Show all tags"
          >
            <span>#{{ selectedTag }}</span>
            <span v-if="selectedTagObj" class="opacity-70 font-mono text-[11px]">({{ selectedTagObj._count?.flashcards ?? tagCards.length }})</span>
          </button>

          <span class="text-gray-300 dark:text-gray-700 select-none text-xs">|</span>

          <div
            class="inline-flex items-center rounded-lg bg-gray-100 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700/80 p-0.5 gap-0.5"
          >
            <button
              type="button"
              @click="setViewMode('show')"
              class="px-2.5 py-0.5 text-xs font-semibold rounded-md transition-colors cursor-pointer"
              :class="(isSearchActive || viewMode === 'show')
                ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'"
            >
              Show
            </button>
            <button
              type="button"
              @click="setViewMode('test')"
              class="px-2.5 py-0.5 text-xs font-semibold rounded-md transition-colors cursor-pointer"
              :class="(!isSearchActive && viewMode === 'test')
                ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'"
            >
              Test
            </button>
          </div>

          <span class="text-gray-300 dark:text-gray-700 select-none text-xs">|</span>

          <button
            type="button"
            @click="copyPermalink"
            class="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800/80 transition-colors cursor-pointer"
            title="Copy permalink to this view"
          >
            <svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M13.19 8.688a4.5 4.5 0 011.242 7.244l-4.5 4.5a4.5 4.5 0 01-6.364-6.364l1.757-1.757m13.35-.622l1.757-1.757a4.5 4.5 0 00-6.364-6.364l-4.5 4.5a4.5 4.5 0 001.242 7.244" />
            </svg>
            <span>{{ permalinkCopied ? 'Copied!' : 'Permalink' }}</span>
          </button>
        </div>

        <!-- Desktop Tag Picker: no outline/box when a tag is selected -->
        <div v-if="selectedTag && !isLoadingTags" class="hidden sm:flex items-center gap-2">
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

        <!-- Full Tag Menu / Loading / Empty (with box) -->
        <div
          v-else
          class="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-3 sm:p-4"
        >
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
              class="px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer flex items-center gap-1.5 bg-gray-50 dark:bg-gray-800/80 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 hover:!opacity-100"
              :style="{ opacity: getTagOpacity(tag._count?.flashcards ?? 0) }"
            >
              <span>#{{ tag.abbreviation }}</span>
              <span class="opacity-70 font-mono text-[11px]">({{ tag._count?.flashcards ?? 0 }})</span>
            </button>
          </div>
        </div>

        <!-- Phrases List for Selected Tag -->
        <div v-if="selectedTag" class="space-y-2 sm:space-y-3">
          <!-- Top Filter & Sort Switches: [show all | hide learned] & [best first | untested first] -->
          <div
            v-if="!isLoadingCards && tagCards.length > 0"
            class="flex flex-wrap items-center justify-center sm:justify-between gap-2 px-1"
          >
            <!-- [ show all | hide learned ] -->
            <div class="inline-flex items-center rounded-lg bg-gray-100 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700/80 p-0.5 gap-0.5">
              <button
                type="button"
                @click="learnedFilter = 'show_all'"
                class="px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer"
                :class="learnedFilter === 'show_all'
                  ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'"
              >
                show all
              </button>
              <button
                type="button"
                @click="learnedFilter = 'hide_learned'"
                class="px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer"
                :class="learnedFilter === 'hide_learned'
                  ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'"
              >
                hide learned
              </button>
            </div>

            <!-- [ best first | untested first ] -->
            <div class="inline-flex items-center rounded-lg bg-gray-100 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700/80 p-0.5 gap-0.5">
              <button
                type="button"
                @click="setSortMode('best_first')"
                class="px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer"
                :class="sortMode === 'best_first'
                  ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'"
              >
                best first
              </button>
              <button
                type="button"
                @click="setSortMode('untested_first')"
                class="px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer"
                :class="sortMode === 'untested_first'
                  ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-xs'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'"
              >
                untested first
              </button>
            </div>
          </div>

          <!-- Search Bar (immediate filtering within displayed phrases) -->
          <div v-if="!isLoadingCards && tagCards.length > 0" class="relative">
            <svg
              class="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              viewBox="0 0 24 24"
            >
              <path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-4.35-4.35M10.5 18a7.5 7.5 0 100-15 7.5 7.5 0 000 15z" />
            </svg>
            <input
              v-model="searchQuery"
              type="text"
              placeholder="Search phrases..."
              class="w-full pl-9 pr-12 py-1.5 sm:py-2 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-xs sm:text-sm text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-hidden focus:border-gray-400 dark:focus:border-gray-600 transition-colors"
            />
            <button
              v-if="isSearchActive"
              type="button"
              @click="searchQuery = ''"
              class="absolute right-1 top-1 bottom-1 px-2.5 flex items-center justify-center rounded-lg bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white transition-colors cursor-pointer"
              title="Clear search"
              aria-label="Clear search"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <!-- Subtle Language Filter Menu (only shown if >1 languages have cards in this tag) -->
          <div
            v-if="!isLoadingCards && tagLanguages.length > 1"
            class="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 px-1"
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

          <!-- Empty Tag / No Search Matches -->
          <div
            v-else-if="filteredTagCards.length === 0"
            class="p-6 sm:p-8 text-center bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl text-xs sm:text-sm text-gray-500 dark:text-gray-400"
          >
            <span v-if="isSearchActive">No phrases matching "{{ searchQuery.trim() }}" in #{{ selectedTag }}.</span>
            <span v-else>No active phrases found for #{{ selectedTag }}.</span>
          </div>

          <!-- Phrase Rows -->
          <div v-else class="space-y-1 sm:space-y-2">
            <div
              v-for="(card, index) in filteredTagCards"
              :key="card.id"
              class="space-y-1 sm:space-y-0"
            >
              <div class="flex items-center gap-0.5 sm:gap-1.5">
                <!-- Card Panel with Straight Vertical Language Bar & Dark Language Background -->
                <div
                  @click="toggleReveal(card.id)"
                  class="flex-1 min-w-0 flex items-stretch overflow-hidden rounded-r-md sm:rounded-r-xl rounded-l-none border border-l-0 border-white/10"
                  :class="[
                    pulsingCardId === card.id ? 'tag-card-moved-pulse' : '',
                    !isSearchActive && viewMode === 'test' ? 'cursor-pointer' : ''
                  ]"
                  :style="{
                    backgroundColor: `color-mix(in srgb, ${getLanguageColor(card.backLanguage)} 18%, #111827)`
                  }"
                >
                  <!-- Straight Vertical Language Color Bar -->
                  <div
                    class="w-1 sm:w-1.5 shrink-0 self-stretch"
                    :style="{ backgroundColor: getLanguageColor(card.backLanguage) }"
                  />

                  <!-- Source (Left/Top) & Target (Right/Bottom) -->
                  <div class="flex-1 min-w-0 px-2 py-1 sm:px-3.5 sm:py-2.5 grid grid-cols-1 sm:grid-cols-2 gap-0 sm:gap-4 items-center select-text">
                    <div class="text-xs sm:text-sm text-gray-300/75 italic leading-snug break-words flex items-center gap-1.5">
                      <span><template v-for="(part, pIdx) in getHighlightedParts(card.front)" :key="pIdx"><span v-if="part.match" class="bg-white/20 rounded-[2px]">{{ part.text }}</span><template v-else>{{ part.text }}</template></template></span>
                      <span
                        v-if="movingCardIds[card.id] || savingCardIds[card.id]"
                        class="w-3 h-3 border-2 border-white/50 border-t-transparent rounded-full animate-spin shrink-0 not-italic"
                        title="Saving..."
                      ></span>
                    </div>

                    <div class="text-xs sm:text-sm text-white font-normal leading-snug break-words flex items-center justify-between gap-5 sm:gap-7">
                      <div class="min-w-0 pr-1 sm:pr-2">
                        <span
                          v-if="!isCardRevealed(card.id)"
                          class="inline-block relative select-none"
                          aria-hidden="true"
                        ><span class="invisible">X</span><span class="absolute left-0 top-1/2 -translate-y-1/2 h-3.5 sm:h-4 w-32 sm:w-44 rounded bg-white/15" /></span>
                        <span v-else><template v-for="(part, pIdx) in getHighlightedParts(stripStars(card.back))" :key="pIdx"><span v-if="part.match" class="bg-white/20 rounded-[2px]">{{ part.text }}</span><template v-else>{{ part.text }}</template></template></span>
                        <div
                          v-if="card.pronunciation && card.pronunciation.trim() && isCardRevealed(card.id)"
                          class="text-yellow-400 text-[11px] sm:text-xs mt-0.5 font-mono"
                        >[<template v-for="(part, pIdx) in getHighlightedParts(card.pronunciation)" :key="pIdx"><span v-if="part.match" class="bg-white/20 rounded-[2px]">{{ part.text }}</span><template v-else>{{ part.text }}</template></template>]</div>
                      </div>

                      <!-- 3-part status switch [new | testing | learned] -->
                      <div
                        class="inline-flex items-center rounded-md bg-black/30 border border-white/10 p-0.5 text-[10px] font-semibold shrink-0"
                        @click.stop
                      >
                        <button
                          type="button"
                          @click="setCardStudyState(card, 'new')"
                          class="px-1.5 py-0.5 rounded transition-colors cursor-pointer"
                          :class="getCardStudyState(card) === 'new' ? 'bg-white/25 text-white' : 'text-gray-400 hover:text-gray-200'"
                        >
                          new
                        </button>
                        <button
                          type="button"
                          @click="setCardStudyState(card, 'testing')"
                          class="px-1.5 py-0.5 rounded transition-colors cursor-pointer"
                          :class="getCardStudyState(card) === 'testing' ? 'bg-amber-500/30 text-amber-200' : 'text-gray-400 hover:text-gray-200'"
                        >
                          testing
                        </button>
                        <button
                          type="button"
                          :disabled="getLearnedCooldownRemainingMs(card.id) > 0 && getCardStudyState(card) !== 'learned'"
                          @click="setCardStudyState(card, 'learned')"
                          class="relative px-1.5 py-0.5 rounded transition-colors"
                          :class="[
                            getCardStudyState(card) === 'learned' ? 'bg-emerald-500/30 text-emerald-200 cursor-pointer' :
                            getLearnedCooldownRemainingMs(card.id) > 0 ? 'text-gray-500 cursor-not-allowed' :
                            'text-gray-400 hover:text-gray-200 cursor-pointer'
                          ]"
                          :title="getLearnedCooldownRemainingMs(card.id) > 0 ? `Available in ${formatCooldownMMSS(getLearnedCooldownRemainingMs(card.id))}` : 'Mark as learned'"
                        >
                          <span :class="getLearnedCooldownRemainingMs(card.id) > 0 && getCardStudyState(card) !== 'learned' ? 'opacity-30' : ''">learned</span>
                          <span
                            v-if="getLearnedCooldownRemainingMs(card.id) > 0 && getCardStudyState(card) !== 'learned'"
                            class="absolute inset-0 flex items-center justify-center font-mono text-[9px] font-bold text-amber-300 tabular-nums pointer-events-none"
                          >
                            {{ formatCooldownMMSS(getLearnedCooldownRemainingMs(card.id)) }}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <!-- Mobile Vertical "..." Button -->
                <button
                  type="button"
                  @click="toggleMobileMenu(card.id)"
                  class="sm:hidden shrink-0 w-6 h-7 flex items-center justify-center rounded text-gray-400 hover:text-white active:bg-white/10 transition-colors cursor-pointer"
                  :class="openMobileMenuCardId === card.id ? 'text-white bg-white/10' : ''"
                  title="Actions"
                  aria-label="Row actions"
                >
                  <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                    <circle cx="12" cy="5" r="1.75" />
                    <circle cx="12" cy="12" r="1.75" />
                    <circle cx="12" cy="19" r="1.75" />
                  </svg>
                </button>

                <!-- Desktop Reorder Up / Down Solid Triangles -->
                <div class="hidden sm:flex flex-col items-center justify-center shrink-0">
                  <button
                    type="button"
                    @click="moveCard(index, 'up')"
                    :disabled="isSearchActive || index === 0 || Boolean(movingCardIds[card.id])"
                    class="w-7 h-6 flex items-center justify-center rounded-md bg-transparent border-0 text-gray-400 hover:text-white hover:bg-white/10 cursor-pointer disabled:opacity-20 disabled:hover:bg-transparent disabled:cursor-not-allowed transition-colors"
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
                    :disabled="isSearchActive || index === filteredTagCards.length - 1 || Boolean(movingCardIds[card.id])"
                    class="w-7 h-6 flex items-center justify-center rounded-md bg-transparent border-0 text-gray-400 hover:text-white hover:bg-white/10 cursor-pointer disabled:opacity-20 disabled:hover:bg-transparent disabled:cursor-not-allowed transition-colors"
                    title="Move down"
                    aria-label="Move card down"
                  >
                    <svg class="w-3 h-3" viewBox="0 0 12 10" fill="currentColor">
                      <polygon points="1,1 11,1 6,9" />
                    </svg>
                  </button>
                </div>

                <!-- Desktop Edit Icon Button (outermost right) -->
                <button
                  type="button"
                  @click="openEditModal(card)"
                  class="hidden sm:inline-flex shrink-0 p-2 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  title="Edit flashcard"
                  aria-label="Edit flashcard"
                >
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                  </svg>
                </button>
              </div>

              <!-- Mobile Inline Action Bar (Move Up / Move Down / Edit) -->
              <div
                v-if="openMobileMenuCardId === card.id"
                class="sm:hidden flex items-center justify-end gap-1.5 px-2 py-1 rounded-md bg-gray-900/90 border border-white/10"
              >
                <button
                  type="button"
                  @click="moveCard(index, 'up')"
                  :disabled="isSearchActive || index === 0 || Boolean(movingCardIds[card.id])"
                  class="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold text-gray-200 bg-white/5 hover:bg-white/15 disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer"
                >
                  <svg class="w-2.5 h-2.5" viewBox="0 0 12 10" fill="currentColor">
                    <polygon points="6,1 11,9 1,9" />
                  </svg>
                  <span>Up</span>
                </button>
                <button
                  type="button"
                  @click="moveCard(index, 'down')"
                  :disabled="isSearchActive || index === filteredTagCards.length - 1 || Boolean(movingCardIds[card.id])"
                  class="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold text-gray-200 bg-white/5 hover:bg-white/15 disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer"
                >
                  <svg class="w-2.5 h-2.5" viewBox="0 0 12 10" fill="currentColor">
                    <polygon points="1,1 11,1 6,9" />
                  </svg>
                  <span>Down</span>
                </button>
                <button
                  type="button"
                  @click="openMobileMenuCardId = null; openEditModal(card)"
                  class="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold text-white bg-white/10 hover:bg-white/20 cursor-pointer"
                >
                  <svg class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                  </svg>
                  <span>Edit</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <WelcomeScreen v-else />

      <!-- Shared Flashcard Edit Modal -->
      <FlashcardEditModal
        :card="activeModalCard"
        :all-tags="tags"
        @close="closeEditModal"
        @card-updated="handleModalCardUpdated"
        @card-parked="handleModalCardParked"
        @card-deleted="handleModalCardDeleted"
        @card-delete-reverted="handleModalCardDeleteReverted"
        @tags-changed="handleTagsChanged"
        @saving-change="handleModalSavingChange"
        @error="(msg) => { errorMessage = msg }"
      />
    </ClientOnly>
  </div>
</template>

<style scoped>
@keyframes tagCardMovedPulse {
  0% {
    box-shadow: 0 0 0 0 rgba(255, 255, 255, 0.35);
    filter: brightness(1.32);
  }
  100% {
    box-shadow: 0 0 0 6px rgba(255, 255, 255, 0);
    filter: brightness(1);
  }
}

.tag-card-moved-pulse {
  animation: tagCardMovedPulse 500ms ease-out;
}
</style>
