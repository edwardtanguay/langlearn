import { prisma } from '../../utils/prisma'
import { requireAuth } from '../../utils/auth'

export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  const query = getQuery(event)
  const limitParam = parseInt(query.limit as string, 10)
  const limit = !isNaN(limitParam) && limitParam > 0 ? Math.min(limitParam, 20) : 6
  const daysParam = parseInt(query.days as string, 10)
  const days = !isNaN(daysParam) && daysParam > 0 ? Math.min(daysParam, 365) : 30

  try {
    const dbUser = (await prisma.user.findUnique({ where: { id: user.dbId || user.id } }))
      || (user.email ? await prisma.user.findUnique({ where: { email: user.email } }) : null)
    if (!dbUser) {
      return { pages: [] }
    }

    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)

    const visits = await prisma.userPageVisit.findMany({
      where: {
        userId: dbUser.id,
        visitedAt: { gte: since }
      },
      orderBy: { visitedAt: 'desc' },
      select: {
        path: true,
        title: true,
        visitedAt: true
      }
    })

    const map = new Map<string, { path: string; title: string; count: number; lastVisitedAt: Date }>()
    for (const v of visits) {
      if (
        v.path === '/flashcards' ||
        v.path.startsWith('/flashcards/') ||
        v.path.startsWith('/flashcard') ||
        v.path === '/about' ||
        v.path.startsWith('/about/') ||
        v.path === '/import' ||
        v.path.startsWith('/import/')
      ) {
        continue
      }
      const existing = map.get(v.path)
      if (existing) {
        existing.count += 1
        if (v.visitedAt > existing.lastVisitedAt) {
          existing.lastVisitedAt = v.visitedAt
          if (v.title) existing.title = v.title
        }
      } else {
        map.set(v.path, {
          path: v.path,
          title: v.title || v.path,
          count: 1,
          lastVisitedAt: v.visitedAt
        })
      }
    }

    const pages = Array.from(map.values())
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count
        return b.lastVisitedAt.getTime() - a.lastVisitedAt.getTime()
      })
      .slice(0, limit)
      .map(p => ({
        path: p.path,
        title: p.title,
        count: p.count,
        lastVisitedAt: p.lastVisitedAt.toISOString()
      }))

    return { pages }
  } catch (error) {
    console.error('Failed to fetch top visited pages:', error)
    return { pages: [] }
  }
})
