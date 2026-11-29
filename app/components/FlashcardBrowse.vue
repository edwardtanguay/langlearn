<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { getLanguageColor, getLanguageContrastTextColor } from '~/utils/languageColors'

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
const displayLimit = ref(50)

// Track per-card in-flight API spinners
const savingCardIds = ref<Record<string, boolean>>({})
const deletingCardIds = ref<Record<string, boolean>>({})

// Inline edit state
const editingCardId = ref<string | null>(null)
const editForm = ref({
  front: '',
  back: '',
  rank: 2.5,
  status: 'LEARNING',
  tagsText: '',
  pronunciation: '',
  memoryHook: ''
})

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
    displayLimit.value = 50
  } catch (err) {
    if (reqId === fetchSeq) {
      console.error('Failed to load flashcards for browse:', err)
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
    editingCardId.value = null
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

function startEdit(card: Flashcard) {
  if (savingCardIds.value[card.id] || deletingCardIds.value[card.id]) return
  editingCardId.value = card.id
  editForm.value = {
    front: card.front,
    back: card.back,
    rank: Number(card.rank ?? 2.5),
    status: card.status || 'LEARNING',
    tagsText: card.tags.map(t => t.tag.abbreviation).join(', '),
    pronunciation: card.pronunciation || '',
    memoryHook: card.memoryHook || ''
  }
}

function cancelEdit() {
  editingCardId.value = null
}

function parseTagsInput(text: string): string[] {
  return Array.from(
    new Set(
      text
        .split(/[\s,]+/)
        .map(t => t.replace(/^#/, '').trim().toLowerCase())
        .filter(Boolean)
    )
  )
}

async function saveEdit(card: Flashcard) {
  if (savingCardIds.value[card.id]) return

  const newFront = editForm.value.front.trim().replace(/\s+/g, ' ')
  const newBack = editForm.value.back.trim().replace(/\s+/g, ' ')
  if (!newFront || !newBack) return

  const parsedRank = Math.max(0, Math.min(5, Number(editForm.value.rank) || 0))
  const newRank = parseFloat(parsedRank.toFixed(5))
  const newStatus = editForm.value.status || 'LEARNING'
  const newPron = editForm.value.pronunciation.trim().replace(/\s+/g, ' ') || null
  const newHook = editForm.value.memoryHook.trim().replace(/\s+/g, ' ') || null
  const newTagAbbrevs = parseTagsInput(editForm.value.tagsText)
  const oldTagAbbrevs = card.tags.map(t => t.tag.abbreviation)
  const tagsChanged =
    newTagAbbrevs.length !== oldTagAbbrevs.length ||
    newTagAbbrevs.some((t, i) => t !== oldTagAbbrevs[i])

  // Snapshot for revert
  const snapshot: Flashcard = {
    ...card,
    tags: card.tags.map(t => ({ tag: { ...t.tag } }))
  }

  // Optimistic update
  card.front = newFront
  card.back = newBack
  card.rank = newRank
  card.status = newStatus
  card.pronunciation = newPron
  card.memoryHook = newHook
  if (tagsChanged) {
    card.tags = newTagAbbrevs.map(abbr => ({
      tag: { id: 'temp-' + abbr, abbreviation: abbr }
    }))
  }

  editingCardId.value = null
  savingCardIds.value[card.id] = true
  errorMessage.value = null

  try {
    const updated = await $fetch<Flashcard>(`/api/flashcards/${card.id}`, {
      method: 'PUT',
      body: {
        front: newFront,
        back: newBack,
        rank: newRank,
        status: newStatus,
        pronunciation: newPron,
        memoryHook: newHook
      }
    })

    let finalCard = updated
    if (tagsChanged) {
      finalCard = await $fetch<Flashcard>(`/api/flashcards/${card.id}/tags`, {
        method: 'POST',
        body: { tags: newTagAbbrevs }
      })
      emit('tags-changed')
    }

    const idx = cards.value.findIndex(c => c.id === card.id)
    if (idx !== -1 && finalCard) {
      cards.value[idx] = finalCard
    }
    emit('card-updated', finalCard || card)
  } catch (err) {
    console.error('Failed to save flashcard edit:', err)
    // Revert optimistic update
    const idx = cards.value.findIndex(c => c.id === card.id)
    if (idx !== -1) {
      cards.value[idx] = snapshot
    }
    errorMessage.value = 'Failed to save changes. Reverted.'
  } finally {
    delete savingCardIds.value[card.id]
  }
}

async function deleteCard(card: Flashcard) {
  if (deletingCardIds.value[card.id] || savingCardIds.value[card.id]) return
  const confirmed = window.confirm(`Are you sure you want to delete this flashcard?\n\n"${card.front}" → "${card.back}"`)
  if (!confirmed) return

  const cardIdx = cards.value.findIndex(c => c.id === card.id)
  if (cardIdx === -1) return

  const removedCard = cards.value[cardIdx]!
  // Optimistic removal
  cards.value.splice(cardIdx, 1)
  if (editingCardId.value === card.id) {
    editingCardId.value = null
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

function statusBadgeLabel(status: string): string {
  const s = (status || '').toUpperCase()
  if (s === 'LEARNED') return 'Learned'
  if (s === 'PARKED') return 'Parked'
  return 'Learning'
}
</script>

<template>
  <div class="w-full max-w-3xl mx-auto space-y-3 mt-2">
    <!-- Summary bar -->
    <div class="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400 px-1">
      <span v-if="isLoading" class="inline-flex items-center gap-2">
        <span class="w-3.5 h-3.5 border-2 border-gray-400 border-t-transparent rounded-full animate-spin"></span>
        <span>Loading flashcards...</span>
      </span>
      <span v-else>
        {{ cards.length }} {{ cards.length === 1 ? 'card' : 'cards' }}
      </span>
      <span v-if="errorMessage" class="text-red-500 dark:text-red-400 font-medium">
        {{ errorMessage }}
      </span>
    </div>

    <!-- Loading Skeleton -->
    <div v-if="isLoading" class="space-y-2">
      <div
        v-for="n in 6"
        :key="n"
        class="p-3.5 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 animate-pulse space-y-2"
      >
        <div class="flex justify-between gap-4">
          <div class="h-4 w-2/5 bg-gray-200 dark:bg-gray-800 rounded"></div>
          <div class="h-4 w-2/5 bg-gray-200 dark:bg-gray-800 rounded"></div>
        </div>
        <div class="h-3 w-1/4 bg-gray-200 dark:bg-gray-800 rounded"></div>
      </div>
    </div>

    <!-- Empty State -->
    <div
      v-else-if="cards.length === 0"
      class="p-8 text-center bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl text-sm text-gray-500 dark:text-gray-400"
    >
      No flashcards match the current search and filter.
    </div>

    <!-- Cards List -->
    <div v-else class="space-y-2">
      <div
        v-for="card in visibleCards"
        :key="card.id"
        class="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl p-3 transition-all"
        :style="{ borderLeftWidth: '4px', borderLeftColor: getLanguageColor(card.backLanguage) }"
      >
        <!-- Inline Edit Mode -->
        <form
          v-if="editingCardId === card.id"
          @submit.prevent="saveEdit(card)"
          class="space-y-2.5"
        >
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label class="block text-[10px] uppercase tracking-wider text-gray-400 mb-0.5">
                Front ({{ (card.frontLanguage || 'en').toUpperCase() }})
              </label>
              <input
                v-model="editForm.front"
                type="text"
                :disabled="Boolean(savingCardIds[card.id])"
                @keydown.enter.prevent="saveEdit(card)"
                @keydown.escape.prevent="cancelEdit"
                class="w-full px-2.5 py-1.5 text-sm bg-gray-50 dark:bg-gray-800 border border-gray-300 dark:border-gray-700 rounded-lg text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-gray-400"
                required
              />
            </div>
            <div>
              <label class="block text-[10px] uppercase tracking-wider text-gray-400 mb-0.5">
                Back ({{ (card.backLanguage || 'fr').toUpperCase() }})
              </label>
              <input
                v-model="editForm.back"
                type="text"
                :disabled="Boolean(savingCardIds[card.id])"
                @keydown.enter.prevent="saveEdit(card)"
                @keydown.escape.prevent="cancelEdit"
                class="w-full px-2.5 py-1.5 text-sm bg-gray-50 dark:bg-gray-800 border border-gray-300 dark:border-gray-700 rounded-lg text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-gray-400"
                required
              />
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label class="block text-[10px] uppercase tracking-wider text-gray-400 mb-0.5">
                Rank (0–5)
              </label>
              <input
                v-model.number="editForm.rank"
                type="number"
                min="0"
                max="5"
                step="0.1"
                :disabled="Boolean(savingCardIds[card.id])"
                @keydown.enter.prevent="saveEdit(card)"
                @keydown.escape.prevent="cancelEdit"
                class="w-full px-2.5 py-1.5 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-300 dark:border-gray-700 rounded-lg text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-gray-400 font-mono"
              />
            </div>
            <div>
              <label class="block text-[10px] uppercase tracking-wider text-gray-400 mb-0.5">
                Status
              </label>
              <select
                v-model="editForm.status"
                :disabled="Boolean(savingCardIds[card.id])"
                class="w-full px-2.5 py-1.5 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-300 dark:border-gray-700 rounded-lg text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-gray-400"
              >
                <option value="LEARNING">Learning</option>
                <option value="LEARNED">Learned</option>
                <option value="PARKED">Parked</option>
              </select>
            </div>
            <div>
              <label class="block text-[10px] uppercase tracking-wider text-gray-400 mb-0.5">
                Tags (comma-separated)
              </label>
              <input
                v-model="editForm.tagsText"
                type="text"
                placeholder="e.g. class, travel"
                :disabled="Boolean(savingCardIds[card.id])"
                @keydown.enter.prevent="saveEdit(card)"
                @keydown.escape.prevent="cancelEdit"
                class="w-full px-2.5 py-1.5 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-300 dark:border-gray-700 rounded-lg text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-gray-400"
              />
            </div>
          </div>

          <div class="flex items-center justify-between pt-1">
            <span class="text-[10px] text-gray-400">Press Enter to save, Esc to cancel</span>
            <div class="flex items-center gap-2">
              <button
                type="button"
                @click="cancelEdit"
                :disabled="Boolean(savingCardIds[card.id])"
                class="px-3 py-1 text-xs rounded-lg border border-gray-300 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                :disabled="Boolean(savingCardIds[card.id])"
                class="px-3 py-1 text-xs font-semibold rounded-lg bg-gray-900 dark:bg-white text-white dark:text-gray-900 hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <span v-if="savingCardIds[card.id]" class="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin"></span>
                <span>Save</span>
              </button>
            </div>
          </div>
        </form>

        <!-- Display Mode -->
        <div v-else class="space-y-2">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-4 items-baseline">
            <div class="text-sm text-gray-900 dark:text-gray-100 font-medium break-words flex items-center gap-1.5">
              <span>{{ card.front }}</span>
              <span
                v-if="savingCardIds[card.id]"
                class="inline-block w-3 h-3 border-2 border-gray-400 border-t-transparent rounded-full animate-spin shrink-0"
                title="Saving..."
              ></span>
            </div>
            <div class="text-sm text-gray-700 dark:text-gray-300 break-words">
              {{ card.back }}
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-gray-100 dark:border-gray-800/80 text-[11px]">
            <div class="flex flex-wrap items-center gap-1.5">
              <span
                class="px-1.5 py-0.5 rounded font-bold uppercase text-[10px]"
                :style="{
                  backgroundColor: getLanguageColor(card.backLanguage),
                  color: getLanguageContrastTextColor(card.backLanguage)
                }"
              >
                {{ (card.backLanguage || 'fr').toUpperCase() }}
              </span>
              <span class="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 font-medium">
                {{ statusBadgeLabel(card.status) }}
              </span>
              <span class="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 font-mono">
                rank {{ Number(card.rank ?? 0).toFixed(2) }}
              </span>
              <span
                v-for="ft in card.tags"
                :key="ft.tag.abbreviation"
                class="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 font-mono"
              >
                #{{ ft.tag.abbreviation }}
              </span>
            </div>

            <div class="flex items-center gap-3 shrink-0">
              <button
                type="button"
                @click="startEdit(card)"
                :disabled="Boolean(savingCardIds[card.id] || deletingCardIds[card.id])"
                class="text-xs text-gray-700 dark:text-gray-200 hover:underline font-medium cursor-pointer disabled:opacity-40"
              >
                Edit
              </button>
              <button
                type="button"
                @click="deleteCard(card)"
                :disabled="Boolean(savingCardIds[card.id] || deletingCardIds[card.id])"
                class="text-[11px] text-red-900 dark:text-red-950 hover:text-red-800 dark:hover:text-red-800 underline cursor-pointer disabled:opacity-40 transition-colors"
                title="Delete flashcard"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Load More -->
      <div v-if="cards.length > displayLimit" class="flex justify-center pt-2">
        <button
          type="button"
          @click="displayLimit += 50"
          class="px-4 py-1.5 text-xs font-medium rounded-lg border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
        >
          Show more ({{ cards.length - displayLimit }} remaining)
        </button>
      </div>
    </div>
  </div>
</template>
