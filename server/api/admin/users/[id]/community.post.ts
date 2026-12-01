import { requireAdmin } from '../../../../utils/auth'
import { prisma } from '../../../../utils/prisma'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)
  const id = getRouterParam(event, 'id')
  const body = await readBody(event)

  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'User ID required' })
  }
  if (typeof body?.isCommunity !== 'boolean') {
    throw createError({ statusCode: 400, statusMessage: 'isCommunity boolean is required' })
  }

  const targetUser = await prisma.user.findUnique({
    where: { id },
    select: { id: true, isCommunity: true }
  })

  if (!targetUser) {
    throw createError({ statusCode: 404, statusMessage: 'User not found' })
  }

  const nextIsCommunity = body.isCommunity
  const dataToUpdate: Record<string, any> = {
    isCommunity: nextIsCommunity
  }

  if (targetUser.isCommunity && !nextIsCommunity) {
    // Switched from Community -> Private by admin
    dataToUpdate.switchedToPrivateNotice = true
    dataToUpdate.switchedToPrivateModalPending = true
  } else if (!targetUser.isCommunity && nextIsCommunity) {
    // Switched from Private -> Community by admin
    dataToUpdate.switchedToPrivateNotice = false
    dataToUpdate.switchedToPrivateModalPending = false
  }

  const updated = await prisma.user.update({
    where: { id },
    data: dataToUpdate,
    select: {
      id: true,
      firstName: true,
      points: true,
      isCommunity: true
    }
  })

  return {
    id: updated.id,
    firstName: updated.firstName || 'User',
    points: updated.points ?? 0,
    isCommunity: Boolean(updated.isCommunity)
  }
})
