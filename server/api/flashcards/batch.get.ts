import { prisma } from '../../utils/prisma'
import { requireAuth } from '../../utils/auth'

export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  const query = getQuery(event)
  const strategy = (query.strategy as string) || 'last_imported'
  const language = (query.language as string) || ''
  const excludeIdsParam = (query.excludeIds as string) || ''
  const tagParam = ((query.tag as string) || '').trim()
  const tagFilter = ((query.tagFilter as string) || 'unlearned').trim().toLowerCase()

  try {
    const dbUser = (await prisma.user.findUnique({
      where: { id: user.dbId || user.id }
    })) || (user.email ? await prisma.user.findUnique({
      where: { email: user.email }
    }) : null)

    if (!dbUser) {
      throw createError({
        statusCode: 404,
        statusMessage: 'User not found'
      })
    }

    const defaultLimit = (dbUser.testingGroupSize && dbUser.testingGroupSize !== 10) ? dbUser.testingGroupSize : 7
    const limitParam = parseInt(query.limit as string, 10)
    const limit = !isNaN(limitParam) && limitParam > 0 ? Math.min(limitParam, 50) : defaultLimit

    const excludeIds = excludeIdsParam
      ? excludeIdsParam.split(',').map((s) => s.trim()).filter(Boolean)
      : []

    const baseWhere: any = {
      ownerId: dbUser.id,
      ...(excludeIds.length > 0 ? { id: { notIn: excludeIds } } : {})
    }

    if (language && language !== 'all') {
      baseWhere.backLanguage = {
        equals: language
      }
    }

    let where: any = { ...baseWhere }
    let orderBy: any = [{ rank: 'desc' }, { id: 'asc' }]

    if (tagParam) {
      where.status = tagFilter === 'all' ? { in: ['LEARNING', 'LEARNED'] } : 'LEARNING'
      where.tags = {
        some: {
          tag: {
            abbreviation: tagParam
          }
        }
      }
      orderBy = [{ rank: 'desc' }, { id: 'asc' }]
    } else if (strategy === 'all') {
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
    } else {
      where.status = 'LEARNING'
      orderBy = [{ rank: 'desc' }, { id: 'asc' }]
    }

    let flashcards = await prisma.flashcard.findMany({
      where,
      orderBy,
      take: limit,
      include: {
        owner: true,
        tags: { include: { tag: true } }
      }
    })

    // If last_imported cards ran out, automatically test cards that are still open and were not marked as learned
    if (!tagParam && strategy === 'last_imported' && flashcards.length === 0) {
      delete where.nextTestTime
      where.status = 'LEARNING'
      orderBy = [{ rank: 'desc' }, { id: 'asc' }]
      flashcards = await prisma.flashcard.findMany({
        where,
        orderBy,
        take: limit,
        include: {
          owner: true,
          tags: { include: { tag: true } }
        }
      })
    }

    // If excludeIds caused too few cards, fallback without excludeIds to satisfy the batch
    if (flashcards.length < limit && excludeIds.length > 0) {
      delete where.id
      const fallbackCards = await prisma.flashcard.findMany({
        where,
        orderBy,
        take: limit,
        include: {
          owner: true,
          tags: { include: { tag: true } }
        }
      })
      return fallbackCards
    }

    return flashcards
  } catch (error: any) {
    if (error.statusCode) throw error
    console.error('Error fetching flashcard batch:', error)
    throw createError({
      statusCode: 500,
      statusMessage: 'Failed to retrieve flashcard batch'
    })
  }
})
