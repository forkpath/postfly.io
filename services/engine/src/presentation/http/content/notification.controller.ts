import type { AuthenticatedSession } from './content.presenter'
import type { ListNotificationsRes, MarkNotificationsReadRes, PushDeviceRes } from '@libs/asset-contract'

import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, UseFilters } from '@nestjs/common'
import { CommandBus, QueryBus } from '@nestjs/cqrs'

import { Session } from '@libs/auth-server/nest'

import {
  ListNotificationsQuery,
  MarkNotificationsReadCommand,
  RegisterPushDeviceCommand,
  RemovePushDeviceCommand
} from '~/application/commands/content/notification.cqrs'

import {
  ListNotificationsDto,
  MarkNotificationsReadDto,
  OrganizationParamsDto,
  RegisterPushDeviceDto,
  RemovePushDeviceDto
} from './content.dto'
import { ContentFilter } from './content.filter'
import { contentScope, presentNotification } from './content.presenter'

/** What a person was told about their finished jobs in one organization; each sees only their own. */
@Controller('organizations/:organizationId/notifications')
@UseFilters(ContentFilter)
export class NotificationController {
  constructor(
    @Inject(CommandBus) private readonly commands: CommandBus,
    @Inject(QueryBus) private readonly queries: QueryBus
  ) {}

  @Get()
  async list(
    @Session() session: AuthenticatedSession,
    @Param() params: OrganizationParamsDto,
    @Query() query: ListNotificationsDto
  ): Promise<ListNotificationsRes> {
    const page = await this.queries.execute(new ListNotificationsQuery(contentScope(session, params), query))
    return { items: page.items.map(presentNotification), nextCursor: page.nextCursor, unread: page.unread }
  }

  @Post('read')
  @HttpCode(200)
  markRead(
    @Session() session: AuthenticatedSession,
    @Param() params: OrganizationParamsDto,
    @Body() input: MarkNotificationsReadDto
  ): Promise<MarkNotificationsReadRes> {
    return this.commands.execute(new MarkNotificationsReadCommand(contentScope(session, params), input.ids))
  }
}

/** The phones of the signed-in person. Not under an organization: a phone follows the person. */
@Controller('push-devices')
@UseFilters(ContentFilter)
export class PushDeviceController {
  constructor(@Inject(CommandBus) private readonly commands: CommandBus) {}

  @Post()
  @HttpCode(200)
  register(@Session() session: AuthenticatedSession, @Body() input: RegisterPushDeviceDto): Promise<PushDeviceRes> {
    return this.commands.execute(new RegisterPushDeviceCommand(session.user.id, input))
  }

  @Post('remove')
  @HttpCode(200)
  remove(@Session() session: AuthenticatedSession, @Body() input: RemovePushDeviceDto): Promise<PushDeviceRes> {
    return this.commands.execute(new RemovePushDeviceCommand(session.user.id, input.token))
  }
}
