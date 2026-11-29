import crypto from 'crypto'
import { prisma } from '../../utils/prisma'
import { requireAuth } from '../../utils/auth'
import { calculateOptimalRank } from '../../utils/rank-config'
import { identifyLanguage } from '../../utils/language-identifier'
import { cleanTrailingPunctuation, normalizeFirstLetterCapitalization } from '../../utils/import-service'

// Creates a single flashcard from a phrase in the correction journal, using the same
// defaults/cleanup as flashcards created by the import service (status LEARNING,
// IMPORTED activity, default rank from calculateOptimalRank, duplicate check).
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event)
  const body = await readBody(event)

  const dbUser = await prisma.user.findUnique({ where: { email: user.email } })
  if (!dbUser) {
    throw createError({ statusCode: 404, statusMessage: 'User not found' })
  }

  const backLanguage = identifyLanguage(String(body?.language || ''))
  if (!backLanguage) {
    throw createError({ statusCode: 400, statusMessage: 'Unknown language' })
  }
  const frontLanguage = identifyLanguage(String(body?.frontLanguage || dbUser.sourceLanguage || 'en')) || 'en'

  let front = String(body?.front || '').trim()
  let back = String(body?.back || '').trim()
  if (frontLanguage === 'es') front = front.replace(/[¿¡]/g, '').trim()
  if (backLanguage === 'es') back = back.replace(/[¿¡]/g, '').trim()
  front = normalizeFirstLetterCapitalization(cleanTrailingPunctuation(front.replace(/\*/g, '')))
  back = normalizeFirstLetterCapitalization(cleanTrailingPunctuation(back))

  // Match import-service: if target phrase (back) is one word, wrap with asterisks
  const cleanBack = back.replace(/\*/g, '').trim()
  if (cleanBack.length > 0 && !/\s/.test(cleanBack)) {
    back = `*${cleanBack}*`
  }

  if (!front || !back) {
    throw createError({ statusCode: 400, statusMessage: 'Front and back are required' })
  }
  if (front.toLowerCase() === back.toLowerCase()) {
    throw createError({ statusCode: 400, statusMessage: 'Front and back are identical' })
  }

  const existing = await prisma.flashcard.findMany({
    where: { ownerId: dbUser.id, status: { not: 'DELETED' } },
    select: { front: true, back: true }
  })
  const key = `${front.toLowerCase()}|${back.toLowerCase()}`
  if (existing.some(c => `${c.front.trim().toLowerCase()}|${c.back.trim().toLowerCase()}` === key)) {
    throw createError({ statusCode: 409, statusMessage: 'Already exists in your cards database (duplicate)' })
  }

  const parsedRank = Number(body?.rank)
  const rank = Number.isFinite(parsedRank) ? parsedRank : calculateOptimalRank(front)
  const flashcardId = crypto.randomUUID()

  await prisma.$transaction(async (tx) => {
    await tx.flashcard.create({
      data: {
        id: flashcardId,
        ownerId: dbUser.id,
        front,
        back,
        frontLanguage,
        backLanguage,
        pronunciation: null,
        memoryHook: null,
        status: 'LEARNING',
        rank
      }
    })
    await tx.userFlashcardActivity.create({
      data: {
        id: crypto.randomUUID(),
        userId: dbUser.id,
        flashcardId,
        actionTaken: 'IMPORTED',
        actionDetails: 'Created from correction journal'
      }
    })
  })

  return { id: flashcardId, front, back, frontLanguage, backLanguage, rank }
})
