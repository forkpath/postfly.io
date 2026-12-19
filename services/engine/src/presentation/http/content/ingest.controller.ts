import { randomUUID } from 'node:crypto'
import type { AuthenticatedSession } from './content.presenter'
import type { IngestImageRes } from '@libs/asset-contract'
import type { Request } from 'express'

import { Body, Controller, HttpCode, Inject, Param, Post, Req, UseFilters } from '@nestjs/common'
import { CommandBus } from '@nestjs/cqrs'

import { Session } from '@libs/auth-server/nest'

import { IngestImageCommand } from '~/application/commands/content/content.commands'

import { IngestImageDto, OrganizationParamsDto } from './content.dto'
import { ContentFilter } from './content.filter'
import { contentScope } from './content.presenter'

function correlationIdOf(request: Request): string {
  const id = (request as Request & { id?: unknown }).id
  return typeof id === 'string' && id ? id : randomUUID()
}

/**
 * Collecting from the web on a person's behalf. Engine only records the request and queues a job;
 * the worker makes the outbound request, so engine never connects to an address a client names.
 */
@Controller('organizations/:organizationId/ingest')
@UseFilters(ContentFilter)
export class IngestController {
  constructor(@Inject(CommandBus) private readonly commands: CommandBus) {}

  /** 202: the download is queued. Repeating the request with the same id answers the same job. */
  @Post('image')
  @HttpCode(202)
  async image(
    @Session() session: AuthenticatedSession,
    @Param() params: OrganizationParamsDto,
    @Body() input: IngestImageDto,
    @Req() request: Request
  ): Promise<IngestImageRes> {
    return this.commands.execute(
      new IngestImageCommand(contentScope(session, params), { ...input, correlationId: correlationIdOf(request) })
    )
  }
}
