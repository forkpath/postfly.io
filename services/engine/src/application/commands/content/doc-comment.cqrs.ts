import type { DocCommentStatus } from '@libs/asset-contract'
import type { ContentScope } from '~/application/use-cases/content/content-access'
import type { DocCommentThreadView } from '~/application/use-cases/content/doc-comment.use-cases'

import { Inject } from '@nestjs/common'
import { Command, CommandHandler, ICommandHandler, IQueryHandler, Query, QueryHandler } from '@nestjs/cqrs'

import { DocCommentUseCases } from '~/application/use-cases/content/doc-comment.use-cases'

export class ListDocCommentThreadsQuery extends Query<DocCommentThreadView[]> {
  constructor(
    readonly scope: ContentScope,
    readonly docId: string
  ) {
    super()
  }
}
export class StartDocCommentThreadCommand extends Command<DocCommentThreadView> {
  constructor(
    readonly scope: ContentScope,
    readonly docId: string,
    readonly input: { id: string; quote: string; body: string }
  ) {
    super()
  }
}
export class ReplyToDocCommentThreadCommand extends Command<DocCommentThreadView> {
  constructor(
    readonly scope: ContentScope,
    readonly docId: string,
    readonly threadId: string,
    readonly body: string
  ) {
    super()
  }
}
export class SetDocCommentThreadStatusCommand extends Command<DocCommentThreadView> {
  constructor(
    readonly scope: ContentScope,
    readonly docId: string,
    readonly threadId: string,
    readonly status: DocCommentStatus
  ) {
    super()
  }
}
export class DeleteDocCommentThreadCommand extends Command<void> {
  constructor(
    readonly scope: ContentScope,
    readonly docId: string,
    readonly threadId: string
  ) {
    super()
  }
}

@QueryHandler(ListDocCommentThreadsQuery)
export class ListDocCommentThreadsHandler implements IQueryHandler<ListDocCommentThreadsQuery> {
  constructor(@Inject(DocCommentUseCases) private readonly useCases: DocCommentUseCases) {}
  execute(query: ListDocCommentThreadsQuery) {
    return this.useCases.list(query.scope, query.docId)
  }
}
@CommandHandler(StartDocCommentThreadCommand)
export class StartDocCommentThreadHandler implements ICommandHandler<StartDocCommentThreadCommand> {
  constructor(@Inject(DocCommentUseCases) private readonly useCases: DocCommentUseCases) {}
  execute(command: StartDocCommentThreadCommand) {
    return this.useCases.start(command.scope, command.docId, command.input)
  }
}
@CommandHandler(ReplyToDocCommentThreadCommand)
export class ReplyToDocCommentThreadHandler implements ICommandHandler<ReplyToDocCommentThreadCommand> {
  constructor(@Inject(DocCommentUseCases) private readonly useCases: DocCommentUseCases) {}
  execute(command: ReplyToDocCommentThreadCommand) {
    return this.useCases.reply(command.scope, command.docId, command.threadId, command.body)
  }
}
@CommandHandler(SetDocCommentThreadStatusCommand)
export class SetDocCommentThreadStatusHandler implements ICommandHandler<SetDocCommentThreadStatusCommand> {
  constructor(@Inject(DocCommentUseCases) private readonly useCases: DocCommentUseCases) {}
  execute(command: SetDocCommentThreadStatusCommand) {
    return this.useCases.setStatus(command.scope, command.docId, command.threadId, command.status)
  }
}
@CommandHandler(DeleteDocCommentThreadCommand)
export class DeleteDocCommentThreadHandler implements ICommandHandler<DeleteDocCommentThreadCommand> {
  constructor(@Inject(DocCommentUseCases) private readonly useCases: DocCommentUseCases) {}
  execute(command: DeleteDocCommentThreadCommand) {
    return this.useCases.remove(command.scope, command.docId, command.threadId)
  }
}

export const DOC_COMMENT_HANDLERS = [
  ListDocCommentThreadsHandler,
  StartDocCommentThreadHandler,
  ReplyToDocCommentThreadHandler,
  SetDocCommentThreadStatusHandler,
  DeleteDocCommentThreadHandler
]
