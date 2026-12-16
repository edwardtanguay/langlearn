import { getPageTitleForPath } from '~/utils/pageCatalog'

const IGNORED_PREFIXES = ['/flashcards', '/flashcard', '/login', '/register', '/logout', '/api']

export default defineNuxtPlugin(() => {
  const router = useRouter()
  const { loggedIn } = useCurrentUser()

  const recordVisit = (fullPath: string) => {
    if (!loggedIn.value) return
    const cleanPath = fullPath.split('?')[0]!.split('#')[0]!.replace(/\/+$/, '') || '/'
    if (cleanPath === '/' || IGNORED_PREFIXES.some(p => cleanPath === p || cleanPath.startsWith(`${p}/`))) {
      return
    }
    const title = getPageTitleForPath(cleanPath)
    $fetch('/api/page-visits', {
      method: 'POST',
      body: { path: cleanPath, title }
    }).catch(() => {
      // Silently ignore visit-tracking errors
    })
  }

  // Track initial route on client hydration
  if (router.currentRoute.value?.fullPath) {
    recordVisit(router.currentRoute.value.fullPath)
  }

  // Track subsequent navigations
  router.afterEach((to, from) => {
    if (to.path !== from.path) {
      recordVisit(to.fullPath)
    }
  })
})
