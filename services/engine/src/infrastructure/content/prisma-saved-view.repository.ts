import type { SavedViewRepository } from '~/domain/content/content.ports'
import type { SavedViewSnapshot } from '~/domain/content/saved-view.entity'

import { Injectable } from '@nestjs/common'

import { savedViewFilterSchema } from '@libs/asset-contract'
import { Prisma, prisma } from '@libs/pg-dao'

type Row = Prisma.SavedViewGetPayload<object>

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
}

function toView(row: Row): SavedViewSnapshot {
  // A stored filter this code did not write must fail loudly, not be coerced.
  return { ...row, filter: savedViewFilterSchema.parse(row.filter) }
}

@Injectable()
export class PrismaSavedViewRepository implements SavedViewRepository {
  async create(view: SavedViewSnapshot, limit: number): Promise<SavedViewSnapshot | 'duplicate' | 'limit'> {
    try {
      return await prisma.$transaction(async tx => {
        const held = await tx.savedView.count({
          where: { organizationId: view.organizationId, userId: view.userId }
        })
        if (held >= limit) return 'limit'
        const stored = { ...view, sortOrder: held }
        await tx.savedView.create({ data: stored })
        return stored
      })
    } catch (error) {
      if (isUniqueViolation(error)) return 'duplicate'
      throw error
    }
  }

  async find(organizationId: string, userId: string, id: string): Promise<SavedViewSnapshot | null> {
    const row = await prisma.savedView.findFirst({ where: { id, organizationId, userId } })
    return row ? toView(row) : null
  }

  async list(organizationId: string, userId: string): Promise<SavedViewSnapshot[]> {
    const rows = await prisma.savedView.findMany({
      where: { organizationId, userId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }]
    })
    return rows.map(toView)
  }

  async update(view: SavedViewSnapshot): Promise<'updated' | 'missing' | 'duplicate'> {
    try {
      const result = await prisma.savedView.updateMany({
        where: { id: view.id, organizationId: view.organizationId, userId: view.userId },
        data: { name: view.name, filter: view.filter, sortOrder: view.sortOrder, updatedAt: view.updatedAt }
      })
      return result.count === 1 ? 'updated' : 'missing'
    } catch (error) {
      if (isUniqueViolation(error)) return 'duplicate'
      throw error
    }
  }

  async remove(organizationId: string, userId: string, id: string): Promise<boolean> {
    const result = await prisma.savedView.deleteMany({ where: { id, organizationId, userId } })
    return result.count === 1
  }
}
