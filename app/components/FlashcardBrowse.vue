<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { languageColors, getLanguageColor } from '~/utils/languageColors'

interface Tag {
  id: string
  abbreviation: string
  description?: string
  _count?: { flashcards: number }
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

const props = defineProps<{
  searchQuery: string
  selectedLanguage: string
  selectedStrategy: string
  selectedTag: string | null
  allTags: Tag[]
}>()

const emit = defineEmits<{
  (e: 'card-updated', card: Flashcard): void
  (e: 'card-deleted', cardId: string): void
  (e: 'tags-changed'): void
}>()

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

const cards = ref<Flashcard[]>([])
const isLoading = ref(true)
const errorMessage = ref<string | null>(null)
const displayLimit = ref(100)

// Track per-card in-flight API spinners
const savingCardIds = ref<Record<string, boolean>>({})
const deletingCardIds = ref<Record<string, boolean>>({})

// Modal state (preserves scroll position in the list)
const activeModalCardId = ref<string | null>(null)
const isModalEditing = ref(false)
const isSavingModalEdit = ref(false)
const modalEditFront = ref('')
const modalEditBack = ref('')
const modalEditPronunciation = ref('')
const modalEditMemoryHook = ref('')
const modalSliderValue = ref(2.5)
const modalIsAddingTag = ref(false)
const modalNewTagValue = ref('')
const modalSavingFields = ref<Record<string, boolean>>({})
const modalActionNote = ref<string | null>(null)
const localAllTags = ref<Tag[]>([...props.allTags])

let modalActionNoteTimer: ReturnType<typeof setTimeout> | null = null
let modalRankDebounceTimer: ReturnType<typeof setTimeout> | null = null
let modalTagsDebounceTimer: ReturnType<typeof setTimeout> | null = null
let modalTagReqSeq = 0
let fetchSeq = 0
let searchTimer: ReturnType<typeof setTimeout> | null = null

watch(
  () => props.allTags,
  (next) => {
    localAllTags.value = [...(next || [])]
  },
  { deep: true }
)

const activeModalCard = computed<Flashcard | null>(() => {
  if (!activeModalCardId.value) return null
  return cards.value.find(c => c.id === activeModalCardId.value) ?? null
})

async function fetchCards() {
  const reqId = ++fetchSeq
  isLoading.value = true
  errorMessage.value = null
  try {
    const params = new URLSearchParams({ all: 'true' })
    if (props.selectedLanguage && props.selectedLanguage !== 'all') {
      params.set('language', props.selectedLanguage)
    }
    if (props.selectedTag) {
      params.set('tag', props.selectedTag)
    } else if (props.selectedStrategy) {
      params.set('strategy', props.selectedStrategy)
    }
    const q = props.searchQuery.trim()
    if (q) {
      params.set('q', q)
    }

    const res = await $fetch<Flashcard[]>(`/api/flashcards?${params.toString()}`)
    if (reqId !== fetchSeq) return
    cards.value = (res || []).filter(c => c.status !== 'DELETED')
    displayLimit.value = 100
  } catch (err) {
    if (reqId === fetchSeq) {
      console.error('Failed to load flashcards for manage:', err)
      errorMessage.value = 'Failed to load flashcards.'
    }
  } finally {
    if (reqId === fetchSeq) {
      isLoading.value = false
    }
  }
}

const visibleCards = computed(() => cards.value.slice(0, displayLimit.value))

watch(
  () => [props.selectedLanguage, props.selectedStrategy, props.selectedTag],
  () => {
    closeModal()
    fetchCards()
  }
)

watch(
  () => props.searchQuery,
  () => {
    if (searchTimer) clearTimeout(searchTimer)
    searchTimer = setTimeout(() => {
      fetchCards()
    }, 250)
  }
)

function handleKeyDown(e: KeyboardEvent) {
  if (!activeModalCardId.value) return
  if (e.key === 'Escape') {
    if (modalIsAddingTag.value) return
    e.preventDefault()
    if (isModalEditing.value) {
      cancelModalEdit()
    } else {
      closeModal()
    }
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown)
  fetchCards()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeyDown)
  if (modalActionNoteTimer) clearTimeout(modalActionNoteTimer)
  if (modalRankDebounceTimer) clearTimeout(modalRankDebounceTimer)
  if (modalTagsDebounceTimer) clearTimeout(modalTagsDebounceTimer)
  if (searchTimer) clearTimeout(searchTimer)
})

