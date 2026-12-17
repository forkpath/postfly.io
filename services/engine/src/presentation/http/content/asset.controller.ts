import type { AuthenticatedSession } from './content.presenter'
import type {
  Asset,
  AssetBatchRes,
  AssetDetail,
  Job,
  ListAssetsRes,
  ListJobsRes,
  Usage,
  VersionDownloadRes
} from '@libs/asset-contract'

import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query, UseFilters } from '@nestjs/common'
import { CommandBus, QueryBus } from '@nestjs/cqrs'

import { Session } from '@libs/auth-server/nest'

import {
  BatchAssetsCommand,
  DeleteAssetCommand,
  PurgeAssetCommand,
  RestoreAssetCommand,
  RetryJobCommand,
  UpdateAssetCommand
} from '~/application/commands/content/content.commands'
import {
  GetAssetQuery,
  GetJobQuery,
  GetUsageQuery,
  GetVersionDownloadQuery,
  ListAssetsQuery,
  ListJobsQuery
} from '~/application/queries/content/content.queries'

import {
  AssetBatchDto,
  EntityParamsDto,
  ListAssetsDto,
  ListJobsDto,
  OrganizationParamsDto,
  UpdateAssetDto,
  VersionDownloadDto,
  VersionParamsDto
} from './content.dto'
import { ContentFilter } from './content.filter'
import { contentScope, presentAsset, presentAssetDetail, presentJob, toAssetFilter } from './content.presenter'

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
      new ListAssetsQuery(contentScope(session, params), toAssetFilter(filter), { cursor, limit })
    )
    return { items: page.items.map(presentAsset), nextCursor: page.nextCursor }
  }

  /** One action over up to 200 assets; the response lists the ids it applied to. */
  @Post('batch')
  @HttpCode(200)
  async batch(
    @Session() session: AuthenticatedSession,
    @Param() params: OrganizationParamsDto,
    @Body() input: AssetBatchDto
  ): Promise<AssetBatchRes> {
    const ids = await this.commands.execute(
      new BatchAssetsCommand(contentScope(session, params), input.ids, input.action)
    )
    return { ids }
  }

  @Get(':id')
  async get(@Session() session: AuthenticatedSession, @Param() params: EntityParamsDto): Promise<AssetDetail> {
    const { asset, versions } = await this.queries.execute(new GetAssetQuery(contentScope(session, params), params.id))
    return presentAssetDetail(asset, versions)
  }

  /** A signed URL for one version's file; the bytes never pass through the API. */
  @Get(':id/versions/:versionId/download')
  async download(
    @Session() session: AuthenticatedSession,
    @Param() params: VersionParamsDto,
    @Query() query: VersionDownloadDto
  ): Promise<VersionDownloadRes> {
    const download = await this.queries.execute(
      new GetVersionDownloadQuery(contentScope(session, params), params.id, params.versionId, query.disposition)
    )
    return { url: download.url, expiresAt: download.expiresAt.toISOString() }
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

  /** Moves the asset to the trash. */
  @Delete(':id')
  remove(@Session() session: AuthenticatedSession, @Param() params: EntityParamsDto): Promise<{ id: string }> {
    return this.commands.execute(new DeleteAssetCommand(contentScope(session, params), params.id))
  }

  @Post(':id/restore')
  @HttpCode(200)
  async restore(@Session() session: AuthenticatedSession, @Param() params: EntityParamsDto): Promise<Asset> {
    return presentAsset(await this.commands.execute(new RestoreAssetCommand(contentScope(session, params), params.id)))
  }

  /** Removes a trashed asset and its files for good. */
  @Delete(':id/permanent')
  purge(@Session() session: AuthenticatedSession, @Param() params: EntityParamsDto): Promise<{ id: string }> {
    return this.commands.execute(new PurgeAssetCommand(contentScope(session, params), params.id))
  }
}

@Controller('organizations/:organizationId/jobs')
@UseFilters(ContentFilter)
export class JobController {
  constructor(
    @Inject(QueryBus) private readonly queries: QueryBus,
    @Inject(CommandBus) private readonly commands: CommandBus
  ) {}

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

  /** Runs a failed job again. 409 when the job is not failed. */
  @Post(':id/retry')
  @HttpCode(200)
  async retry(@Session() session: AuthenticatedSession, @Param() params: EntityParamsDto): Promise<Job> {
    return presentJob(await this.commands.execute(new RetryJobCommand(contentScope(session, params), params.id)))
  }
}

@Controller('organizations/:organizationId/usage')
@UseFilters(ContentFilter)
export class UsageController {
  constructor(@Inject(QueryBus) private readonly queries: QueryBus) {}

  /** Asset counts and stored bytes for the organization, per asset type. */
  @Get()
  get(@Session() session: AuthenticatedSession, @Param() params: OrganizationParamsDto): Promise<Usage> {
    return this.queries.execute(new GetUsageQuery(contentScope(session, params)))
  }
}
