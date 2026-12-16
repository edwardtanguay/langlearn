import { prisma } from '../../utils/prisma'
import { requireAuth } from '../../utils/auth'

const IGNORED_PREFIXES = ['/flashcards', '/flashcard', '/login', '/register', '/logout', '/api']

export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  const body = await readBody(event)
  const rawPath = typeof body?.path === 'string' ? body.path.trim() : ''
  const rawTitle = typeof body?.title === 'string' ? body.title.trim() : ''

  if (!rawPath || rawPath === '/') {
    return { ok: true, ignored: true }
  }

  // Strip query/hash for grouping
  const cleanPath = rawPath.split('?')[0]!.split('#')[0]!.replace(/\/+$/, '') || '/'
  if (cleanPath === '/' || IGNORED_PREFIXES.some(prefix => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`))) {
    return { ok: true, ignored: true }
  }

  try {
    const dbUser = (await prisma.user.findUnique({ where: { id: user.dbId || user.id } }))
      || (user.email ? await prisma.user.findUnique({ where: { email: user.email } }) : null)
    if (!dbUser) {
      return { ok: false }
    }

    await prisma.userPageVisit.create({
      data: {
        userId: dbUser.id,
        path: cleanPath,
        title: rawTitle || cleanPath
      }
    })

    return { ok: true }
  } catch (error) {
    console.error('Failed to record page visit:', error)
    return { ok: false }
  }
})
