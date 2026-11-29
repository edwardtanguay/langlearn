<script setup lang="ts">
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { languageColors } from '~/utils/languageColors'

export interface EditModalTag {
  id: string
  abbreviation: string
  description?: string | null
  _count?: { flashcards: number }
}

export interface EditModalFlashcardTag {
  tag: EditModalTag
}

export interface EditModalFlashcard {
  id: string
  front: string
  back: string
  frontLanguage: string
  backLanguage: string
  pronunciation?: string | null
  status: string
  rank: number
  memoryHook?: string | null
  nextTestTime?: string | Date | null
  createdAt?: string | Date | null
  tags?: EditModalFlashcardTag[]
}

const props = defineProps<{
  card: EditModalFlashcard | null
  allTags: EditModalTag[]
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'card-updated', card: EditModalFlashcard): void
  (e: 'card-parked', card: EditModalFlashcard): void
  (e: 'card-deleted', cardId: string): void
  (e: 'card-delete-reverted', card: EditModalFlashcard): void
  (e: 'tags-changed'): void
  (e: 'saving-change', payload: { cardId: string; saving: boolean }): void
  (e: 'error', message: string): void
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

// Keep a local mutable reference to the active card so tag/rank edits stay smooth
const localCard = ref<EditModalFlashcard | null>(null)
const editFront = ref('')
const editBack = ref('')
const editPronunciation = ref('')
const editMemoryHook = ref('')
const sliderValue = ref(2.5)
const isSavingEdit = ref(false)
const isAddingTag = ref(false)
const newTagValue = ref('')
const savingFields = ref<Record<string, boolean>>({})
const localAllTags = ref<EditModalTag[]>([...props.allTags])

let rankDebounceTimer: ReturnType<typeof setTimeout> | null = null
let tagsDebounceTimer: ReturnType<typeof setTimeout> | null = null
let tagReqSeq = 0

watch(
  () => props.allTags,
  (next) => {
    localAllTags.value = [...(next || [])]
  },
  { deep: true }
)

watch(
  () => props.card,
  (nextCard) => {
    if (!nextCard) {
      localCard.value = null
      isAddingTag.value = false
      newTagValue.value = ''
      return
    }
    localCard.value = nextCard
    if (!localCard.value.tags) {
      localCard.value.tags = []
    }
    editFront.value = nextCard.front || ''
    editBack.value = nextCard.back || ''
    editPronunciation.value = nextCard.pronunciation || ''
    editMemoryHook.value = nextCard.memoryHook || ''
    sliderValue.value = Number(nextCard.rank ?? 2.5)
    isSavingEdit.value = false
    isAddingTag.value = false
    newTagValue.value = ''
  },
  { immediate: true }
)

function handleKeyDown(e: KeyboardEvent) {
  if (!localCard.value) return
  if (e.key === 'Escape') {
    if (isAddingTag.value) return
    e.preventDefault()
    emit('close')
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeyDown)
  if (rankDebounceTimer) clearTimeout(rankDebounceTimer)
  if (tagsDebounceTimer) clearTimeout(tagsDebounceTimer)
})

async function saveEdit() {
  const card = localCard.value
  if (!card || isSavingEdit.value) return

  const newFront = editFront.value.trim().replace(/\s+/g, ' ')
  const newBack = editBack.value.trim().replace(/\s+/g, ' ')
  if (!newFront || !newBack) return

  const newPron = editPronunciation.value.trim().replace(/\s+/g, ' ') || null
  const newHook = editMemoryHook.value.trim().replace(/\s+/g, ' ') || null

  const snapshot = {
    front: card.front,
    back: card.back,
    pronunciation: card.pronunciation,
    memoryHook: card.memoryHook
  }

  // Optimistic update and immediately return to the manage/tags list
  card.front = newFront
  card.back = newBack
  card.pronunciation = newPron
  card.memoryHook = newHook
  emit('card-updated', card)
  emit('saving-change', { cardId: card.id, saving: true })
  emit('close')

  try {
    const updated = await $fetch<EditModalFlashcard>(`/api/flashcards/${card.id}`, {
      method: 'PUT',
      body: {
        front: newFront,
        back: newBack,
        pronunciation: newPron,
        memoryHook: newHook
      }
    })
    if (updated) {
      Object.assign(card, updated)
      emit('card-updated', card)
    }
  } catch (err) {
    console.error('Failed to save flashcard edit:', err)
    card.front = snapshot.front
    card.back = snapshot.back
    card.pronunciation = snapshot.pronunciation
    card.memoryHook = snapshot.memoryHook
    emit('card-updated', card)
    emit('error', 'Failed to save changes. Reverted.')
  } finally {
    emit('saving-change', { cardId: card.id, saving: false })
  }
}

