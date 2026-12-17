import type { ProjectRepository, TagRepository } from '~/domain/content/content.ports'
import type { ProjectSnapshot, TagSnapshot } from '~/domain/content/project.entity'

import { Injectable } from '@nestjs/common'

import { Prisma, prisma } from '@libs/pg-dao'

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
}

@Injectable()
export class PrismaProjectRepository implements ProjectRepository {
  async create(project: ProjectSnapshot): Promise<boolean> {
    try {
      await prisma.project.create({ data: project })
      return true
    } catch (error) {
      if (isUniqueViolation(error)) return false
      throw error
    }
  }

  find(organizationId: string, id: string): Promise<ProjectSnapshot | null> {
    return prisma.project.findFirst({ where: { id, organizationId } })
  }

  list(organizationId: string): Promise<ProjectSnapshot[]> {
    return prisma.project.findMany({
      where: { organizationId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }]
    })
  }

  async update(organizationId: string, project: ProjectSnapshot): Promise<'updated' | 'missing' | 'duplicate'> {
    try {
      return await prisma.$transaction(async tx => {
        const result = await tx.project.updateMany({
          where: { id: project.id, organizationId },
          data: { name: project.name, color: project.color, sortOrder: project.sortOrder, updatedAt: project.updatedAt }
        })
        if (result.count !== 1) return 'missing'
        await tx.asset.updateMany({
          where: { projectId: project.id, organizationId },
          data: { updatedAt: project.updatedAt }
        })
        return 'updated'
      })
    } catch (error) {
      if (isUniqueViolation(error)) return 'duplicate'
      throw error
    }
  }

  async remove(organizationId: string, id: string, now: Date): Promise<boolean> {
    return prisma.$transaction(async tx => {
      // Stamp first: the delete clears project_id on these assets.
      await tx.asset.updateMany({ where: { projectId: id, organizationId }, data: { updatedAt: now } })
      const result = await tx.project.deleteMany({ where: { id, organizationId } })
      return result.count === 1
    })
  }
}

@Injectable()
export class PrismaTagRepository implements TagRepository {
  async create(tag: TagSnapshot): Promise<boolean> {
    try {
      await prisma.tag.create({ data: tag })
      return true
    } catch (error) {
      if (isUniqueViolation(error)) return false
      throw error
    }
  }

  find(organizationId: string, id: string): Promise<TagSnapshot | null> {
    return prisma.tag.findFirst({ where: { id, organizationId } })
  }

  list(organizationId: string): Promise<TagSnapshot[]> {
    return prisma.tag.findMany({ where: { organizationId }, orderBy: [{ name: 'asc' }, { id: 'asc' }] })
  }

  async update(organizationId: string, tag: TagSnapshot, now: Date): Promise<'updated' | 'missing' | 'duplicate'> {
    try {
      return await prisma.$transaction(async tx => {
        const result = await tx.tag.updateMany({
          where: { id: tag.id, organizationId },
          data: { name: tag.name, color: tag.color }
        })
        if (result.count !== 1) return 'missing'
        await tx.asset.updateMany({
          where: { organizationId, tags: { some: { tagId: tag.id, organizationId } } },
          data: { updatedAt: now }
        })
        return 'updated'
      })
    } catch (error) {
      if (isUniqueViolation(error)) return 'duplicate'
      throw error
    }
  }

  async remove(organizationId: string, id: string, now: Date): Promise<boolean> {
    return prisma.$transaction(async tx => {
      // Stamp first: the delete takes the asset links with it.
      await tx.asset.updateMany({
        where: { organizationId, tags: { some: { tagId: id, organizationId } } },
        data: { updatedAt: now }
      })
      const result = await tx.tag.deleteMany({ where: { id, organizationId } })
      return result.count === 1
    })
  }
}
