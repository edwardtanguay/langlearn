<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { languageColors } from '~/utils/languageColors'

useHead({
  title: 'LangLearn - Import Flashcards',
  meta: [
    { name: 'description', content: 'Import your flashcards from Google Translate or CSV text.' }
  ]
})

const config = useRuntimeConfig()
const isBypass = config.public.bypassAuth
const auth = !isBypass ? useAuth() : null
const loggedIn = computed(() => isBypass ? true : (auth?.loggedIn ?? false))

const fileInput = ref<HTMLInputElement | null>(null)
const uploadedFileName = ref<string | null>(null)
const inputText = ref('')

const isAnalyzing = ref(false)
const isConfirming = ref(false)
const importError = ref<string | null>(null)
const lowercaseFirst = ref(true)

const isMobile = ref(false)

interface PreviewCardItem {
  front: string
  back: string
  frontLanguage: string
  backLanguage: string
  pronunciation?: string | null
  memoryHook?: string | null
  rank?: number | null
  tags?: string[]
  reason?: string
}

interface PreviewData {
  preview: boolean
  totalParsed: number
  willNotImport: PreviewCardItem[]
  willImport: PreviewCardItem[]
}

const previewResult = ref<PreviewData | null>(null)
const importSuccessStats = ref<{
  count: number
  languages: Record<string, number>
} | null>(null)

const languageTextColors: Record<string, string> = { ...languageColors }

function getCardLanguageColor(card: PreviewCardItem): string {
  const code = (card.backLanguage || card.frontLanguage || 'fr').toLowerCase()
  return languageColors[code] || '#2563eb'
}

function getCardLanguageTextColor(card: PreviewCardItem): string {
  const code = (card.backLanguage || card.frontLanguage || 'fr').toLowerCase()
  return languageTextColors[code] || getCardLanguageColor(card)
}

const languageBreakdown = computed(() => {
  if (!previewResult.value?.willImport) return {}
  const breakdown: Record<string, number> = {}
  for (const card of previewResult.value.willImport) {
    const lang = (card.backLanguage || card.frontLanguage || 'fr').toLowerCase()
    breakdown[lang] = (breakdown[lang] || 0) + 1
  }
  return breakdown
})

