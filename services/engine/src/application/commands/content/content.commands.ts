import type { ContentScope } from '~/application/use-cases/content/content-access'
import type { BeginUploadInput, CompletedUpload, UploadView } from '~/application/use-cases/content/upload.use-cases'
import type { AssetChanges, AssetSnapshot } from '~/domain/content/asset.entity'
import type { ProjectChanges, ProjectSnapshot, TagChanges, TagSnapshot } from '~/domain/content/project.entity'

import { Inject } from '@nestjs/common'
import { Command, CommandHandler, ICommandHandler } from '@nestjs/cqrs'

import { AssetUseCases } from '~/application/use-cases/content/asset.use-cases'
import { ProjectUseCases, TagUseCases } from '~/application/use-cases/content/project.use-cases'
import { UploadUseCases } from '~/application/use-cases/content/upload.use-cases'

export class BeginUploadCommand extends Command<UploadView> {
  constructor(
    readonly scope: ContentScope,
    readonly input: BeginUploadInput
  ) {
    super()
  }
}
export class SignUploadPartsCommand extends Command<Array<{ partNumber: number; url: string }>> {
  constructor(
    readonly scope: ContentScope,
    readonly uploadId: string,
    readonly partNumbers: number[]
  ) {
    super()
  }
}
export class CompleteUploadCommand extends Command<CompletedUpload> {
  constructor(
    readonly scope: ContentScope,
    readonly uploadId: string,
    readonly parts: Array<{ partNumber: number; etag: string }>,
    readonly correlationId: string
  ) {
    super()
  }
}
export class UpdateAssetCommand extends Command<AssetSnapshot> {
  constructor(
    readonly scope: ContentScope,
    readonly id: string,
    readonly changes: AssetChanges
  ) {
    super()
  }
}
export class DeleteAssetCommand extends Command<{ id: string }> {
  constructor(
    readonly scope: ContentScope,
    readonly id: string
  ) {
    super()
  }
}
export class CreateProjectCommand extends Command<ProjectSnapshot> {
  constructor(
    readonly scope: ContentScope,
    readonly input: { name: string; color?: string | null }
  ) {
    super()
  }
}
export class UpdateProjectCommand extends Command<ProjectSnapshot> {
  constructor(
    readonly scope: ContentScope,
    readonly id: string,
    readonly changes: ProjectChanges
  ) {
    super()
  }
}
export class DeleteProjectCommand extends Command<{ id: string }> {
  constructor(
    readonly scope: ContentScope,
    readonly id: string
  ) {
    super()
  }
}
export class CreateTagCommand extends Command<TagSnapshot> {
  constructor(
    readonly scope: ContentScope,
    readonly input: { name: string; color?: string | null }
  ) {
    super()
  }
}
export class UpdateTagCommand extends Command<TagSnapshot> {
  constructor(
    readonly scope: ContentScope,
    readonly id: string,
    readonly changes: TagChanges
  ) {
    super()
  }
}
export class DeleteTagCommand extends Command<{ id: string }> {
  constructor(
    readonly scope: ContentScope,
    readonly id: string
  ) {
    super()
  }
}

@CommandHandler(BeginUploadCommand)
export class BeginUploadHandler implements ICommandHandler<BeginUploadCommand> {
  constructor(@Inject(UploadUseCases) private readonly useCases: UploadUseCases) {}
  execute(command: BeginUploadCommand) {
    return this.useCases.begin(command.scope, command.input)
  }
}
@CommandHandler(SignUploadPartsCommand)
export class SignUploadPartsHandler implements ICommandHandler<SignUploadPartsCommand> {
  constructor(@Inject(UploadUseCases) private readonly useCases: UploadUseCases) {}
  execute(command: SignUploadPartsCommand) {
    return this.useCases.signParts(command.scope, command.uploadId, command.partNumbers)
  }
}
@CommandHandler(CompleteUploadCommand)
export class CompleteUploadHandler implements ICommandHandler<CompleteUploadCommand> {
  constructor(@Inject(UploadUseCases) private readonly useCases: UploadUseCases) {}
  execute(command: CompleteUploadCommand) {
    return this.useCases.complete(command.scope, command.uploadId, command.parts, command.correlationId)
  }
}
@CommandHandler(UpdateAssetCommand)
export class UpdateAssetHandler implements ICommandHandler<UpdateAssetCommand> {
  constructor(@Inject(AssetUseCases) private readonly useCases: AssetUseCases) {}
  execute(command: UpdateAssetCommand) {
    return this.useCases.update(command.scope, command.id, command.changes)
  }
}
@CommandHandler(DeleteAssetCommand)
export class DeleteAssetHandler implements ICommandHandler<DeleteAssetCommand> {
  constructor(@Inject(AssetUseCases) private readonly useCases: AssetUseCases) {}
  execute(command: DeleteAssetCommand) {
    return this.useCases.remove(command.scope, command.id)
  }
}
@CommandHandler(CreateProjectCommand)
export class CreateProjectHandler implements ICommandHandler<CreateProjectCommand> {
  constructor(@Inject(ProjectUseCases) private readonly useCases: ProjectUseCases) {}
  execute(command: CreateProjectCommand) {
    return this.useCases.create(command.scope, command.input)
  }
}
@CommandHandler(UpdateProjectCommand)
export class UpdateProjectHandler implements ICommandHandler<UpdateProjectCommand> {
  constructor(@Inject(ProjectUseCases) private readonly useCases: ProjectUseCases) {}
  execute(command: UpdateProjectCommand) {
    return this.useCases.update(command.scope, command.id, command.changes)
  }
}
@CommandHandler(DeleteProjectCommand)
export class DeleteProjectHandler implements ICommandHandler<DeleteProjectCommand> {
  constructor(@Inject(ProjectUseCases) private readonly useCases: ProjectUseCases) {}
  execute(command: DeleteProjectCommand) {
    return this.useCases.remove(command.scope, command.id)
  }
}
@CommandHandler(CreateTagCommand)
export class CreateTagHandler implements ICommandHandler<CreateTagCommand> {
  constructor(@Inject(TagUseCases) private readonly useCases: TagUseCases) {}
  execute(command: CreateTagCommand) {
    return this.useCases.create(command.scope, command.input)
  }
}
@CommandHandler(UpdateTagCommand)
export class UpdateTagHandler implements ICommandHandler<UpdateTagCommand> {
  constructor(@Inject(TagUseCases) private readonly useCases: TagUseCases) {}
  execute(command: UpdateTagCommand) {
    return this.useCases.update(command.scope, command.id, command.changes)
  }
}
@CommandHandler(DeleteTagCommand)
export class DeleteTagHandler implements ICommandHandler<DeleteTagCommand> {
  constructor(@Inject(TagUseCases) private readonly useCases: TagUseCases) {}
  execute(command: DeleteTagCommand) {
    return this.useCases.remove(command.scope, command.id)
  }
}

export const CONTENT_COMMAND_HANDLERS = [
  BeginUploadHandler,
  SignUploadPartsHandler,
  CompleteUploadHandler,
  UpdateAssetHandler,
  DeleteAssetHandler,
  CreateProjectHandler,
  UpdateProjectHandler,
  DeleteProjectHandler,
  CreateTagHandler,
  UpdateTagHandler,
  DeleteTagHandler
]