function openModal(card: Flashcard) {
  if (deletingCardIds.value[card.id]) return
  activeModalCardId.value = card.id
  isModalEditing.value = false
  isSavingModalEdit.value = false
  modalEditFront.value = card.front
  modalEditBack.value = card.back
  modalEditPronunciation.value = card.pronunciation || ''
  modalEditMemoryHook.value = card.memoryHook || ''
  modalSliderValue.value = Number(card.rank ?? 2.5)
  modalIsAddingTag.value = false
  modalNewTagValue.value = ''
  modalActionNote.value = null
}

function closeModal() {
  activeModalCardId.value = null
  isModalEditing.value = false
  modalIsAddingTag.value = false
  modalNewTagValue.value = ''
  modalActionNote.value = null
}

function showModalActionNote(msg: string) {
  modalActionNote.value = msg
  if (modalActionNoteTimer) clearTimeout(modalActionNoteTimer)
  modalActionNoteTimer = setTimeout(() => {
    modalActionNote.value = null
  }, 2000)
}

function startModalEdit() {
  const card = activeModalCard.value
  if (!card || isSavingModalEdit.value) return
  modalEditFront.value = card.front
  modalEditBack.value = card.back
  modalEditPronunciation.value = card.pronunciation || ''
  modalEditMemoryHook.value = card.memoryHook || ''
  isModalEditing.value = true
}

function cancelModalEdit() {
  if (isSavingModalEdit.value) return
  isModalEditing.value = false
}

async function saveModalEdit() {
  const card = activeModalCard.value
  if (!card || isSavingModalEdit.value) return

  const newFront = modalEditFront.value.trim().replace(/\s+/g, ' ')
  const newBack = modalEditBack.value.trim().replace(/\s+/g, ' ')
  if (!newFront || !newBack) return

  const newPron = modalEditPronunciation.value.trim().replace(/\s+/g, ' ') || null
  const newHook = modalEditMemoryHook.value.trim().replace(/\s+/g, ' ') || null

  const snapshot = {
    front: card.front,
    back: card.back,
    pronunciation: card.pronunciation,
    memoryHook: card.memoryHook
  }

  // Optimistic update
  card.front = newFront
  card.back = newBack
  card.pronunciation = newPron
  card.memoryHook = newHook
  modalEditFront.value = newFront
  modalEditBack.value = newBack
  modalEditPronunciation.value = newPron || ''
  modalEditMemoryHook.value = newHook || ''
  isModalEditing.value = false
  isSavingModalEdit.value = true
  savingCardIds.value[card.id] = true
  errorMessage.value = null

  try {
    const updated = await $fetch<Flashcard>(`/api/flashcards/${card.id}`, {
      method: 'PUT',
      body: {
        front: newFront,
        back: newBack,
        pronunciation: newPron,
        memoryHook: newHook
      }
    })
    if (updated) {
      const idx = cards.value.findIndex(c => c.id === card.id)
      if (idx !== -1) {
        cards.value[idx] = { ...cards.value[idx]!, ...updated }
      }
      emit('card-updated', cards.value[idx] || updated)
    } else {
      emit('card-updated', card)
    }
  } catch (err) {
    console.error('Failed to save flashcard edit:', err)
    card.front = snapshot.front
    card.back = snapshot.back
    card.pronunciation = snapshot.pronunciation
    card.memoryHook = snapshot.memoryHook
    isModalEditing.value = true
    errorMessage.value = 'Failed to save changes. Reverted.'
  } finally {
    isSavingModalEdit.value = false
    delete savingCardIds.value[card.id]
  }
}

