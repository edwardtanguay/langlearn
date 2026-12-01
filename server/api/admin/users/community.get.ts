import { requireAdmin } from '../../../utils/auth'
import { prisma } from '../../../utils/prisma'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  const users = await prisma.user.findMany({
    select: {
      id: true,
      firstName: true,
      points: true,
      isCommunity: true
    },
    orderBy: [
      { isCommunity: 'desc' },
      { points: 'desc' },
      { firstName: 'asc' }
    ]
  })

  return users.map(u => ({
    id: u.id,
    firstName: u.firstName || 'User',
    points: u.points ?? 0,
    isCommunity: Boolean(u.isCommunity)
  }))
})
