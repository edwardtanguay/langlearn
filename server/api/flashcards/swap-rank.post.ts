import { prisma } from '../../utils/prisma'
import { requireAuth } from '../../utils/auth'

export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  const body = await readBody(event)

  const higherCardId = typeof body?.higherCardId === 'string' ? body.higherCardId : ''
  const lowerCardId = typeof body?.lowerCardId === 'string' ? body.lowerCardId : ''

  if (!higherCardId || !lowerCardId || higherCardId === lowerCardId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'higherCardId and lowerCardId must be two distinct flashcard IDs'
    })
  }

  try {
    const dbUser = (await prisma.user.findUnique({
      where: { id: user.dbId || user.id }
    })) || (user.email ? await prisma.user.findUnique({
      where: { email: user.email }
    }) : null)

    if (!dbUser) {
      throw createError({ statusCode: 404, statusMessage: 'User not found' })
    }

    const cards = await prisma.flashcard.findMany({
      where: {
        id: { in: [higherCardId, lowerCardId] },
        ownerId: dbUser.id,
        status: { not: 'DELETED' }
      },
      select: { id: true, rank: true }
    })

    const higherCard = cards.find(c => c.id === higherCardId)
    const lowerCard = cards.find(c => c.id === lowerCardId)

    if (!higherCard || !lowerCard) {
      throw createError({
        statusCode: 404,
        statusMessage: 'One or both flashcards not found'
      })
    }

    let newHigherRank: number
    let newLowerRank: number

    if (higherCard.rank < lowerCard.rank) {
      // Standard swap: higherCard takes lowerCard's higher rank and vice versa
      newHigherRank = lowerCard.rank
      newLowerRank = higherCard.rank
    } else if (higherCard.rank === lowerCard.rank) {
      // Equal ranks: nudge apart within [0, 5] so the new ordering persists
      const eps = 0.0001
      if (higherCard.rank + eps <= 5) {
        newHigherRank = parseFloat(Math.min(5, higherCard.rank + eps).toFixed(6))
        newLowerRank = lowerCard.rank
      } else {
        newHigherRank = higherCard.rank
        newLowerRank = parseFloat(Math.max(0, lowerCard.rank - eps).toFixed(6))
      }
    } else {
      // Already strictly higher (e.g., tie-break edge case)
      newHigherRank = higherCard.rank
      newLowerRank = lowerCard.rank
    }

    await prisma.$transaction([
      prisma.flashcard.update({
        where: { id: higherCardId },
        data: { rank: newHigherRank }
      }),
      prisma.flashcard.update({
        where: { id: lowerCardId },
        data: { rank: newLowerRank }
      })
    ])

    return {
      ok: true,
      cards: [
        { id: higherCardId, rank: newHigherRank },
        { id: lowerCardId, rank: newLowerRank }
      ]
    }
  } catch (error: any) {
    if (error.statusCode) throw error
    console.error('Failed to swap flashcard ranks:', error)
    throw createError({
      statusCode: 500,
      statusMessage: 'Failed to swap flashcard ranks'
    })
  }
})
