import type { AuthenticatedSession } from './content.presenter'
import type { DocCommentThread, ListDocCommentThreadsRes } from '@libs/asset-contract'

import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, UseFilters } from '@nestjs/common'
import { CommandBus, QueryBus } from '@nestjs/cqrs'

import { Session } from '@libs/auth-server/nest'

import {
  DeleteDocCommentThreadCommand,
  ListDocCommentThreadsQuery,
  ReplyToDocCommentThreadCommand,
  SetDocCommentThreadStatusCommand,
  StartDocCommentThreadCommand
} from '~/application/commands/content/doc-comment.cqrs'

import {
  CreateDocCommentDto,
  CreateDocCommentThreadDto,
  DocCommentThreadParamsDto,
  EntityParamsDto,
  UpdateDocCommentThreadDto
} from './content.dto'
import { ContentFilter } from './content.filter'
import { contentScope, presentDocCommentThread } from './content.presenter'

/**
 * Comment threads on a document. The mark that ties a thread to its text is part of the text and
 * is written by the editor over the collaboration connection; these routes hold the conversation.
 */
@Controller('organizations/:organizationId/docs/:id/comments')
@UseFilters(ContentFilter)
export class DocCommentController {
  constructor(
    @Inject(CommandBus) private readonly commands: CommandBus,
    @Inject(QueryBus) private readonly queries: QueryBus
  ) {}

  @Get()
  async list(
    @Session() session: AuthenticatedSession,
    @Param() params: EntityParamsDto
  ): Promise<ListDocCommentThreadsRes> {
    const threads = await this.queries.execute(new ListDocCommentThreadsQuery(contentScope(session, params), params.id))
    return { items: threads.map(presentDocCommentThread) }
  }

  @Post()
  async start(
    @Session() session: AuthenticatedSession,
    @Param() params: EntityParamsDto,
    @Body() input: CreateDocCommentThreadDto
  ): Promise<DocCommentThread> {
    return presentDocCommentThread(
      await this.commands.execute(new StartDocCommentThreadCommand(contentScope(session, params), params.id, input))
    )
  }

  @Post(':threadId/replies')
  async reply(
    @Session() session: AuthenticatedSession,
    @Param() params: DocCommentThreadParamsDto,
    @Body() input: CreateDocCommentDto
  ): Promise<DocCommentThread> {
    return presentDocCommentThread(
      await this.commands.execute(
        new ReplyToDocCommentThreadCommand(contentScope(session, params), params.id, params.threadId, input.body)
      )
    )
  }

  @Patch(':threadId')
  async setStatus(
    @Session() session: AuthenticatedSession,
    @Param() params: DocCommentThreadParamsDto,
    @Body() input: UpdateDocCommentThreadDto
  ): Promise<DocCommentThread> {
    return presentDocCommentThread(
      await this.commands.execute(
        new SetDocCommentThreadStatusCommand(contentScope(session, params), params.id, params.threadId, input.status)
      )
    )
  }

  @Delete(':threadId')
  @HttpCode(204)
  async remove(@Session() session: AuthenticatedSession, @Param() params: DocCommentThreadParamsDto): Promise<void> {
    await this.commands.execute(
      new DeleteDocCommentThreadCommand(contentScope(session, params), params.id, params.threadId)
    )
  }
}
