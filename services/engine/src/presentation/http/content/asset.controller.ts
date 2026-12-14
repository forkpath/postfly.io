import type { AuthenticatedSession } from './content.presenter'
import type { Asset, AssetDetail, Job, ListAssetsRes, ListJobsRes } from '@libs/asset-contract'

import { Body, Controller, Delete, Get, Inject, Param, Patch, Query, UseFilters } from '@nestjs/common'
import { CommandBus, QueryBus } from '@nestjs/cqrs'

import { Session } from '@libs/auth-server/nest'

import { DeleteAssetCommand, UpdateAssetCommand } from '~/application/commands/content/content.commands'
import {
  GetAssetQuery,
  GetJobQuery,
  ListAssetsQuery,
  ListJobsQuery
} from '~/application/queries/content/content.queries'

import { EntityParamsDto, ListAssetsDto, ListJobsDto, OrganizationParamsDto, UpdateAssetDto } from './content.dto'
import { ContentFilter } from './content.filter'
import { contentScope, presentAsset, presentAssetDetail, presentJob } from './content.presenter'

@Controller('organizations/:organizationId/assets')
@UseFilters(ContentFilter)
export class AssetController {
  constructor(
    @Inject(CommandBus) private readonly commands: CommandBus,
    @Inject(QueryBus) private readonly queries: QueryBus
  ) {}

  @Get()
  async list(
    @Session() session: AuthenticatedSession,
    @Param() params: OrganizationParamsDto,
    @Query() query: ListAssetsDto
  ): Promise<ListAssetsRes> {
    const { cursor, limit, ...filter } = query
    const page = await this.queries.execute(
      new ListAssetsQuery(contentScope(session, params), filter, { cursor, limit })
    )
    return { items: page.items.map(presentAsset), nextCursor: page.nextCursor }
  }

  @Get(':id')
  async get(@Session() session: AuthenticatedSession, @Param() params: EntityParamsDto): Promise<AssetDetail> {
    const { asset, versions } = await this.queries.execute(new GetAssetQuery(contentScope(session, params), params.id))
    return presentAssetDetail(asset, versions)
  }

  @Patch(':id')
  async update(
    @Session() session: AuthenticatedSession,
    @Param() params: EntityParamsDto,
    @Body() input: UpdateAssetDto
  ): Promise<Asset> {
    return presentAsset(
      await this.commands.execute(new UpdateAssetCommand(contentScope(session, params), params.id, input))
    )
  }

  @Delete(':id')
  remove(@Session() session: AuthenticatedSession, @Param() params: EntityParamsDto): Promise<{ id: string }> {
    return this.commands.execute(new DeleteAssetCommand(contentScope(session, params), params.id))
  }
}

@Controller('organizations/:organizationId/jobs')
@UseFilters(ContentFilter)
export class JobController {
  constructor(@Inject(QueryBus) private readonly queries: QueryBus) {}

  @Get()
  async list(
    @Session() session: AuthenticatedSession,
    @Param() params: OrganizationParamsDto,
    @Query() query: ListJobsDto
  ): Promise<ListJobsRes> {
    const { cursor, limit, ...filter } = query
    const page = await this.queries.execute(new ListJobsQuery(contentScope(session, params), filter, { cursor, limit }))
    return { items: page.items.map(presentJob), nextCursor: page.nextCursor }
  }

  @Get(':id')
  async get(@Session() session: AuthenticatedSession, @Param() params: EntityParamsDto): Promise<Job> {
    return presentJob(await this.queries.execute(new GetJobQuery(contentScope(session, params), params.id)))
  }
}
