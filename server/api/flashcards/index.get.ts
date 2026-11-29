import { prisma } from '../../utils/prisma'
import { requireAuth } from '../../utils/auth'
import { buildInterleavedQueue } from '../../utils/algorithm'

export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  const query = getQuery(event)
  const tagFilter = query.tag as string | undefined
  const allFilter = query.all === 'true'
  const excludeId = query.excludeId as string | undefined

  try {
    const dbUser = await prisma.user.findUnique({
      where: { email: user.email }
    })

    if (!dbUser) {
      throw createError({
        statusCode: 404,
        statusMessage: 'User not found'
      })
    }

    const limitParam = parseInt(query.limit as string)
    const limit = !isNaN(limitParam) && limitParam > 0 ? limitParam : undefined

    if (allFilter) {
      // Management / Browse mode: fetch non-deleted cards with optional filters
      const language = (query.language as string | undefined)?.trim()
      const strategy = (query.strategy as string | undefined)?.trim()
      const q = (query.q as string | undefined)?.trim().toLowerCase() || ''
      const searchWords = q ? q.split(/\s+/).filter(Boolean) : []

      const where: any = {
        ownerId: dbUser.id,
        status: { not: 'DELETED' },
        ...(excludeId ? { id: { not: excludeId } } : {}),
        ...(language && language !== 'all' ? { backLanguage: language } : {}),
        ...(tagFilter ? {
          tags: {
            some: { tag: { abbreviation: tagFilter } }
          }
        } : {}),
        ...(searchWords.length > 0 ? {
          AND: searchWords.map(word => ({
            OR: [
              { front: { contains: word } },
              { back: { contains: word } }
            ]
          }))
        } : {})
      }

      let orderBy: any = [{ rank: 'desc' }, { id: 'asc' }]

      if (!tagFilter && strategy) {
        if (strategy === 'all') {
          where.status = { not: 'DELETED' }
          orderBy = [{ rank: 'desc' }, { id: 'asc' }]
        } else if (strategy === 'last_imported') {
          where.status = 'LEARNING'
          where.nextTestTime = null
          orderBy = [{ createdAt: 'desc' }, { id: 'asc' }]
        } else if (strategy === 'most_important') {
          where.status = 'LEARNING'
          orderBy = [{ rank: 'desc' }, { id: 'asc' }]
        } else if (strategy === 'review_learned') {
          where.status = 'LEARNED'
          orderBy = [{ rank: 'desc' }, { id: 'asc' }]
        }
      }

      const flashcards = await prisma.flashcard.findMany({
        where,
        orderBy,
        take: limit,
        include: {
          owner: true,
          tags: { include: { tag: true } }
        }
      })
      return flashcards
    }

    // Study mode: Interleaved top-ranked new cards (3:1 ratio with due cards)
    const baseWhere = {
      ownerId: dbUser.id,
      status: 'LEARNING',
      ...(excludeId ? { id: { not: excludeId } } : {}),
      ...(tagFilter ? {
        tags: {
          some: { tag: { abbreviation: tagFilter } }
        }
      } : {})
    }

    const commonInclude = {
      owner: true,
      tags: { include: { tag: true } }
    }

    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000)

    // Pool 1: Unreviewed fresh cards added in the last 24 hours (ranked highest first)
    const poolNewToday = await prisma.flashcard.findMany({
      where: {
        ...baseWhere,
        nextTestTime: null,
        createdAt: { gte: twentyFourHoursAgo }
      },
      orderBy: [
        { rank: 'desc' },
        { id: 'asc' }
      ],
      take: 30,
      include: commonInclude
    })

    let poolNew: typeof poolNewToday = []

    if (poolNewToday.length > 0) {
      // If freshly added unreviewed cards exist (within 24h), ONLY serve them (up to 30)
      poolNew = poolNewToday
    } else {
      // Otherwise, fallback to top-ranked older unreviewed cards
      poolNew = await prisma.flashcard.findMany({
        where: {
          ...baseWhere,
          nextTestTime: null,
          createdAt: { lt: twentyFourHoursAgo }
        },
        orderBy: [
          { rank: 'desc' },
          { id: 'asc' }
        ],
        take: 30,
        include: commonInclude
      })
    }


    // Pool 2: Top-ranked due review cards (nextTestTime <= NOW)
    const poolDue = await prisma.flashcard.findMany({
      where: {
        ...baseWhere,
        nextTestTime: { lte: new Date() }
      },
      orderBy: [
        { rank: 'desc' },
        { id: 'asc' }
      ],
      take: 10, // Counterpart for 3:1 ratio
      include: commonInclude
    })

    // Interleave pools using 3:1 ratio
    let flashcards = buildInterleavedQueue(poolNew, poolDue, { newRatio: 3, dueRatio: 1 })

    if (limit) {
      flashcards = flashcards.slice(0, limit)
    }

    return flashcards
  } catch (error) {
    console.error('Error fetching active flashcards:', error)
    throw createError({
      statusCode: 500,
      statusMessage: 'Failed to retrieve flashcards'
    })
  }
})
