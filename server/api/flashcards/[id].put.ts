import { prisma } from '../../utils/prisma'
import { requireAuth } from '../../utils/auth'

export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  const id = getRouterParam(event, 'id')
  const body = await readBody(event)

  if (!id) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Missing flashcard ID'
    })
  }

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

    // Ensure the card exists and is owned by the user
    const flashcard = await prisma.flashcard.findFirst({
      where: {
        id,
        ownerId: dbUser.id
      }
    })

    if (!flashcard) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Access denied: You do not own this flashcard'
      })
    }

    // Determine the actionTaken and actionDetails for activity logging
    const sourceLabel = typeof body.source === 'string' && body.source.trim() ? body.source.trim() : null
    let actionTaken = 'EDITED'
    let actionDetails: string | null = null

    if (body.status === 'DELETED') {
      actionTaken = 'MARKED_AS_DELETED'
      actionDetails = sourceLabel ? `Deleted (${sourceLabel})` : 'Deleted'
    } else if (body.status === 'PARKED') {
      actionTaken = 'MARKED_AS_PARKED'
      actionDetails = sourceLabel ? `Parked (${sourceLabel})` : 'Parked'
    } else if (body.status === 'LEARNED') {
      actionTaken = 'MARKED_AS_LEARNED'
      actionDetails = sourceLabel ? `Marked as learned (${sourceLabel})` : 'Marked as learned'
    } else if (body.status === 'LEARNING' && body.nextTestTime === null) {
      actionTaken = 'MARKED_AS_NEW'
      actionDetails = sourceLabel ? `Reset to new (${sourceLabel})` : 'Reset to new'
    } else if (body.status === 'LEARNING' && body.nextTestTime !== undefined) {
      actionTaken = 'MARKED_AS_TESTING'
      actionDetails = sourceLabel ? `Marked as testing (${sourceLabel})` : 'Marked as testing'
    } else if (body.status === 'LEARNING' && flashcard.status !== 'LEARNING') {
      actionTaken = 'MARKED_AS_TESTING'
      actionDetails = sourceLabel ? `Changed to testing (${sourceLabel})` : 'Changed to testing'
    } else if (body.front !== undefined || body.back !== undefined || body.pronunciation !== undefined || body.memoryHook !== undefined || body.mnemonic !== undefined) {
      actionTaken = 'EDITED'
      actionDetails = sourceLabel ? `Edited (${sourceLabel})` : 'Edited card details'
    } else if (body.rank !== undefined) {
      actionTaken = 'RANK_UPDATED'
      actionDetails = `Rank updated to ${body.rank}`
    }

    const cleanText = (val: any) => typeof val === 'string' ? val.trim().replace(/\s+/g, ' ') : val

    let nextTestTimeUpdate: Date | null | undefined = undefined
    if (body.nextTestTime === null) {
      nextTestTimeUpdate = null
    } else if (body.nextTestTime === 'now') {
      nextTestTimeUpdate = new Date()
    } else if (typeof body.nextTestTime === 'string' && body.nextTestTime.trim()) {
      const parsed = new Date(body.nextTestTime)
      if (!isNaN(parsed.getTime())) nextTestTimeUpdate = parsed
    }

    // Update the Flashcard directly
    const updatedFlashcard = await prisma.flashcard.update({
      where: { id },
      data: {
        ...(body.front !== undefined ? { front: cleanText(body.front) } : {}),
        ...(body.back !== undefined ? { back: cleanText(body.back) } : {}),
        ...(body.pronunciation !== undefined ? { pronunciation: cleanText(body.pronunciation) || null } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        ...(nextTestTimeUpdate !== undefined ? { nextTestTime: nextTestTimeUpdate } : {}),
        ...(body.rank !== undefined ? { rank: body.rank } : {}),
        ...(body.memoryHook !== undefined ? { memoryHook: cleanText(body.memoryHook) || null } : 
           body.mnemonic !== undefined ? { memoryHook: cleanText(body.mnemonic) || null } : {})
      },
      include: {
        owner: true,
        tags: {
          include: {
            tag: true
          }
        }
      }
    })

    // Log user activity
    await prisma.userFlashcardActivity.create({
      data: {
        userId: dbUser.id,
        flashcardId: id,
        actionTaken,
        actionDetails
      }
    })

    return updatedFlashcard
  } catch (error) {
    console.error('Error updating flashcard:', error)
    throw createError({
      statusCode: 500,
      statusMessage: 'Failed to update flashcard'
    })
  }
})