const tagBreakdown = computed(() => {
  if (!previewResult.value?.willImport) return [] as Array<{ tag: string; key: string; count: number }>
  const counts = new Map<string, { tag: string; count: number }>()
  for (const card of previewResult.value.willImport) {
    const seenOnCard = new Set<string>()
    for (const rawTag of (card.tags || [])) {
      const trimmed = rawTag.trim()
      if (!trimmed) continue
      const key = trimmed.toLowerCase()
      if (seenOnCard.has(key)) continue
      seenOnCard.add(key)
      const existing = counts.get(key)
      if (existing) {
        existing.count += 1
      } else {
        counts.set(key, { tag: trimmed, count: 1 })
      }
    }
  }
  return Array.from(counts.entries())
    .map(([key, val]) => ({ key, tag: val.tag, count: val.count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
})

const selectedImportFilter = ref<string>('all')
const searchQuery = ref('')

function normalizeSearchText(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function cardMatchesSearch(card: PreviewCardItem, normalizedQuery: string): boolean {
  const fields = [
    card.front || '',
    card.back || '',
    card.pronunciation || '',
    card.memoryHook || '',
    card.reason || '',
    ...(card.tags || [])
  ]
  return fields.some(f => normalizeSearchText(f).includes(normalizedQuery))
}

const isSearchingPreview = computed(() => searchQuery.value.trim().length > 0)

const filteredWillImport = computed(() => {
  if (!previewResult.value?.willImport) return []
  const q = normalizeSearchText(searchQuery.value.trim())
  if (q) {
    return previewResult.value.willImport.filter(card => cardMatchesSearch(card, q))
  }
  if (selectedImportFilter.value === 'skip') return []
  if (selectedImportFilter.value === 'all') return previewResult.value.willImport
  if (selectedImportFilter.value.startsWith('tag:')) {
    const targetTag = selectedImportFilter.value.slice(4)
    return previewResult.value.willImport.filter(card =>
      (card.tags || []).some(t => t.trim().toLowerCase() === targetTag)
    )
  }
  return previewResult.value.willImport.filter(card => {
    const lang = (card.backLanguage || card.frontLanguage || '').toLowerCase()
    return lang === selectedImportFilter.value
  })
})

const filteredWillNotImport = computed(() => {
  if (!previewResult.value?.willNotImport) return []
  const q = normalizeSearchText(searchQuery.value.trim())
  if (q) {
    return previewResult.value.willNotImport.filter(card => cardMatchesSearch(card, q))
  }
  if (selectedImportFilter.value === 'skip') return previewResult.value.willNotImport
  return []
})

const checkMobile = () => {
  if (typeof window !== 'undefined') {
    isMobile.value = window.innerWidth < 768
  }
}

const userSourceLanguage = ref<string | null>(null)
const isLoadingProfile = ref(true)

const fetchUserProfile = async () => {
  if (!loggedIn.value) {
    isLoadingProfile.value = false
    return
  }
  try {
    const data = await $fetch<{ sourceLanguage: string | null }>('/api/user/me')
    userSourceLanguage.value = data?.sourceLanguage || null
  } catch (err) {
    console.error('Failed to fetch user profile', err)
  } finally {
    isLoadingProfile.value = false
  }
}

const runPreview = async (textToPreview: string) => {
  const text = textToPreview.trim()
  if (!text || isAnalyzing.value) return
  if (!userSourceLanguage.value) {
    importError.value = 'Please set your source language in your profile before importing flashcards.'
    return
  }
  isAnalyzing.value = true
  importError.value = null
  importSuccessStats.value = null

  try {
    const tz = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : ''
    const res = await $fetch<PreviewData>('/api/import/mobile', {
      method: 'POST',
      headers: tz ? { 'x-client-timezone': tz } : {},
      body: { mobileImportText: text, preview: true, tz, lowercaseFirst: lowercaseFirst.value }
    })
    previewResult.value = res
    searchQuery.value = ''
    selectedImportFilter.value = 'all'
  } catch (err: any) {
    console.error('Failed import preview:', err)
    importError.value = err.data?.statusMessage || err.message || 'Failed to parse import text.'
  } finally {
    isAnalyzing.value = false
  }
}

const handleFileChange = (event: Event) => {
  const target = event.target as HTMLInputElement
  if (!target.files || target.files.length === 0) return

  const file = target.files[0]
  if (!file) return

  uploadedFileName.value = file.name
  importError.value = null

  const reader = new FileReader()
  reader.onload = async (e) => {
    const content = e.target?.result as string
    if (!content) return
    inputText.value = content
    await runPreview(content)
  }
  reader.readAsText(file)
}

const handleConfirmImport = async () => {
  const text = inputText.value.trim()
  if (!text || isConfirming.value) return
  if (!userSourceLanguage.value) {
    importError.value = 'Please set your source language in your profile before importing flashcards.'
    return
  }
  isConfirming.value = true
  importError.value = null

  try {
    const tz = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : ''
    const currentBreakdown = { ...languageBreakdown.value }
    const totalCount = previewResult.value?.willImport.length || 0

    await $fetch('/api/import/mobile', {
      method: 'POST',
      headers: tz ? { 'x-client-timezone': tz } : {},
      body: { mobileImportText: text, tz, lowercaseFirst: lowercaseFirst.value }
    })
    // Refresh shared flashcard stats after import
    $fetch('/api/flashcards/stats', {
      headers: tz ? { 'x-client-timezone': tz } : {},
      query: tz ? { tz } : undefined
    }).then((stats: any) => {
      const cardStats = useState<any>('flashcardStats')
      if (stats) cardStats.value = stats
    }).catch(() => {})
    importSuccessStats.value = {
      count: totalCount,
      languages: currentBreakdown
    }
    inputText.value = ''
    uploadedFileName.value = null
    previewResult.value = null
    searchQuery.value = ''
    if (fileInput.value) {
      fileInput.value.value = ''
    }
  } catch (err: any) {
    console.error('Failed import confirmation:', err)
    importError.value = err.data?.statusMessage || err.message || 'Failed to submit import.'
  } finally {
    isConfirming.value = false
  }
}

const cancelPreview = () => {
  previewResult.value = null
  searchQuery.value = ''
  importError.value = null
  if (!isMobile.value) {
    inputText.value = ''
    uploadedFileName.value = null
    if (fileInput.value) {
      fileInput.value.value = ''
    }
  }
}

const resetToInitial = () => {
  previewResult.value = null
  searchQuery.value = ''
  importSuccessStats.value = null
  inputText.value = ''
  uploadedFileName.value = null
  importError.value = null
  if (fileInput.value) {
    fileInput.value.value = ''
  }
}

onMounted(() => {
  fetchUserProfile()
  checkMobile()
  window.addEventListener('resize', checkMobile)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', checkMobile)
})
</script>

<template>
  <div class="max-w-4xl mx-auto px-4 pt-0 pb-8 space-y-12 transition-all duration-300">
    <ClientOnly>
      <div v-if="loggedIn" class="mt-8 flex flex-col items-center w-full min-h-[340px] justify-start pt-2">
        <!-- Source Language Missing Notice Banner -->
        <div v-if="!isLoadingProfile && !userSourceLanguage" class="w-full max-w-4xl p-5 mb-6 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-2xl shadow-xs text-amber-900 dark:text-amber-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div class="space-y-1">
            <h3 class="font-bold text-sm">Source Language Required</h3>
            <p class="text-xs">
              Please set your native / source language in your profile before importing flashcards. This allows the importer to determine which side of the card should be in your native language.
            </p>
          </div>
          <NuxtLink
            to="/user"
            class="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-xl text-xs whitespace-nowrap shadow-xs transition-colors shrink-0"
          >
            Configure Profile &rarr;
          </NuxtLink>
        </div>

        <!-- Main Unified Container (Used for both Desktop and Mobile) -->
        <div class="w-full" :class="isMobile ? 'max-w-lg' : 'max-w-4xl'">
          
          <!-- STATE 3: Success Screen (Shared across Mobile and Desktop) -->
          <div v-if="importSuccessStats" class="space-y-6">
            <div class="p-6 bg-white dark:bg-gray-900 border border-emerald-200 dark:border-emerald-800 rounded-3xl shadow-sm text-center space-y-4">
              <div class="w-12 h-12 mx-auto rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <svg class="w-6 h-6" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
                </svg>
              </div>

              <div>
                <h1 class="text-xl font-black text-gray-900 dark:text-white">Import Successful!</h1>
                <p class="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  {{ importSuccessStats.count }} {{ importSuccessStats.count === 1 ? 'flashcard was' : 'flashcards were' }} successfully added to your deck.
                </p>
              </div>

              <!-- Stats by language -->
              <div class="pt-2 border-t border-gray-100 dark:border-gray-800 flex flex-wrap justify-center gap-2">
                <span
                  v-for="(count, lang) in importSuccessStats.languages"
                  :key="lang"
                  class="px-3 py-1 rounded-lg text-xs font-bold text-white shadow-xs"
                  :style="{ backgroundColor: languageColors[lang] || '#6366f1' }"
                >
                  {{ (lang || 'unknown').toUpperCase() }}: {{ count }} {{ count === 1 ? 'card' : 'cards' }}
                </span>
              </div>

              <!-- Google Translate reminder box -->
              <div class="p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-2xl text-left space-y-2">
                <p class="text-xs text-amber-900 dark:text-amber-200/90 leading-relaxed">
                  Be sure to delete the cards you just imported from your saved list on Google Translate so you don't import them again later.
                </p>
                <div class="pt-1">
                  <a
                    href="https://translate.google.com/saved?sl=en&tl=es&op=translate"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="inline-flex items-center gap-1.5 text-xs font-bold text-amber-950 dark:text-amber-300 underline hover:text-amber-700 dark:hover:text-amber-200 transition-colors"
                  >
                    <span>Delete cards at Google Translate</span>
                    <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
                  </a>
                </div>
              </div>

              <!-- Action Buttons -->
              <div class="pt-2 flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  @click="resetToInitial"
                  class="flex-1 py-3 px-4 border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-800 dark:text-gray-200 font-bold rounded-xl text-xs transition-colors cursor-pointer"
                >
                  Import More Cards
                </button>
                <NuxtLink
                  to="/flashcards"
                  class="flex-1 py-3 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs transition-colors flex items-center justify-center gap-1.5 shadow-md cursor-pointer"
                >
                  <span>Continue to Flashcards &rarr;</span>
                </NuxtLink>
              </div>
            </div>
          </div>

          <!-- STATE 1: Initial Input Screen (Mobile: Textarea, Desktop: CSV File Upload) -->
          <div v-else-if="!previewResult" class="space-y-6">
            <!-- Mobile Form -->
            <div v-if="isMobile" class="space-y-4">
              <div class="space-y-2">
                <h1 class="text-2xl font-bold text-gray-900 dark:text-white">Mobile Import</h1>
                <p class="text-sm text-gray-500 dark:text-gray-400">Paste text below to import into your account.</p>
              </div>

              <div class="space-y-4">
                <textarea
                  v-model="inputText"
                  rows="10"
                  placeholder="Paste text here..."
                  class="w-full p-4 bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 rounded-2xl text-base text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 shadow-xs"
                ></textarea>

                <label class="inline-flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400 cursor-pointer select-none">
                  <input type="checkbox" v-model="lowercaseFirst" class="w-4 h-4 rounded border-gray-300 dark:border-gray-600 cursor-pointer" />
                  <span>Lowercase first letter by default (keeps "I", "Sie", cities/countries capitalized)</span>
                </label>

                <button
                  @click="runPreview(inputText)"
                  :disabled="!inputText.trim() || isAnalyzing"
                  class="w-full py-3 px-6 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span v-if="isAnalyzing" class="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                  <span>{{ isAnalyzing ? 'Analyzing cards...' : 'Import' }}</span>
                </button>

                <div v-if="importError" class="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm rounded-xl">
                  {{ importError }}
                </div>
              </div>
            </div>

            <!-- Desktop Form -->
            <div v-else class="space-y-6">
              <div class="flex justify-between items-start">
                <div>
                  <h1 class="text-3xl font-bold text-gray-900 dark:text-white">Import Flashcards from Google Translate</h1>
                </div>
              </div>

              <ul class="list-disc list-inside space-y-1.5 text-gray-600 dark:text-gray-400">
                <li>Go to <a href="https://translate.google.com" target="_blank" rel="noopener noreferrer" class="underline text-gray-900 dark:text-white hover:opacity-80">Google Translate</a></li>
                <li>click on the "Saved" star icon</li>
                <li>click the Google Sheets icon</li>
                <li>click "Import the data"</li>
                <li>click File, Download, Comma-separated values (.csv)</li>
                <li>click below on "Import CSV file"</li>
                <li>find and double-click on the file you just imported</li>
              </ul>

              <p class="text-xs text-gray-500 dark:text-gray-400">
                Tip: You can append multiple inline directives at the end of a phrase in Google Translate, e.g. <code class="px-1 py-0.5 rounded bg-gray-100 dark:bg-gray-800 font-mono text-[11px]">//t.class //499</code> or <code class="px-1 py-0.5 rounded bg-gray-100 dark:bg-gray-800 font-mono text-[11px]">//t.class //t.verb //499</code> to assign tags and set the rank.
              </p>

              <label class="inline-flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400 cursor-pointer select-none">
                  <input type="checkbox" v-model="lowercaseFirst" class="w-4 h-4 rounded border-gray-300 dark:border-gray-600 cursor-pointer" />
                  <span>Lowercase first letter by default (keeps "I", "Sie", cities/countries capitalized)</span>
                </label>

              <!-- File Upload -->
              <div class="flex items-center gap-4">
                <input 
                  type="file" 
                  accept=".csv" 
                  ref="fileInput"
                  @change="handleFileChange"
                  class="hidden"
                >
                <button 
                  type="button"
                  @click="fileInput?.click()"
                  :disabled="isAnalyzing"
                  class="px-5 py-2.5 text-sm font-medium text-white bg-gray-800 hover:bg-gray-900 focus:ring-4 focus:ring-gray-300 rounded-lg dark:bg-gray-700 dark:hover:bg-gray-600 dark:focus:ring-gray-800 focus:outline-none cursor-pointer flex items-center gap-2"
                >
                  <span v-if="isAnalyzing" class="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                  <span>{{ isAnalyzing ? 'Reading & Analyzing...' : 'Import CSV file' }}</span>
                </button>
              </div>

              <div v-if="importError" class="p-4 mb-4 text-sm text-red-800 rounded-lg bg-red-50 dark:bg-gray-800 dark:text-red-400 border border-red-200 dark:border-red-900" role="alert">
                <span class="font-medium">Notice:</span> {{ importError }}
              </div>
            </div>
          </div>

          <!-- STATE 2: Preview Screen (Shared across Mobile and Desktop) -->
          <div v-else class="space-y-6">
            <div class="flex items-center justify-between gap-2 border-b border-gray-200 dark:border-gray-800 pb-3">
              <div>
                <h1 class="text-xl font-extrabold text-gray-900 dark:text-white">Import Preview</h1>
              </div>
              <button
                @click="cancelPreview"
                type="button"
                class="text-xs font-semibold px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
              >
                {{ isMobile ? 'Edit Text' : 'Choose Another File' }}
              </button>
            </div>

            <div v-if="importError" class="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm rounded-xl">
              {{ importError }}
            </div>

            <!-- (1) Overall Report Summary Box + Import Action Button at the Top -->
            <div class="p-4 bg-black dark:bg-black border border-gray-800 rounded-2xl shadow-xs space-y-3 text-xs text-gray-200">
              <div class="flex items-center justify-between">
                <span class="font-bold text-gray-100 uppercase tracking-wider text-[11px]">Overall Import Report</span>
                <span class="text-gray-400 font-mono text-[11px]">{{ previewResult.totalParsed }} found</span>
              </div>
              <div class="flex items-center justify-between text-gray-300">
                <span>Ready to import:</span>
                <span class="font-bold font-mono text-emerald-400">{{ previewResult.willImport.length }}</span>
              </div>
              <div v-if="previewResult.willNotImport.length > 0" class="flex items-center justify-between text-gray-300">
                <span>Will be skipped:</span>
                <span class="font-bold font-mono text-rose-400">{{ previewResult.willNotImport.length }}</span>
              </div>

              <!-- Top Primary Import Action Button -->
              <div v-if="previewResult.willImport.length > 0" class="pt-1">
                <button
                  @click="handleConfirmImport"
                  :disabled="isConfirming"
                  class="w-full py-3 px-6 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer text-sm"
                >
                  <span v-if="isConfirming" class="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                  <span>Import {{ previewResult.willImport.length }} {{ previewResult.willImport.length === 1 ? 'flashcard' : 'flashcards' }}</span>
                </button>
              </div>
            </div>

            <!-- (1.5) Reactive Search Bar -->
            <div class="relative">
              <div class="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 104.5 4.5a7.5 7.5 0 0012.15 12.15z" />
                </svg>
              </div>
              <input
                v-model="searchQuery"
                type="text"
                placeholder="Search preview cards (front, back, pronunciation, tags)..."
                autocomplete="off"
                spellcheck="false"
                @keydown.esc="searchQuery = ''"
                class="w-full pl-10 pr-10 py-2.5 text-sm rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-gray-500 dark:focus:ring-gray-400 transition-all shadow-xs"
              />
              <button
                v-if="searchQuery"
                type="button"
                @click="searchQuery = ''"
                class="absolute inset-y-0 right-0 px-3 flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-white cursor-pointer"
                title="Clear search"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div v-if="isSearchingPreview" class="text-xs text-gray-500 dark:text-gray-400 -mt-3 px-1">
              Found <span class="font-bold text-emerald-500">{{ filteredWillImport.length }}</span> to import
              <template v-if="previewResult.willNotImport.length > 0">
                and <span class="font-bold text-rose-400">{{ filteredWillNotImport.length }}</span> to skip
              </template>
              matching "{{ searchQuery.trim() }}"
            </div>

            <!-- (2) Language Filter Tabs directly below summary -->
            <div class="flex flex-wrap items-center gap-2 pt-0.5 border-b border-gray-200 dark:border-gray-800 pb-2">
              <button
                type="button"
                @click="selectedImportFilter = 'all'"
                class="px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border"
                :class="selectedImportFilter === 'all'
                  ? 'bg-gray-200/90 dark:bg-gray-800 text-gray-900 dark:text-white border-gray-500 dark:border-gray-400 shadow-md ring-2 ring-gray-400/30'
                  : 'bg-gray-100 dark:bg-gray-900/60 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:text-gray-900 dark:hover:text-white'"
              >
                {{ previewResult.willImport.length }} to import
              </button>
              <button
                v-for="(count, lang) in languageBreakdown"
                :key="lang"
                type="button"
                @click="selectedImportFilter = lang"
                class="px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border"
                :style="selectedImportFilter === lang ? {
                  backgroundColor: `color-mix(in srgb, ${languageColors[lang] || '#6366f1'} 22%, transparent)`,
                  borderColor: languageColors[lang] || '#6366f1',
                  color: languageColors[lang] || '#6366f1',
                  boxShadow: `0 3px 6px -1px color-mix(in srgb, ${languageColors[lang] || '#6366f1'} 35%, transparent)`
                } : {
                  borderColor: `color-mix(in srgb, ${languageColors[lang] || '#6366f1'} 30%, transparent)`,
                  color: languageColors[lang] || '#6366f1',
                  backgroundColor: `color-mix(in srgb, ${languageColors[lang] || '#6366f1'} 8%, transparent)`
                }"
              >
                {{ count }} {{ lang.toUpperCase() }}
              </button>
              <button
                v-if="previewResult.willNotImport.length > 0"
                type="button"
                @click="selectedImportFilter = 'skip'"
                class="px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border"
                :class="selectedImportFilter === 'skip'
                  ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-500 dark:border-rose-600 shadow-md ring-2 ring-rose-400/30'
                  : 'bg-gray-100 dark:bg-gray-900/60 text-rose-500/80 dark:text-rose-400/80 border-gray-200 dark:border-gray-800 hover:text-rose-600 dark:hover:text-rose-300'"
              >
                {{ previewResult.willNotImport.length }} to skip
              </button>
              <div v-if="tagBreakdown.length > 0" class="ml-auto flex flex-wrap items-center justify-end gap-2">
                <button
                  v-for="item in tagBreakdown"
                  :key="'tag-' + item.key"
                  type="button"
                  @click="selectedImportFilter = 'tag:' + item.key"
                  class="px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border inline-flex items-center gap-1"
                  :class="selectedImportFilter === 'tag:' + item.key
                    ? 'bg-gray-200/90 dark:bg-gray-800 text-gray-900 dark:text-white border-gray-500 dark:border-gray-400 shadow-md ring-2 ring-gray-400/30'
                    : 'bg-gray-100 dark:bg-gray-900/60 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:text-gray-900 dark:hover:text-white'"
                >
                  <span>{{ item.count }}</span>
                  <span><span class="opacity-60">#</span>{{ item.tag }}</span>
                </button>
              </div>
            </div>

            <!-- Empty Search Result Notice -->
            <div
              v-if="isSearchingPreview && filteredWillImport.length === 0 && filteredWillNotImport.length === 0"
              class="p-6 text-center rounded-2xl border border-gray-200 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-900/50 text-xs text-gray-500 dark:text-gray-400"
            >
              No cards in this import match "{{ searchQuery.trim() }}".
            </div>

            <!-- (3) Cards that WILL NOT be imported -->
            <div v-if="filteredWillNotImport.length > 0" class="space-y-3">


              <div class="space-y-2.5">
                <div
                  v-for="(card, idx) in filteredWillNotImport"
                  :key="idx"
                  class="p-3.5 bg-rose-50/50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/50 rounded-2xl space-y-2 text-xs shadow-xs"
                >
                  <!-- Reason banner -->
                  <div class="flex items-center gap-1.5 text-rose-700 dark:text-rose-300 font-semibold">
                    <span class="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-900/50 text-[11px] font-bold">
                      Reason
                    </span>
                    <span>{{ card.reason }}</span>
                  </div>

                  <!-- Details grid -->
                  <div class="space-y-1 text-gray-700 dark:text-gray-300">
                    <div v-if="card.frontLanguage || card.backLanguage" class="flex gap-2">
                      <span class="font-bold text-gray-500 dark:text-gray-400 w-24 shrink-0">Language:</span>
                      <span class="font-semibold uppercase">{{ card.frontLanguage || '—' }} → {{ card.backLanguage || '—' }}</span>
                    </div>

                    <div v-if="card.front" class="flex gap-2">
                      <span class="font-bold text-gray-500 dark:text-gray-400 w-24 shrink-0">Front:</span>
                      <span class="font-semibold text-gray-900 dark:text-white">{{ card.front }}</span>
                    </div>

                    <div v-if="card.back" class="flex gap-2">
                      <span class="font-bold text-gray-500 dark:text-gray-400 w-24 shrink-0">Back:</span>
                      <span class="font-semibold text-gray-900 dark:text-white">{{ card.back }}</span>
                    </div>

                    <div v-if="card.pronunciation" class="flex gap-2">
                      <span class="font-bold text-gray-500 dark:text-gray-400 w-24 shrink-0">Pronunciation:</span>
                      <span class="font-mono text-yellow-600 dark:text-yellow-400 font-medium">[<span v-html="formatPronunciationHtml(card.pronunciation)"></span>]</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- (4) Cards that WILL be imported -->
            <div v-if="filteredWillImport.length > 0" class="space-y-3">


              <div class="space-y-2.5">
                <div
                  v-for="(card, idx) in filteredWillImport"
                  :key="idx"
                  class="p-3.5 bg-white dark:bg-gray-900 border rounded-2xl space-y-2 text-xs shadow-xs transition-all"
                  :style="{ borderColor: `color-mix(in srgb, ${getCardLanguageColor(card)} 35%, transparent)` }"
                >
                  <!-- Language & Ready Tag Header -->
                  <div class="flex items-center justify-between pb-1 border-b border-gray-100 dark:border-gray-800">
                    <span
                      class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider"
                      :style="{
                        backgroundColor: `color-mix(in srgb, ${getCardLanguageColor(card)} 18%, transparent)`,
                        color: getCardLanguageTextColor(card)
                      }"
                    >
                      ✓ Ready to import ({{ (card.backLanguage || card.frontLanguage || 'FR').toUpperCase() }})
                    </span>
                  </div>

                  <!-- Details grid -->
                  <div class="space-y-1.5 text-gray-700 dark:text-gray-300">
                    <div v-if="card.frontLanguage || card.backLanguage" class="flex gap-2">
                      <span class="font-bold text-gray-500 dark:text-gray-400 w-24 shrink-0">Language:</span>
                      <span class="font-semibold uppercase">{{ card.frontLanguage || '—' }} → {{ card.backLanguage || '—' }}</span>
                    </div>

                    <div v-if="card.front" class="flex gap-2">
                      <span class="font-bold text-gray-500 dark:text-gray-400 w-24 shrink-0">Front:</span>
                      <span class="font-semibold text-gray-900 dark:text-white">{{ card.front }}</span>
                    </div>

                    <div v-if="card.back" class="flex gap-2">
                      <span class="font-bold text-gray-500 dark:text-gray-400 w-24 shrink-0">Back:</span>
                      <span class="font-semibold text-gray-900 dark:text-white">{{ card.back }}</span>
                    </div>

                    <div v-if="card.pronunciation" class="flex gap-2">
                      <span class="font-bold text-gray-500 dark:text-gray-400 w-24 shrink-0">Pronunciation:</span>
                      <span class="font-mono text-yellow-600 dark:text-yellow-400 font-medium">[<span v-html="formatPronunciationHtml(card.pronunciation)"></span>]</span>
                    </div>

                    <!-- Rank as a number inside a filled horizontal bar -->
                    <div v-if="card.rank !== undefined && card.rank !== null" class="flex gap-2 items-center">
                      <span class="font-bold text-gray-500 dark:text-gray-400 w-24 shrink-0">Rank:</span>
                      <div class="flex-1 max-w-[200px] bg-gray-200 dark:bg-gray-800 rounded-full h-5 relative overflow-hidden border border-gray-300 dark:border-gray-700 flex items-center">
                        <div
                          class="h-full rounded-full transition-all duration-300"
                          :style="{
                            width: `${Math.min(100, Math.max(14, ((card.rank || 0) / 5) * 100))}%`,
                            backgroundColor: getCardLanguageColor(card)
                          }"
                        ></div>
                        <span class="absolute inset-0 flex items-center justify-center text-[10px] font-extrabold text-white drop-shadow-sm font-mono">
                          {{ card.rank }}
                        </span>
                      </div>
                    </div>

                    <div v-if="card.tags && card.tags.length > 0" class="flex gap-2 items-center">
                      <span class="font-bold text-gray-500 dark:text-gray-400 w-24 shrink-0">Tags:</span>
                      <div class="flex flex-wrap gap-1">
                        <span v-for="t in card.tags" :key="t" class="px-1.5 py-0.5 rounded bg-gray-200 dark:bg-gray-800 text-[10px] font-mono font-bold">
                          #{{ t }}
                        </span>
                      </div>
                    </div>

                    <div v-if="card.memoryHook" class="flex gap-2">
                      <span class="font-bold text-gray-500 dark:text-gray-400 w-24 shrink-0">Memory Hook:</span>
                      <span class="italic text-gray-600 dark:text-gray-400">{{ card.memoryHook }}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

        </div>
      </div>
      <div v-else class="mt-8 flex flex-col items-center justify-center text-center p-6 bg-gray-50/10 dark:bg-gray-950/5 rounded-3xl border border-gray-200/50 dark:border-gray-850/40">
        <h2 class="text-2xl font-bold text-gray-900 dark:text-white">Authentication Required</h2>
        <p class="text-gray-500 dark:text-gray-400 mt-2">You must be logged in to import flashcards.</p>
      </div>
    </ClientOnly>
  </div>
</template>