function debouncedSaveModalRank() {
  const card = activeModalCard.value
  if (!card) return
  const cardId = card.id
  const originalRank = card.rank
  const newRank = parseFloat(modalSliderValue.value.toFixed(5))
  // Optimistic update
  card.rank = newRank

  if (modalRankDebounceTimer) clearTimeout(modalRankDebounceTimer)
  modalRankDebounceTimer = setTimeout(async () => {
    savingCardIds.value[cardId] = true
    try {
      await $fetch(`/api/flashcards/${cardId}/rank`, {
        method: 'PATCH',
        body: { rank: newRank }
      })
      const match = cards.value.find(c => c.id === cardId)
      if (match) emit('card-updated', match)
    } catch (err) {
      console.error('Failed to save rank:', err)
      const match = cards.value.find(c => c.id === cardId)
      if (match) {
        match.rank = originalRank
        if (activeModalCardId.value === cardId) {
          modalSliderValue.value = originalRank
        }
      }
      errorMessage.value = 'Failed to save rank. Reverted.'
    } finally {
      delete savingCardIds.value[cardId]
    }
  }, 500)
}

async function handleModalAction(actionTaken: string, newStatus?: string) {
  const card = activeModalCard.value
  if (!card) return

  if (actionTaken === 'MARKED_AS_DELETED' || newStatus === 'DELETED') {
    await deleteCard(card)
    return
  }

  const cardId = card.id
  const previousStatus = card.status
  const optimisticStatus = newStatus || (actionTaken === 'MARKED_AS_KEEP_TESTING' ? 'LEARNING' : card.status)

  card.status = optimisticStatus
  savingCardIds.value[cardId] = true
  errorMessage.value = null

  if (actionTaken === 'MARKED_AS_LEARNED') showModalActionNote('marked as learned')
  else if (actionTaken === 'MARKED_AS_KEEP_TESTING') showModalActionNote('marked as keep testing')
  else if (actionTaken === 'MARKED_AS_PARKED') showModalActionNote('marked as parked')

  try {
    await $fetch(`/api/flashcards/${cardId}/action`, {
      method: 'POST',
      body: { actionTaken, ...(newStatus ? { status: newStatus } : {}) }
    })
    emit('card-updated', card)
  } catch (err) {
    console.error('Failed to update card status:', err)
    card.status = previousStatus
    errorMessage.value = 'Failed to update status. Reverted.'
  } finally {
    delete savingCardIds.value[cardId]
  }
}

