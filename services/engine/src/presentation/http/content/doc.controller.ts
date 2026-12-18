import type { AuthenticatedSession } from './content.presenter'
import type { CollabToken, Doc, ListDocSnapshotsRes } from '@libs/asset-contract'

import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Put, UseFilters } from '@nestjs/common'
import { CommandBus, QueryBus } from '@nestjs/cqrs'

import { Session } from '@libs/auth-server/nest'

import {
  CreateDocCommand,
  ImportDocCommand,
  IssueCollabTokenCommand,
  RemoveDocMemberCommand,
  SetDocMemberCommand,
  ShareDocCommand
} from '~/application/commands/content/content.commands'
import { GetDocQuery, ListDocVersionsQuery } from '~/application/queries/content/content.queries'

import {
  CreateDocDto,
  DocMemberParamsDto,
  EntityParamsDto,
  ImportDocDto,
  OrganizationParamsDto,
  SetDocMemberDto,
  UpdateDocDto
} from './content.dto'
import { ContentFilter } from './content.filter'
import { contentScope, presentCollabToken, presentDoc, presentDocVersions } from './content.presenter'

/**
 * Rich-text documents: who may open them and the pass to the collaboration server. The text is edited
 * over the collaboration connection, never through these routes. Title, project, tags and the trash
 * are the asset's and go through the asset routes with the same id.
 */
@Controller('organizations/:organizationId/docs')
@UseFilters(ContentFilter)
export class DocController {
  constructor(
    @Inject(CommandBus) private readonly commands: CommandBus,
    @Inject(QueryBus) private readonly queries: QueryBus
  ) {}

  @Post()
  async create(
    @Session() session: AuthenticatedSession,
    @Param() params: OrganizationParamsDto,
    @Body() input: CreateDocDto
  ): Promise<Doc> {
    return presentDoc(await this.commands.execute(new CreateDocCommand(contentScope(session, params), input)))
  }

  /** Turns an uploaded Markdown, text or HTML file into a document. */
  @Post('import')
  async import(
    @Session() session: AuthenticatedSession,
    @Param() params: OrganizationParamsDto,
    @Body() input: ImportDocDto
  ): Promise<Doc> {
    return presentDoc(await this.commands.execute(new ImportDocCommand(contentScope(session, params), input)))
  }

  @Get(':id')
  async get(@Session() session: AuthenticatedSession, @Param() params: EntityParamsDto): Promise<Doc> {
    return presentDoc(await this.queries.execute(new GetDocQuery(contentScope(session, params), params.id)))
  }

  @Get(':id/versions')
  async versions(
    @Session() session: AuthenticatedSession,
    @Param() params: EntityParamsDto
  ): Promise<ListDocSnapshotsRes> {
    return presentDocVersions(
      await this.queries.execute(new ListDocVersionsQuery(contentScope(session, params), params.id))
    )
  }

  @Patch(':id')
  async share(
    @Session() session: AuthenticatedSession,
    @Param() params: EntityParamsDto,
    @Body() input: UpdateDocDto
  ): Promise<Doc> {
    return presentDoc(
      await this.commands.execute(new ShareDocCommand(contentScope(session, params), params.id, input.workspaceRole))
    )
  }

  @Put(':id/members/:userId')
  async setMember(
    @Session() session: AuthenticatedSession,
    @Param() params: DocMemberParamsDto,
    @Body() input: SetDocMemberDto
  ): Promise<Doc> {
    return presentDoc(
      await this.commands.execute(
        new SetDocMemberCommand(contentScope(session, params), params.id, params.userId, input.role)
      )
    )
  }

  @Delete(':id/members/:userId')
  async removeMember(@Session() session: AuthenticatedSession, @Param() params: DocMemberParamsDto): Promise<Doc> {
    return presentDoc(
      await this.commands.execute(new RemoveDocMemberCommand(contentScope(session, params), params.id, params.userId))
    )
  }

  @Post(':id/collab-token')
  @HttpCode(200)
  async collabToken(@Session() session: AuthenticatedSession, @Param() params: EntityParamsDto): Promise<CollabToken> {
    return presentCollabToken(
      await this.commands.execute(new IssueCollabTokenCommand(contentScope(session, params), params.id))
    )
  }
}
