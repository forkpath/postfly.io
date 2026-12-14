import { PROJECT_NAME_MAX_LENGTH, TAG_NAME_MAX_LENGTH } from '@libs/asset-contract'

import { ContentName } from './content-name.vo'
import { ContentError } from './content.error'

const COLOR = /^#[0-9a-fA-F]{6}$/

function color(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  if (!COLOR.test(value)) throw new ContentError('invalid', 'invalid_color')
  return value.toUpperCase()
}

export interface ProjectSnapshot {
  id: string
  organizationId: string
  userId: string
  name: string
  color: string | null
  sortOrder: number
  createdAt: Date
  updatedAt: Date
}

export interface ProjectChanges {
  name?: string
  color?: string | null
  sortOrder?: number
}

export class Project {
  private constructor(private readonly state: ProjectSnapshot) {}

  static restore(state: ProjectSnapshot): Project {
    return new Project({ ...state })
  }

  static create(input: {
    id: string
    organizationId: string
    userId: string
    name: string
    color?: string | null
    now: Date
  }): Project {
    return new Project({
      id: input.id,
      organizationId: input.organizationId,
      userId: input.userId,
      name: ContentName.create(input.name, PROJECT_NAME_MAX_LENGTH).value,
      color: color(input.color),
      sortOrder: 0,
      createdAt: input.now,
      updatedAt: input.now
    })
  }

  revise(changes: ProjectChanges, now: Date): Project {
    if (changes.name === undefined && changes.color === undefined && changes.sortOrder === undefined) {
      throw new ContentError('invalid', 'no_changes')
    }
    if (changes.sortOrder !== undefined && !Number.isSafeInteger(changes.sortOrder)) {
      throw new ContentError('invalid', 'invalid_sort_order')
    }
    return new Project({
      ...this.state,
      name:
        changes.name === undefined ? this.state.name : ContentName.create(changes.name, PROJECT_NAME_MAX_LENGTH).value,
      color: changes.color === undefined ? this.state.color : color(changes.color),
      sortOrder: changes.sortOrder ?? this.state.sortOrder,
      updatedAt: now
    })
  }

  snapshot(): ProjectSnapshot {
    return { ...this.state }
  }
}

export interface TagSnapshot {
  id: string
  organizationId: string
  userId: string
  name: string
  color: string | null
  createdAt: Date
}

export interface TagChanges {
  name?: string
  color?: string | null
}

export class Tag {
  private constructor(private readonly state: TagSnapshot) {}

  static restore(state: TagSnapshot): Tag {
    return new Tag({ ...state })
  }

  static create(input: {
    id: string
    organizationId: string
    userId: string
    name: string
    color?: string | null
    now: Date
  }): Tag {
    return new Tag({
      id: input.id,
      organizationId: input.organizationId,
      userId: input.userId,
      name: ContentName.create(input.name, TAG_NAME_MAX_LENGTH).value,
      color: color(input.color),
      createdAt: input.now
    })
  }

  revise(changes: TagChanges): Tag {
    if (changes.name === undefined && changes.color === undefined) throw new ContentError('invalid', 'no_changes')
    return new Tag({
      ...this.state,
      name: changes.name === undefined ? this.state.name : ContentName.create(changes.name, TAG_NAME_MAX_LENGTH).value,
      color: changes.color === undefined ? this.state.color : color(changes.color)
    })
  }

  snapshot(): TagSnapshot {
    return { ...this.state }
  }
}