function debouncedSaveRank() {
  const card = localCard.value
  if (!card) return
  const cardId = card.id
  const originalRank = card.rank
  const newRank = parseFloat(sliderValue.value.toFixed(5))

  // Optimistic update
  card.rank = newRank
  emit('card-updated', card)

  if (rankDebounceTimer) clearTimeout(rankDebounceTimer)
  rankDebounceTimer = setTimeout(async () => {
    emit('saving-change', { cardId, saving: true })
    try {
      await $fetch(`/api/flashcards/${cardId}/rank`, {
        method: 'PATCH',
        body: { rank: newRank }
      })
      emit('card-updated', card)
    } catch (err) {
      console.error('Failed to save rank:', err)
      card.rank = originalRank
      if (localCard.value?.id === cardId) {
        sliderValue.value = originalRank
      }
      emit('card-updated', card)
      emit('error', 'Failed to save rank. Reverted.')
    } finally {
      emit('saving-change', { cardId, saving: false })
    }
  }, 500)
}

async function handlePark() {
  const card = localCard.value
  if (!card) return

  const cardId = card.id
  const previousStatus = card.status

  // Optimistic park + close back to list
  card.status = 'PARKED'
  emit('card-parked', card)
  emit('saving-change', { cardId, saving: true })
  emit('close')

  try {
    await $fetch(`/api/flashcards/${cardId}/action`, {
      method: 'POST',
      body: { actionTaken: 'MARKED_AS_PARKED', status: 'PARKED' }
    })
    emit('card-updated', card)
  } catch (err) {
    console.error('Failed to park flashcard:', err)
    card.status = previousStatus
    emit('card-updated', card)
    emit('error', 'Failed to park flashcard. Reverted.')
  } finally {
    emit('saving-change', { cardId, saving: false })
  }
}

async function handleDelete() {
  const card = localCard.value
  if (!card) return

  const cleanBack = (card.back || '').replace(/\*/g, '')
  const confirmed = window.confirm(`Are you sure you want to delete this flashcard?\n\n"${card.front}" → "${cleanBack}"`)
  if (!confirmed) return

  const cardSnapshot = { ...card }
  emit('card-deleted', card.id)
  emit('saving-change', { cardId: card.id, saving: true })
  emit('close')

  try {
    await $fetch(`/api/flashcards/${card.id}`, {
      method: 'PUT',
      body: { status: 'DELETED' }
    })
    emit('tags-changed')
  } catch (err) {
    console.error('Failed to delete flashcard:', err)
    emit('card-delete-reverted', cardSnapshot)
    emit('error', 'Failed to delete flashcard. Reverted.')
  } finally {
    emit('saving-change', { cardId: card.id, saving: false })
  }
}

function toggleTag(tagAbbreviation: string) {
  const card = localCard.value
  if (!card) return
  if (!card.tags) card.tags = []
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

  emit('card-updated', card)
  debouncedSaveTags(card, snapshotTags)
}

function submitNewTag() {
  const val = newTagValue.value.trim().toLowerCase()
  isAddingTag.value = false
  newTagValue.value = ''
  const card = localCard.value
  if (!val || !card) return
  if (!card.tags) card.tags = []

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
    emit('card-updated', card)
    debouncedSaveTags(card, snapshotTags)
  }
}

