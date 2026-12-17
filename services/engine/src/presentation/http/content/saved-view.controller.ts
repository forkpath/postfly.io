import type { AuthenticatedSession } from './content.presenter'
import type { ListSavedViewsRes, SavedView } from '@libs/asset-contract'

import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, UseFilters } from '@nestjs/common'
import { CommandBus, QueryBus } from '@nestjs/cqrs'

import { Session } from '@libs/auth-server/nest'

import {
  CreateSavedViewCommand,
  DeleteSavedViewCommand,
  UpdateSavedViewCommand
} from '~/application/commands/content/content.commands'
import { ListSavedViewsQuery } from '~/application/queries/content/content.queries'

import { CreateSavedViewDto, EntityParamsDto, OrganizationParamsDto, UpdateSavedViewDto } from './content.dto'
import { ContentFilter } from './content.filter'
import { contentScope, presentSavedView } from './content.presenter'

/** Saved Library filters ("smart views"); each user sees only their own. */
@Controller('organizations/:organizationId/views')
@UseFilters(ContentFilter)
export class SavedViewController {
  constructor(
    @Inject(CommandBus) private readonly commands: CommandBus,
    @Inject(QueryBus) private readonly queries: QueryBus
  ) {}

  @Post()
  async create(
    @Session() session: AuthenticatedSession,
    @Param() params: OrganizationParamsDto,
    @Body() input: CreateSavedViewDto
  ): Promise<SavedView> {
    return presentSavedView(
      await this.commands.execute(new CreateSavedViewCommand(contentScope(session, params), input))
    )
  }

  @Get()
  async list(
    @Session() session: AuthenticatedSession,
    @Param() params: OrganizationParamsDto
  ): Promise<ListSavedViewsRes> {
    const items = await this.queries.execute(new ListSavedViewsQuery(contentScope(session, params)))
    return { items: items.map(presentSavedView) }
  }

  @Patch(':id')
  async update(
    @Session() session: AuthenticatedSession,
    @Param() params: EntityParamsDto,
    @Body() input: UpdateSavedViewDto
  ): Promise<SavedView> {
    return presentSavedView(
      await this.commands.execute(new UpdateSavedViewCommand(contentScope(session, params), params.id, input))
    )
  }

  @Delete(':id')
  remove(@Session() session: AuthenticatedSession, @Param() params: EntityParamsDto): Promise<{ id: string }> {
    return this.commands.execute(new DeleteSavedViewCommand(contentScope(session, params), params.id))
  }
}
