import type { ContentAccess, ContentScope } from './content-access'
import type { PushPlatform } from '@libs/asset-contract'
import type {
  NotificationRepository,
  NotificationView,
  Page,
  PageRequest,
  PushDeviceRepository
} from '~/domain/content/content.ports'

export interface NotificationPage extends Page<NotificationView> {
  unread: number
}

/**
 * What a person is told about their finished jobs, and the phones that are told. Notifications are
 * read inside one organization and only by the person they were written for; a phone belongs to
 * the person signed in on it, whatever organization they are looking at.
 */
export class NotificationUseCases {
  constructor(
    private readonly notifications: NotificationRepository,
    private readonly devices: PushDeviceRepository,
    private readonly access: ContentAccess,
    private readonly now: () => Date
  ) {}

  async list(scope: ContentScope, page: PageRequest): Promise<NotificationPage> {
    await this.access.authorize(scope, 'read')
    const [listed, unread] = await Promise.all([
      this.notifications.list(scope.organizationId, scope.userId, page),
      this.notifications.unread(scope.organizationId, scope.userId)
    ])
    return { ...listed, unread }
  }

  async markRead(scope: ContentScope, ids: readonly string[] | undefined): Promise<{ unread: number }> {
    await this.access.authorize(scope, 'read')
    await this.notifications.markRead(scope.organizationId, scope.userId, ids, this.now())
    return { unread: await this.notifications.unread(scope.organizationId, scope.userId) }
  }

  async registerDevice(
    userId: string,
    input: { token: string; platform: PushPlatform; locale?: string }
  ): Promise<{ registered: boolean }> {
    await this.devices.save(
      { userId, token: input.token, platform: input.platform, locale: input.locale ?? null },
      this.now()
    )
    return { registered: true }
  }

  /** Signing out on a phone stops its pushes. Removing a token that is not yours changes nothing. */
  async removeDevice(userId: string, token: string): Promise<{ registered: boolean }> {
    await this.devices.remove(userId, token)
    return { registered: false }
  }
}
