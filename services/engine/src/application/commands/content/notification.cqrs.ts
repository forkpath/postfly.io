import type { PushPlatform } from '@libs/asset-contract'
import type { ContentScope } from '~/application/use-cases/content/content-access'
import type { NotificationPage } from '~/application/use-cases/content/notification.use-cases'
import type { PageRequest } from '~/domain/content/content.ports'

import { Inject } from '@nestjs/common'
import { Command, CommandHandler, ICommandHandler, IQueryHandler, Query, QueryHandler } from '@nestjs/cqrs'

import { NotificationUseCases } from '~/application/use-cases/content/notification.use-cases'

export class ListNotificationsQuery extends Query<NotificationPage> {
  constructor(
    readonly scope: ContentScope,
    readonly page: PageRequest
  ) {
    super()
  }
}
export class MarkNotificationsReadCommand extends Command<{ unread: number }> {
  constructor(
    readonly scope: ContentScope,
    readonly ids: readonly string[] | undefined
  ) {
    super()
  }
}
export class RegisterPushDeviceCommand extends Command<{ registered: boolean }> {
  constructor(
    readonly userId: string,
    readonly input: { token: string; platform: PushPlatform; locale?: string }
  ) {
    super()
  }
}
export class RemovePushDeviceCommand extends Command<{ registered: boolean }> {
  constructor(
    readonly userId: string,
    readonly token: string
  ) {
    super()
  }
}

@QueryHandler(ListNotificationsQuery)
export class ListNotificationsHandler implements IQueryHandler<ListNotificationsQuery> {
  constructor(@Inject(NotificationUseCases) private readonly useCases: NotificationUseCases) {}
  execute(query: ListNotificationsQuery) {
    return this.useCases.list(query.scope, query.page)
  }
}
@CommandHandler(MarkNotificationsReadCommand)
export class MarkNotificationsReadHandler implements ICommandHandler<MarkNotificationsReadCommand> {
  constructor(@Inject(NotificationUseCases) private readonly useCases: NotificationUseCases) {}
  execute(command: MarkNotificationsReadCommand) {
    return this.useCases.markRead(command.scope, command.ids)
  }
}
@CommandHandler(RegisterPushDeviceCommand)
export class RegisterPushDeviceHandler implements ICommandHandler<RegisterPushDeviceCommand> {
  constructor(@Inject(NotificationUseCases) private readonly useCases: NotificationUseCases) {}
  execute(command: RegisterPushDeviceCommand) {
    return this.useCases.registerDevice(command.userId, command.input)
  }
}
@CommandHandler(RemovePushDeviceCommand)
export class RemovePushDeviceHandler implements ICommandHandler<RemovePushDeviceCommand> {
  constructor(@Inject(NotificationUseCases) private readonly useCases: NotificationUseCases) {}
  execute(command: RemovePushDeviceCommand) {
    return this.useCases.removeDevice(command.userId, command.token)
  }
}

export const NOTIFICATION_HANDLERS = [
  ListNotificationsHandler,
  MarkNotificationsReadHandler,
  RegisterPushDeviceHandler,
  RemovePushDeviceHandler
]