function debouncedSaveTags(card: EditModalFlashcard, snapshotTags: EditModalFlashcardTag[]) {
  if (tagsDebounceTimer) clearTimeout(tagsDebounceTimer)

  const cardId = card.id
  tagsDebounceTimer = setTimeout(async () => {
    const currentTags = (card.tags || []).map(t => t.tag.abbreviation)
    const reqId = ++tagReqSeq
    savingFields.value.tags = true
    emit('saving-change', { cardId, saving: true })

    try {
      const response = await $fetch<EditModalFlashcard>(`/api/flashcards/${cardId}/tags`, {
        method: 'POST',
        body: { tags: currentTags }
      })
      if (reqId === tagReqSeq) {
        if (response?.tags) {
          card.tags = response.tags
        }
        emit('card-updated', card)
        emit('tags-changed')
      }
    } catch (err) {
      console.error('Failed to save tags:', err)
      if (reqId === tagReqSeq) {
        card.tags = snapshotTags
        emit('card-updated', card)
        emit('error', 'Failed to save tags. Reverted.')
      }
    } finally {
      if (reqId === tagReqSeq) {
        savingFields.value.tags = false
      }
      emit('saving-change', { cardId, saving: false })
    }
  }, 400)
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="localCard"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-3 sm:p-4 overflow-y-auto"
      @click.self="emit('close')"
    >
      <div
        class="w-full max-w-lg my-auto space-y-2.5 sm:space-y-3"
        style="font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        @click.stop
      >
        <!-- Top bar: only X button on top right -->
        <div class="flex items-center justify-end px-1">
          <button
            type="button"
            @click="emit('close')"
            class="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
            title="Close (Esc)"
            aria-label="Close modal"
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <!-- Card directly in Edit Mode -->
        <div class="relative w-full h-[215px] sm:h-[256px]">
          <FlashcardBack
            :current-card="localCard as any"
            :language-names="languageNames"
            :language-colors="languageColors"
            :is-flipped="true"
            :is-editing="true"
            :is-saving-edit="isSavingEdit"
            v-model:editFront="editFront"
            v-model:editBack="editBack"
            v-model:editPronunciation="editPronunciation"
            v-model:editMemoryHook="editMemoryHook"
            @cancel-edit="emit('close')"
            @save-edit="saveEdit"
          />
        </div>

        <!-- Edit Controls Panel: Rank bar, [Park] [Delete], Tags -->
        <div class="w-full bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl p-2 sm:p-3 space-y-2 sm:space-y-3 shadow-2xl">
          <FlashcardRankSlider
            v-model="sliderValue"
            @save-rank="debouncedSaveRank"
          />

          <!-- Park & Delete only -->
          <div class="bg-gray-50 dark:bg-gray-950 p-2 sm:p-2.5 rounded-xl border border-gray-100 dark:border-gray-800/60 flex justify-center items-center gap-2">
            <button
              type="button"
              @click="handlePark"
              class="px-5 sm:px-6 py-1.5 sm:py-2 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/60 text-amber-600 dark:text-amber-400 text-[10px] font-bold rounded-xl transition-all cursor-pointer"
            >
              Park
            </button>
            <button
              type="button"
              @click="handleDelete"
              class="px-5 sm:px-6 py-1.5 sm:py-2 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 text-[10px] font-bold rounded-xl transition-all cursor-pointer"
            >
              Delete
            </button>
          </div>

          <FlashcardTags
            :all-tags="localAllTags as any"
            :current-card="localCard as any"
            :saving-fields="savingFields"
            v-model:is-adding-tag="isAddingTag"
            v-model:new-tag-value="newTagValue"
            @toggle-tag="toggleTag"
            @submit-new-tag="submitNewTag"
          />
        </div>
      </div>
    </div>
  </Teleport>
</template>
