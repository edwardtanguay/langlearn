import { prisma } from '../../../utils/prisma'
import { requireAuth } from '../../../utils/auth'

export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  const id = getRouterParam(event, 'id')

  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'Missing flashcard ID' })
  }

  try {
    const dbUser = (await prisma.user.findUnique({ where: { id: user.dbId || user.id } }))
      || (user.email ? await prisma.user.findUnique({ where: { email: user.email } }) : null)
    if (!dbUser) {
      throw createError({ statusCode: 404, statusMessage: 'User not found' })
    }

    const flashcard = await prisma.flashcard.findFirst({
      where: { id, ownerId: dbUser.id },
      select: {
        id: true,
        createdAt: true,
        status: true,
        nextTestTime: true
      }
    })

    if (!flashcard) {
      throw createError({ statusCode: 403, statusMessage: 'Access denied' })
    }

    const activities = await prisma.userFlashcardActivity.findMany({
      where: { flashcardId: id, userId: dbUser.id },
      orderBy: { whenActedUpon: 'desc' },
      take: 50,
      select: {
        id: true,
        whenActedUpon: true,
        actionTaken: true,
        actionDetails: true
      }
    })

    return {
      createdAt: flashcard.createdAt,
      status: flashcard.status,
      nextTestTime: flashcard.nextTestTime,
      activities
    }
  } catch (error: any) {
    if (error?.statusCode) throw error
    console.error('Failed to fetch flashcard history:', error)
    throw createError({ statusCode: 500, statusMessage: 'Failed to fetch flashcard history' })
  }
})
