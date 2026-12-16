export interface PageCatalogItem {
  path: string
  title: string
}

export const PAGE_CATALOG: Record<string, string> = {
  '/activities': 'Activities',
  '/activities/french-verbs': 'French Verbs',
  '/activities/spanish-verbs': 'Spanish Verbs',
  '/activities/italian-verbs': 'Italian Verbs',
  '/activities/spanish-subjunctive': 'Spanish Subjunctive',
  '/activities/pronunciation-practice': 'Pronunciation Practice',
  '/activities/language-basics': 'Language Basics',
  '/activities/correction-journal': 'Correction Journal',
  '/activities/gemini-quiz': 'Gemini Quiz Prompts',
  '/activities/starred-texts': 'Drag/Drop Highlighted Words',
  '/activities/learn-a-de': 'Learn à/de',
  '/tags': 'Tags',
  '/import': 'Import',
  '/links': 'Links',
  '/howto': 'How-To',
  '/about': 'About & Versions',
  '/member': 'Member',
  '/settings': 'Settings',
}

export const DEFAULT_POPULAR_PAGES: PageCatalogItem[] = [
  { path: '/tags', title: 'Tags' },
  { path: '/activities/french-verbs', title: 'French Verbs' },
  { path: '/activities/spanish-verbs', title: 'Spanish Verbs' },
  { path: '/activities/italian-verbs', title: 'Italian Verbs' },
  { path: '/activities/pronunciation-practice', title: 'Pronunciation Practice' },
  { path: '/activities/language-basics', title: 'Language Basics' },
  { path: '/activities/correction-journal', title: 'Correction Journal' },
  { path: '/activities/starred-texts', title: 'Drag/Drop Highlighted Words' },
  { path: '/import', title: 'Import' },
]

export function getPageTitleForPath(rawPath: string): string {
  const cleanPath = rawPath.split('?')[0]!.split('#')[0]!.replace(/\/+$/, '') || '/'
  if (PAGE_CATALOG[cleanPath]) {
    return PAGE_CATALOG[cleanPath]!
  }
  const lastSegment = cleanPath.split('/').filter(Boolean).pop() || cleanPath
  return lastSegment
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
}
