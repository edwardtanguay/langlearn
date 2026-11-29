<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { getLanguageColor } from '~/utils/languageColors'
import type { EditModalFlashcard } from '~/components/FlashcardEditModal.vue'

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

const cards = ref<Flashcard[]>([])
const isLoading = ref(true)
const errorMessage = ref<string | null>(null)
const displayLimit = ref(100)

// Track per-card in-flight API spinners
const savingCardIds = ref<Record<string, boolean>>({})

// Active card in shared edit modal
const activeModalCard = ref<Flashcard | null>(null)

let fetchSeq = 0
let searchTimer: ReturnType<typeof setTimeout> | null = null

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
    activeModalCard.value = null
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

onMounted(() => {
  fetchCards()
})

onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
})

function openModal(card: Flashcard) {
  errorMessage.value = null
  activeModalCard.value = card
}

function closeModal() {
  activeModalCard.value = null
}

function handleModalCardUpdated(updated: EditModalFlashcard) {
  const idx = cards.value.findIndex(c => c.id === updated.id)
  const stillHasCurrentTag =
    !props.selectedTag ||
    !updated.tags ||
    updated.tags.some(t => t.tag.abbreviation === props.selectedTag)

  if (!stillHasCurrentTag) {
    if (idx !== -1) {
      cards.value = cards.value.filter(c => c.id !== updated.id)
    }
    emit('card-updated', updated as Flashcard)
  } else if (idx !== -1) {
    cards.value[idx] = { ...cards.value[idx]!, ...(updated as Flashcard) }
    emit('card-updated', cards.value[idx]!)
  } else {
    if (props.selectedTag) {
      cards.value = [updated as Flashcard, ...cards.value]
    }
    emit('card-updated', updated as Flashcard)
  }
}

function handleModalCardParked(parked: EditModalFlashcard) {
  // Remove from list if current filter excludes PARKED cards
  const excludesParked = !props.selectedTag && props.selectedStrategy !== 'all'
  if (excludesParked) {
    cards.value = cards.value.filter(c => c.id !== parked.id)
  } else {
    handleModalCardUpdated(parked)
  }
}

function handleModalCardDeleted(cardId: string) {
  cards.value = cards.value.filter(c => c.id !== cardId)
  emit('card-deleted', cardId)
}

function handleModalCardDeleteReverted(card: EditModalFlashcard) {
  if (!cards.value.some(c => c.id === card.id)) {
    cards.value.unshift(card as Flashcard)
  }
}

function handleModalSavingChange({ cardId, saving }: { cardId: string; saving: boolean }) {
  if (saving) {
    savingCardIds.value[cardId] = true
  } else {
    delete savingCardIds.value[cardId]
  }
}

function stripStars(text: string): string {
  return (text || '').replace(/\*/g, '')
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function highlightSearch(text: string): string {
  const safe = escapeHtml(text || '')
  const q = props.searchQuery.trim()
  if (!q) return safe

  const terms = q
    .split(/\s+/)
    .map(t => t.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)

  if (terms.length === 0) return safe

  const escapedTerms = terms.map(t => escapeRegExp(escapeHtml(t)))
  const regex = new RegExp(`(${escapedTerms.join('|')})`, 'gi')
  return safe.replace(
    regex,
    '<mark class="bg-amber-400/35 text-amber-100 rounded-[2px]">$1</mark>'
  )
}
</script>

<template>
  <div class="w-full max-w-4xl mx-auto space-y-2 mt-1">
    <!-- Summary bar -->
    <div class="flex items-center justify-between text-[11px] font-mono text-gray-500 dark:text-gray-400 px-1">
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
    <div v-if="isLoading" class="space-y-1.5">
      <div
        v-for="n in 10"
        :key="n"
        class="p-3 rounded-r-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 animate-pulse flex items-center justify-between gap-4"
      >
        <div class="h-3.5 w-2/5 bg-gray-200 dark:bg-gray-800 rounded"></div>
        <div class="h-3.5 w-2/5 bg-gray-200 dark:bg-gray-800 rounded"></div>
      </div>
    </div>

    <!-- Empty State -->
    <div
      v-else-if="cards.length === 0"
      class="p-6 text-center bg-white dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-xl text-xs text-gray-500 dark:text-gray-400"
    >
      No flashcards match the current search and filter.
    </div>

    <!-- Cards List -->
    <div v-else class="space-y-2">
      <div class="space-y-1.5">
        <div
          v-for="card in visibleCards"
          :key="card.id"
          class="flex items-center gap-1.5"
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

            <!-- Front (Left) & Back (Right) -->
            <div class="flex-1 min-w-0 px-3 py-2 grid grid-cols-1 sm:grid-cols-2 gap-1 sm:gap-4 items-center text-xs sm:text-sm leading-snug">
              <div class="text-gray-100 font-medium break-words flex items-center gap-1.5">
                <span v-html="highlightSearch(card.front)"></span>
                <span
                  v-if="savingCardIds[card.id]"
                  class="inline-block w-3 h-3 border-2 border-white/50 border-t-transparent rounded-full animate-spin shrink-0"
                  title="Saving..."
                ></span>
              </div>
              <div
                class="text-gray-200 break-words"
                v-html="highlightSearch(stripStars(card.back))"
              ></div>
            </div>
          </div>

          <!-- Edit Icon Button (outside the cell to the right) -->
          <button
            type="button"
            @click="openModal(card)"
            class="shrink-0 p-2 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            title="Edit flashcard"
            aria-label="Edit flashcard"
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
            </svg>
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

    <!-- Shared Edit Modal -->
    <FlashcardEditModal
      :card="activeModalCard"
      :all-tags="allTags"
      @close="closeModal"
      @card-updated="handleModalCardUpdated"
      @card-parked="handleModalCardParked"
      @card-deleted="handleModalCardDeleted"
      @card-delete-reverted="handleModalCardDeleteReverted"
      @tags-changed="emit('tags-changed')"
      @saving-change="handleModalSavingChange"
      @error="(msg) => { errorMessage = msg }"
    />
  </div>
</template>