async function handleModalUpdatePhrase(newPhrase: string) {
  const card = activeModalCard.value
  if (!card) return
  const cardId = card.id
  const previousBack = card.back

  card.back = newPhrase
  modalEditBack.value = newPhrase
  savingCardIds.value[cardId] = true

  try {
    await $fetch(`/api/flashcards/${cardId}`, {
      method: 'PUT',
      body: {
        front: card.front,
        back: newPhrase,
        pronunciation: card.pronunciation,
        memoryHook: card.memoryHook
      }
    })
    emit('card-updated', card)
  } catch (err) {
    console.error('Failed to update phrase highlight:', err)
    card.back = previousBack
    modalEditBack.value = previousBack
    errorMessage.value = 'Failed to update highlight. Reverted.'
  } finally {
    delete savingCardIds.value[cardId]
  }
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

async function toggleModalFirstLetter() {
  const card = activeModalCard.value
  if (!card) return
  const cardId = card.id
  const previousBack = card.back
  const updated = toggleFirstLetter(card.back)

  card.back = updated
  modalEditBack.value = updated
  showModalActionNote('toggles first letter lowercase/uppercase')
  savingCardIds.value[cardId] = true

  try {
    await $fetch(`/api/flashcards/${cardId}`, {
      method: 'PUT',
      body: {
        front: card.front,
        back: updated,
        pronunciation: card.pronunciation,
        memoryHook: card.memoryHook
      }
    })
    emit('card-updated', card)
  } catch (err) {
    console.error('Failed to toggle first letter:', err)
    card.back = previousBack
    modalEditBack.value = previousBack
    errorMessage.value = 'Failed to update case. Reverted.'
  } finally {
    delete savingCardIds.value[cardId]
  }
}

function toggleModalTag(tagAbbreviation: string) {
  const card = activeModalCard.value
  if (!card) return
  const currentTags = card.tags.map(t => t.tag.abbreviation)
  const snapshotTags = card.tags.map(t => ({ tag: { ...t.tag } }))

  if (currentTags.includes(tagAbbreviation)) {
    card.tags = card.tags.filter(t => t.tag.abbreviation !== tagAbbreviation)
  } else {
    card.tags = [
      ...card.tags,
      { tag: { id: 'temp-' + tagAbbreviation, abbreviation: tagAbbreviation } }
    ]
  }

  debouncedSaveModalTags(card.id, snapshotTags)
}

function submitModalNewTag() {
  const val = modalNewTagValue.value.trim().toLowerCase()
  modalIsAddingTag.value = false
  modalNewTagValue.value = ''
  const card = activeModalCard.value
  if (!val || !card) return

  const currentTags = card.tags.map(t => t.tag.abbreviation)
  if (!currentTags.includes(val)) {
    const snapshotTags = card.tags.map(t => ({ tag: { ...t.tag } }))
    card.tags = [
      ...card.tags,
      { tag: { id: 'temp-' + val, abbreviation: val } }
    ]
    if (!localAllTags.value.some(t => t.abbreviation === val)) {
      localAllTags.value = [...localAllTags.value, { id: 'temp-' + Date.now(), abbreviation: val }]
    }
    debouncedSaveModalTags(card.id, snapshotTags)
  }
}

function debouncedSaveModalTags(cardId: string, snapshotTags: FlashcardTag[]) {
  if (modalTagsDebounceTimer) clearTimeout(modalTagsDebounceTimer)

  modalTagsDebounceTimer = setTimeout(async () => {
    const card = cards.value.find(c => c.id === cardId)
    if (!card) return

    const currentTags = card.tags.map(t => t.tag.abbreviation)
    const reqId = ++modalTagReqSeq
    modalSavingFields.value.tags = true
    savingCardIds.value[cardId] = true

    try {
      const response = await $fetch<Flashcard>(`/api/flashcards/${cardId}/tags`, {
        method: 'POST',
        body: { tags: currentTags }
      })
      if (reqId === modalTagReqSeq) {
        if (response?.tags) {
          card.tags = response.tags
        }
        emit('card-updated', card)
        emit('tags-changed')
      }
    } catch (err) {
      console.error('Failed to save tags:', err)
      if (reqId === modalTagReqSeq) {
        card.tags = snapshotTags
        errorMessage.value = 'Failed to save tags. Reverted.'
      }
    } finally {
      if (reqId === modalTagReqSeq) {
        modalSavingFields.value.tags = false
      }
      delete savingCardIds.value[cardId]
    }
  }, 400)
}

function openModalAudio() {
  const card = activeModalCard.value
  if (!card) return
  const cleanBack = (card.back || '').replace(/\*/g, '')
  const url = `https://translate.google.com/?sl=${card.backLanguage}&tl=${card.frontLanguage}&text=${encodeURIComponent(cleanBack)}&op=translate`
  window.open(url, '_blank')
}

function handleModalOpenExamples(word: string) {
  const card = activeModalCard.value
  if (!card) return
  const targetCode = card.backLanguage || 'fr'
  const sourceCode = card.frontLanguage || 'en'
  const targetName = (languageNames[targetCode] || targetCode).toLowerCase()
  const sourceName = (languageNames[sourceCode] || sourceCode).toLowerCase()
  const query = `create 3 examples in ${targetName} with "${word}", give translation in ${sourceName}, but all explanations and meta-language is in ${targetName}`
  const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`
  window.open(url, '_blank')
}

async function deleteCard(card: Flashcard) {
  if (deletingCardIds.value[card.id]) return
  const confirmed = window.confirm(`Are you sure you want to delete this flashcard?\n\n"${card.front}" → "${card.back}"`)
  if (!confirmed) return

  const cardIdx = cards.value.findIndex(c => c.id === card.id)
  if (cardIdx === -1) return

  const removedCard = cards.value[cardIdx]!
  // Optimistic removal
  cards.value.splice(cardIdx, 1)
  if (activeModalCardId.value === card.id) {
    closeModal()
  }
  deletingCardIds.value[card.id] = true
  errorMessage.value = null

  try {
    await $fetch(`/api/flashcards/${card.id}`, {
      method: 'PUT',
      body: { status: 'DELETED' }
    })
    emit('card-deleted', card.id)
    emit('tags-changed')
  } catch (err) {
    console.error('Failed to delete flashcard:', err)
    // Revert optimistic removal
    cards.value.splice(cardIdx, 0, removedCard)
    errorMessage.value = 'Failed to delete flashcard. Reverted.'
  } finally {
    delete deletingCardIds.value[card.id]
  }
}

function statusLabel(status: string): string {
  const s = (status || '').toUpperCase()
  if (s === 'LEARNED') return 'LEARNED'
  if (s === 'PARKED') return 'PARKED'
  return 'LEARNING'
}
</script>

<template>
  <div
    class="w-full max-w-4xl mx-auto space-y-1.5 mt-1 font-mono"
    style="font-family: 'Courier New', Courier, monospace"
  >
    <!-- Summary bar -->
    <div class="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400 px-1">
      <span v-if="isLoading" class="inline-flex items-center gap-1.5">
        <span class="w-3 h-3 border-2 border-gray-400 border-t-transparent rounded-full animate-spin"></span>
        <span>loading...</span>
      </span>
      <span v-else>
        {{ cards.length }} {{ cards.length === 1 ? 'card' : 'cards' }}
      </span>
      <span v-if="errorMessage" class="text-red-500 dark:text-red-400 font-semibold">
        {{ errorMessage }}
      </span>
    </div>

    <!-- Loading Skeleton -->
    <div
      v-if="isLoading"
      class="border border-gray-200 dark:border-gray-800 rounded-md overflow-hidden divide-y divide-gray-200 dark:divide-gray-800 bg-white dark:bg-gray-950"
    >
      <div
        v-for="n in 12"
        :key="n"
        class="px-2 py-1.5 animate-pulse flex items-center justify-between gap-3"
      >
        <div class="h-3 w-2/5 bg-gray-200 dark:bg-gray-800 rounded-xs"></div>
        <div class="h-3 w-2/5 bg-gray-200 dark:bg-gray-800 rounded-xs"></div>
        <div class="h-3 w-8 bg-gray-200 dark:bg-gray-800 rounded-xs"></div>
      </div>
    </div>

    <!-- Empty State -->
    <div
      v-else-if="cards.length === 0"
      class="p-6 text-center bg-white dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-md text-xs text-gray-500 dark:text-gray-400"
    >
      No flashcards match the current search and filter.
    </div>

    <!-- Compact Technical Cards List -->
    <div v-else class="space-y-2">
      <div class="border border-gray-200 dark:border-gray-800 rounded-md overflow-hidden divide-y divide-gray-200/80 dark:divide-gray-800/80 bg-white dark:bg-gray-950">
        <div
          v-for="card in visibleCards"
          :key="card.id"
          class="flex items-center gap-2 py-1 px-2 hover:bg-gray-50 dark:hover:bg-gray-900/80 transition-colors"
          :style="{ borderLeftWidth: '3px', borderLeftColor: getLanguageColor(card.backLanguage) }"
        >
          <div class="flex-1 min-w-0 grid grid-cols-2 gap-2 items-baseline text-xs sm:text-sm leading-snug">
            <div class="text-gray-900 dark:text-gray-100 truncate flex items-center gap-1.5" :title="card.front">
              <span class="truncate">{{ card.front }}</span>
              <span
                v-if="savingCardIds[card.id]"
                class="inline-block w-2.5 h-2.5 border-2 border-gray-400 border-t-transparent rounded-full animate-spin shrink-0"
                title="Saving..."
              ></span>
            </div>
            <div class="text-gray-600 dark:text-gray-300 truncate" :title="card.back">
              {{ card.back }}
            </div>
          </div>

          <button
            type="button"
            @click="openModal(card)"
            :disabled="Boolean(deletingCardIds[card.id])"
            class="shrink-0 px-1.5 py-0.5 text-[11px] text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/70 dark:hover:bg-gray-800 rounded-xs cursor-pointer disabled:opacity-40 transition-colors"
            title="Edit flashcard"
          >
            [edit]
          </button>
        </div>
      </div>

      <!-- Load More -->
      <div v-if="cards.length > displayLimit" class="flex justify-center pt-1">
        <button
          type="button"
          @click="displayLimit += 100"
          class="px-3 py-1 text-xs rounded-md border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
        >
          Show more ({{ cards.length - displayLimit }} remaining)
        </button>
      </div>
    </div>

    <!-- Flipped-Card Edit Modal Overlay -->
    <Teleport to="body">
      <div
        v-if="activeModalCard"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-3 sm:p-4 overflow-y-auto"
        @click.self="closeModal"
      >
        <div
          class="w-full max-w-lg my-auto space-y-2.5 sm:space-y-3"
          style="font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
          @click.stop
        >
          <!-- Modal top bar: Front text + status + spinner + close -->
          <div class="flex items-center justify-between gap-2 px-1 text-xs text-gray-200">
            <div class="flex items-center gap-2 min-w-0">
              <span class="font-mono text-[10px] uppercase tracking-wider text-gray-400 shrink-0">
                {{ (activeModalCard.frontLanguage || 'en').toUpperCase() }} → {{ (activeModalCard.backLanguage || 'fr').toUpperCase() }}
              </span>
              <span class="text-gray-300 truncate font-medium" :title="activeModalCard.front">
                {{ activeModalCard.front }}
              </span>
              <span
                v-if="savingCardIds[activeModalCard.id]"
                class="w-3 h-3 border-2 border-white/60 border-t-transparent rounded-full animate-spin shrink-0"
                title="Saving..."
              ></span>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <span class="text-[10px] font-mono uppercase tracking-wider text-gray-400">
                {{ statusLabel(activeModalCard.status) }}
              </span>
              <button
                type="button"
                @click="closeModal"
                class="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
                title="Close (Esc)"
                aria-label="Close modal"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          <!-- Flipped Card (FlashcardBack) -->
          <div class="relative w-full h-[215px] sm:h-[256px]">
            <FlashcardBack
              :current-card="activeModalCard"
              :language-names="languageNames"
              :language-colors="languageColors"
              :is-flipped="true"
              :is-editing="isModalEditing"
              :is-saving-edit="isSavingModalEdit"
              v-model:editFront="modalEditFront"
              v-model:editBack="modalEditBack"
              v-model:editPronunciation="modalEditPronunciation"
              v-model:editMemoryHook="modalEditMemoryHook"
              @open-audio="openModalAudio"
              @start-edit="startModalEdit"
              @cancel-edit="cancelModalEdit"
              @save-edit="saveModalEdit"
              @open-examples="handleModalOpenExamples"
            />
          </div>

          <!-- Flipped Card Controls Panel -->
          <div class="w-full bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-2 sm:p-3 space-y-2 sm:space-y-3 shadow-2xl">
            <FlashcardRankSlider
              v-model="modalSliderValue"
              @save-rank="debouncedSaveModalRank"
            />

            <FlashcardStatusButtons
              :phrase="activeModalCard.back"
              :action-note="modalActionNote"
              @action="handleModalAction"
              @update-phrase="handleModalUpdatePhrase"
              @toggle-first-letter="toggleModalFirstLetter"
            />

            <FlashcardTags
              :all-tags="localAllTags"
              :current-card="activeModalCard"
              :saving-fields="modalSavingFields"
              v-model:is-adding-tag="modalIsAddingTag"
              v-model:new-tag-value="modalNewTagValue"
              @toggle-tag="toggleModalTag"
              @submit-new-tag="submitModalNewTag"
            />

            <!-- Subtle dark-red destructive Delete link -->
            <div class="flex items-center justify-between pt-1 px-1">
              <button
                type="button"
                @click="deleteCard(activeModalCard)"
                :disabled="Boolean(deletingCardIds[activeModalCard.id])"
                class="text-[11px] text-red-900 dark:text-red-950 hover:text-red-800 dark:hover:text-red-800 underline cursor-pointer disabled:opacity-40 transition-colors"
                title="Delete flashcard"
              >
                Delete flashcard
              </button>
              <button
                type="button"
                @click="closeModal"
                class="text-xs text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white cursor-pointer transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
