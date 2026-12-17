import { randomUUID } from 'node:crypto'
import type { AuthenticatedSession } from './content.presenter'
import type { CompleteUploadRes, SignUploadPartsRes, UploadSession, UploadStatusRes } from '@libs/asset-contract'
import type { Request } from 'express'

import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req, UseFilters } from '@nestjs/common'
import { CommandBus, QueryBus } from '@nestjs/cqrs'

import { Session } from '@libs/auth-server/nest'

import {
  BeginUploadCommand,
  CompleteUploadCommand,
  SignUploadPartsCommand
} from '~/application/commands/content/content.commands'
import { GetUploadStatusQuery } from '~/application/queries/content/content.queries'

import {
  CompleteUploadDto,
  CreateUploadDto,
  EntityParamsDto,
  OrganizationParamsDto,
  SignUploadPartsDto
} from './content.dto'
import { ContentFilter } from './content.filter'
import { contentScope, presentAsset, presentUpload, presentUploadStatus } from './content.presenter'

function correlationIdOf(request: Request): string {
  const id = (request as Request & { id?: unknown }).id
  return typeof id === 'string' && id ? id : randomUUID()
}

/** File bytes never pass through engine: clients send parts straight to object storage with presigned URLs. */
@Controller('organizations/:organizationId/uploads')
@UseFilters(ContentFilter)
export class UploadController {
  constructor(
    @Inject(CommandBus) private readonly commands: CommandBus,
    @Inject(QueryBus) private readonly queries: QueryBus
  ) {}

  @Post()
  async begin(
    @Session() session: AuthenticatedSession,
    @Param() params: OrganizationParamsDto,
    @Body() input: CreateUploadDto
  ): Promise<UploadSession> {
    return presentUpload(await this.commands.execute(new BeginUploadCommand(contentScope(session, params), input)))
  }

  @Get(':id')
  async status(@Session() session: AuthenticatedSession, @Param() params: EntityParamsDto): Promise<UploadStatusRes> {
    return presentUploadStatus(
      await this.queries.execute(new GetUploadStatusQuery(contentScope(session, params), params.id))
    )
  }

  @Post(':id/parts')
  @HttpCode(200)
  async signParts(
    @Session() session: AuthenticatedSession,
    @Param() params: EntityParamsDto,
    @Body() input: SignUploadPartsDto
  ): Promise<SignUploadPartsRes> {
    const parts = await this.commands.execute(
      new SignUploadPartsCommand(contentScope(session, params), params.id, input.partNumbers)
    )
    return { parts }
  }

  @Post(':id/complete')
  @HttpCode(200)
  async complete(
    @Session() session: AuthenticatedSession,
    @Param() params: EntityParamsDto,
    @Body() input: CompleteUploadDto,
    @Req() request: Request
  ): Promise<CompleteUploadRes> {
    const result = await this.commands.execute(
      new CompleteUploadCommand(contentScope(session, params), params.id, input.parts, correlationIdOf(request))
    )
    return { asset: presentAsset(result.asset), jobId: result.jobId }
  }
}
