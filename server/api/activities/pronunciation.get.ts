import { prisma } from '../../utils/prisma'
import { requireAuth } from '../../utils/auth'

export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)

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

    // Fetch all flashcards owned by user that have a valid pronunciation
    const allCards = await prisma.flashcard.findMany({
      where: {
        ownerId: dbUser.id,
        pronunciation: {
          not: null
        },
        status: {
          not: 'DELETED'
        }
      },
      include: {
        tags: {
          include: {
            tag: true
          }
        },
        activities: {
          where: {
            actionTaken: {
              in: ['PRONUNCIATION_KEEP_TAKING', 'PRONUNCIATION_LEARNED']
            }
          },
          orderBy: {
            whenActedUpon: 'desc'
          },
          take: 1
        }
      }
    })

    // Filter out empty pronunciations and 'fix' tag
    const validCards = allCards.filter(c => 
      c.pronunciation && 
      c.pronunciation.trim().length > 0 &&
      !c.tags?.some(t => t.tag.abbreviation.toLowerCase() === 'fix')
    )

    // Calculate metrics:
    // Learned: marked as LEARNED
    // Taken: taken at least once (pronunciationTimesTaken >= 1)
    // New: untested (pronunciationTimesTaken === 0 && pronunciationStatus !== 'LEARNED')
    const learned = validCards.filter(c => c.pronunciationStatus === 'LEARNED').length
    const taken = validCards.filter(c => (c.pronunciationTimesTaken ?? 0) >= 1).length
    const newCount = validCards.filter(c => (c.pronunciationTimesTaken ?? 0) === 0 && c.pronunciationStatus !== 'LEARNED').length

    // Build per-language counts for all / new / unlearned
    const countsByLanguage: Record<string, { all: number; new: number; unlearned: number }> = {}
    for (const c of validCards) {
      const lang = (c.backLanguage || 'unknown').toLowerCase()
      if (!countsByLanguage[lang]) {
        countsByLanguage[lang] = { all: 0, new: 0, unlearned: 0 }
      }
      countsByLanguage[lang].all++
      const isLearned = c.pronunciationStatus === 'LEARNED'
      const timesTaken = c.pronunciationTimesTaken ?? 0
      if (timesTaken === 0 && !isLearned) {
        countsByLanguage[lang].new++
      } else if (timesTaken >= 1 && !isLearned) {
        countsByLanguage[lang].unlearned++
      }
    }

    const query = getQuery(event)
    const langFilter = typeof query.lang === 'string' && query.lang.trim() ? query.lang.trim().toLowerCase() : null
    const modeFilter = typeof query.mode === 'string' && ['all', 'new', 'unlearned'].includes(query.mode)
      ? (query.mode as 'all' | 'new' | 'unlearned')
      : null

    let filteredCards = validCards
    if (langFilter) {
      filteredCards = filteredCards.filter(c => (c.backLanguage || '').toLowerCase() === langFilter)
    }
    if (modeFilter === 'new') {
      filteredCards = filteredCards.filter(c => (c.pronunciationTimesTaken ?? 0) === 0 && c.pronunciationStatus !== 'LEARNED')
    } else if (modeFilter === 'unlearned') {
      filteredCards = filteredCards.filter(c => (c.pronunciationTimesTaken ?? 0) >= 1 && c.pronunciationStatus !== 'LEARNED')
    }

    // Separate into new, testing (unlearned), and learned for consistent ordering
    const newCards = filteredCards.filter(c => (c.pronunciationTimesTaken ?? 0) === 0 && c.pronunciationStatus !== 'LEARNED')
    const testingCards = filteredCards.filter(c => (c.pronunciationTimesTaken ?? 0) >= 1 && c.pronunciationStatus !== 'LEARNED')
    const learnedCards = filteredCards.filter(c => c.pronunciationStatus === 'LEARNED')

    // Group 1: New untested cards sorted by rank descending (highest priority first)
    newCards.sort((a, b) => (b.rank ?? 2.5) - (a.rank ?? 2.5))

    // Group 2: Testing cards sorted by last tested time ascending (oldest tested first, newly tested at the back)
    testingCards.sort((a, b) => {
      const lastA = a.activities?.[0]?.whenActedUpon ? new Date(a.activities[0].whenActedUpon).getTime() : 0
      const lastB = b.activities?.[0]?.whenActedUpon ? new Date(b.activities[0].whenActedUpon).getTime() : 0
      if (lastA !== lastB) return lastA - lastB
      return (b.rank ?? 2.5) - (a.rank ?? 2.5)
    })

    // Group 3: Learned cards sorted by rank descending
    learnedCards.sort((a, b) => (b.rank ?? 2.5) - (a.rank ?? 2.5))

    const rawQueue = [...newCards, ...testingCards, ...learnedCards]

    // Strip internal activities relation before sending to client, preserving lastPronunciationActedAt for client sorting
    const practiceQueue = rawQueue.map(({ activities, ...card }) => ({
      ...card,
      lastPronunciationActedAt: activities?.[0]?.whenActedUpon
        ? new Date(activities[0].whenActedUpon).getTime()
        : 0
    }))

    return {
      metrics: {
        learned,
        taken,
        new: newCount,
        total: validCards.length
      },
      countsByLanguage,
      cards: practiceQueue
    }
  } catch (error: any) {
    if (error?.statusCode) throw error
    console.error('Error fetching pronunciation practice data:', error)
    throw createError({
      statusCode: 500,
      statusMessage: 'Failed to retrieve pronunciation practice data'
    })
  }
})
