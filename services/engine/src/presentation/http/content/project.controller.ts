import type { AuthenticatedSession } from './content.presenter'
import type { ListProjectsRes, ListTagsRes, Project, Tag } from '@libs/asset-contract'

import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, UseFilters } from '@nestjs/common'
import { CommandBus, QueryBus } from '@nestjs/cqrs'

import { Session } from '@libs/auth-server/nest'

import {
  CreateProjectCommand,
  CreateTagCommand,
  DeleteProjectCommand,
  DeleteTagCommand,
  UpdateProjectCommand,
  UpdateTagCommand
} from '~/application/commands/content/content.commands'
import { ListProjectsQuery, ListTagsQuery } from '~/application/queries/content/content.queries'

import {
  CreateProjectDto,
  CreateTagDto,
  EntityParamsDto,
  OrganizationParamsDto,
  UpdateProjectDto,
  UpdateTagDto
} from './content.dto'
import { ContentFilter } from './content.filter'
import { contentScope, presentProject, presentTag } from './content.presenter'

@Controller('organizations/:organizationId/projects')
@UseFilters(ContentFilter)
export class ProjectController {
  constructor(
    @Inject(CommandBus) private readonly commands: CommandBus,
    @Inject(QueryBus) private readonly queries: QueryBus
  ) {}

  @Post()
  async create(
    @Session() session: AuthenticatedSession,
    @Param() params: OrganizationParamsDto,
    @Body() input: CreateProjectDto
  ): Promise<Project> {
    return presentProject(await this.commands.execute(new CreateProjectCommand(contentScope(session, params), input)))
  }

  @Get()
  async list(
    @Session() session: AuthenticatedSession,
    @Param() params: OrganizationParamsDto
  ): Promise<ListProjectsRes> {
    const items = await this.queries.execute(new ListProjectsQuery(contentScope(session, params)))
    return { items: items.map(presentProject) }
  }

  @Patch(':id')
  async update(
    @Session() session: AuthenticatedSession,
    @Param() params: EntityParamsDto,
    @Body() input: UpdateProjectDto
  ): Promise<Project> {
    return presentProject(
      await this.commands.execute(new UpdateProjectCommand(contentScope(session, params), params.id, input))
    )
  }

  @Delete(':id')
  remove(@Session() session: AuthenticatedSession, @Param() params: EntityParamsDto): Promise<{ id: string }> {
    return this.commands.execute(new DeleteProjectCommand(contentScope(session, params), params.id))
  }
}

@Controller('organizations/:organizationId/tags')
@UseFilters(ContentFilter)
export class TagController {
  constructor(
    @Inject(CommandBus) private readonly commands: CommandBus,
    @Inject(QueryBus) private readonly queries: QueryBus
  ) {}

  @Post()
  async create(
    @Session() session: AuthenticatedSession,
    @Param() params: OrganizationParamsDto,
    @Body() input: CreateTagDto
  ): Promise<Tag> {
    return presentTag(await this.commands.execute(new CreateTagCommand(contentScope(session, params), input)))
  }

  @Get()
  async list(@Session() session: AuthenticatedSession, @Param() params: OrganizationParamsDto): Promise<ListTagsRes> {
    const items = await this.queries.execute(new ListTagsQuery(contentScope(session, params)))
    return { items: items.map(presentTag) }
  }

  @Patch(':id')
  async update(
    @Session() session: AuthenticatedSession,
    @Param() params: EntityParamsDto,
    @Body() input: UpdateTagDto
  ): Promise<Tag> {
    return presentTag(
      await this.commands.execute(new UpdateTagCommand(contentScope(session, params), params.id, input))
    )
  }

  @Delete(':id')
  remove(@Session() session: AuthenticatedSession, @Param() params: EntityParamsDto): Promise<{ id: string }> {
    return this.commands.execute(new DeleteTagCommand(contentScope(session, params), params.id))
  }
}
