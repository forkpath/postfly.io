import type { DocAssignableRole, DocWorkspaceRole, SavedViewFilter } from '@libs/asset-contract'
import type {
  AssetBatchAction,
  AssetView,
  IngestImageRequest,
  IngestUrlRequest,
  IngestVideoRequest
} from '~/application/use-cases/content/asset.use-cases'
import type { ContentScope } from '~/application/use-cases/content/content-access'
import type { DocImportInput } from '~/application/use-cases/content/doc-import.use-cases'
import type { CollabTokenView, DocView } from '~/application/use-cases/content/doc.use-cases'
import type { BeginUploadInput, CompletedUpload, UploadView } from '~/application/use-cases/content/upload.use-cases'
import type { AssetChanges } from '~/domain/content/asset.entity'
import type { JobView } from '~/domain/content/content.ports'
import type { ProjectChanges, ProjectSnapshot, TagChanges, TagSnapshot } from '~/domain/content/project.entity'
import type { SavedViewChanges, SavedViewSnapshot } from '~/domain/content/saved-view.entity'

import { Inject } from '@nestjs/common'
import { Command, CommandHandler, ICommandHandler } from '@nestjs/cqrs'

import { AssetUseCases, JobUseCases } from '~/application/use-cases/content/asset.use-cases'
import { DocImportUseCases } from '~/application/use-cases/content/doc-import.use-cases'
import { DocUseCases } from '~/application/use-cases/content/doc.use-cases'
import { ProjectUseCases, TagUseCases } from '~/application/use-cases/content/project.use-cases'
import { SavedViewUseCases } from '~/application/use-cases/content/saved-view.use-cases'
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
export class UpdateAssetCommand extends Command<AssetView> {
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
export class RestoreAssetCommand extends Command<AssetView> {
  constructor(
    readonly scope: ContentScope,
    readonly id: string
  ) {
    super()
  }
}
export class PurgeAssetCommand extends Command<{ id: string }> {
  constructor(
    readonly scope: ContentScope,
    readonly id: string
  ) {
    super()
  }
}
export class RetryJobCommand extends Command<JobView> {
  constructor(
    readonly scope: ContentScope,
    readonly id: string
  ) {
    super()
  }
}
export class IngestImageCommand extends Command<{ jobId: string }> {
  constructor(
    readonly scope: ContentScope,
    readonly input: IngestImageRequest
  ) {
    super()
  }
}
export class IngestUrlCommand extends Command<{ jobId: string }> {
  constructor(
    readonly scope: ContentScope,
    readonly input: IngestUrlRequest
  ) {
    super()
  }
}
export class IngestVideoCommand extends Command<{ jobId: string }> {
  constructor(
    readonly scope: ContentScope,
    readonly input: IngestVideoRequest
  ) {
    super()
  }
}
export class BatchAssetsCommand extends Command<string[]> {
  constructor(
    readonly scope: ContentScope,
    readonly ids: string[],
    readonly action: AssetBatchAction
  ) {
    super()
  }
}
export class CreateSavedViewCommand extends Command<SavedViewSnapshot> {
  constructor(
    readonly scope: ContentScope,
    readonly input: { name: string; filter: SavedViewFilter }
  ) {
    super()
  }
}
export class UpdateSavedViewCommand extends Command<SavedViewSnapshot> {
  constructor(
    readonly scope: ContentScope,
    readonly id: string,
    readonly changes: SavedViewChanges
  ) {
    super()
  }
}
export class DeleteSavedViewCommand extends Command<{ id: string }> {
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

export class CreateDocCommand extends Command<DocView> {
  constructor(
    readonly scope: ContentScope,
    readonly input: { title?: string; projectId?: string | null; tagIds?: string[] }
  ) {
    super()
  }
}
export class ImportDocCommand extends Command<DocView> {
  constructor(
    readonly scope: ContentScope,
    readonly input: DocImportInput
  ) {
    super()
  }
}
export class ShareDocCommand extends Command<DocView> {
  constructor(
    readonly scope: ContentScope,
    readonly id: string,
    readonly workspaceRole: DocWorkspaceRole
  ) {
    super()
  }
}
export class SetDocMemberCommand extends Command<DocView> {
  constructor(
    readonly scope: ContentScope,
    readonly id: string,
    readonly userId: string,
    readonly role: DocAssignableRole
  ) {
    super()
  }
}
export class RemoveDocMemberCommand extends Command<DocView> {
  constructor(
    readonly scope: ContentScope,
    readonly id: string,
    readonly userId: string
  ) {
    super()
  }
}
export class IssueCollabTokenCommand extends Command<CollabTokenView> {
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
@CommandHandler(RestoreAssetCommand)
export class RestoreAssetHandler implements ICommandHandler<RestoreAssetCommand> {
  constructor(@Inject(AssetUseCases) private readonly useCases: AssetUseCases) {}
  execute(command: RestoreAssetCommand) {
    return this.useCases.restore(command.scope, command.id)
  }
}
@CommandHandler(PurgeAssetCommand)
export class PurgeAssetHandler implements ICommandHandler<PurgeAssetCommand> {
  constructor(@Inject(AssetUseCases) private readonly useCases: AssetUseCases) {}
  execute(command: PurgeAssetCommand) {
    return this.useCases.purge(command.scope, command.id)
  }
}
@CommandHandler(RetryJobCommand)
export class RetryJobHandler implements ICommandHandler<RetryJobCommand> {
  constructor(@Inject(JobUseCases) private readonly useCases: JobUseCases) {}
  execute(command: RetryJobCommand) {
    return this.useCases.retry(command.scope, command.id)
  }
}
@CommandHandler(IngestImageCommand)
export class IngestImageHandler implements ICommandHandler<IngestImageCommand> {
  constructor(@Inject(JobUseCases) private readonly useCases: JobUseCases) {}
  execute(command: IngestImageCommand) {
    return this.useCases.ingestImage(command.scope, command.input)
  }
}
@CommandHandler(IngestUrlCommand)
export class IngestUrlHandler implements ICommandHandler<IngestUrlCommand> {
  constructor(@Inject(JobUseCases) private readonly useCases: JobUseCases) {}
  execute(command: IngestUrlCommand) {
    return this.useCases.ingestUrl(command.scope, command.input)
  }
}
@CommandHandler(IngestVideoCommand)
export class IngestVideoHandler implements ICommandHandler<IngestVideoCommand> {
  constructor(@Inject(JobUseCases) private readonly useCases: JobUseCases) {}
  execute(command: IngestVideoCommand) {
    return this.useCases.ingestVideo(command.scope, command.input)
  }
}
@CommandHandler(BatchAssetsCommand)
export class BatchAssetsHandler implements ICommandHandler<BatchAssetsCommand> {
  constructor(@Inject(AssetUseCases) private readonly useCases: AssetUseCases) {}
  execute(command: BatchAssetsCommand) {
    return this.useCases.batch(command.scope, command.ids, command.action)
  }
}
@CommandHandler(CreateSavedViewCommand)
export class CreateSavedViewHandler implements ICommandHandler<CreateSavedViewCommand> {
  constructor(@Inject(SavedViewUseCases) private readonly useCases: SavedViewUseCases) {}
  execute(command: CreateSavedViewCommand) {
    return this.useCases.create(command.scope, command.input)
  }
}
@CommandHandler(UpdateSavedViewCommand)
export class UpdateSavedViewHandler implements ICommandHandler<UpdateSavedViewCommand> {
  constructor(@Inject(SavedViewUseCases) private readonly useCases: SavedViewUseCases) {}
  execute(command: UpdateSavedViewCommand) {
    return this.useCases.update(command.scope, command.id, command.changes)
  }
}
@CommandHandler(DeleteSavedViewCommand)
export class DeleteSavedViewHandler implements ICommandHandler<DeleteSavedViewCommand> {
  constructor(@Inject(SavedViewUseCases) private readonly useCases: SavedViewUseCases) {}
  execute(command: DeleteSavedViewCommand) {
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

@CommandHandler(CreateDocCommand)
export class CreateDocHandler implements ICommandHandler<CreateDocCommand> {
  constructor(@Inject(DocUseCases) private readonly useCases: DocUseCases) {}
  execute(command: CreateDocCommand) {
    return this.useCases.create(command.scope, command.input)
  }
}
@CommandHandler(ImportDocCommand)
export class ImportDocHandler implements ICommandHandler<ImportDocCommand> {
  constructor(@Inject(DocImportUseCases) private readonly useCases: DocImportUseCases) {}
  execute(command: ImportDocCommand) {
    return this.useCases.import(command.scope, command.input)
  }
}
@CommandHandler(ShareDocCommand)
export class ShareDocHandler implements ICommandHandler<ShareDocCommand> {
  constructor(@Inject(DocUseCases) private readonly useCases: DocUseCases) {}
  execute(command: ShareDocCommand) {
    return this.useCases.shareWithWorkspace(command.scope, command.id, command.workspaceRole)
  }
}
@CommandHandler(SetDocMemberCommand)
export class SetDocMemberHandler implements ICommandHandler<SetDocMemberCommand> {
  constructor(@Inject(DocUseCases) private readonly useCases: DocUseCases) {}
  execute(command: SetDocMemberCommand) {
    return this.useCases.setMember(command.scope, command.id, command.userId, command.role)
  }
}
@CommandHandler(RemoveDocMemberCommand)
export class RemoveDocMemberHandler implements ICommandHandler<RemoveDocMemberCommand> {
  constructor(@Inject(DocUseCases) private readonly useCases: DocUseCases) {}
  execute(command: RemoveDocMemberCommand) {
    return this.useCases.removeMember(command.scope, command.id, command.userId)
  }
}
@CommandHandler(IssueCollabTokenCommand)
export class IssueCollabTokenHandler implements ICommandHandler<IssueCollabTokenCommand> {
  constructor(@Inject(DocUseCases) private readonly useCases: DocUseCases) {}
  execute(command: IssueCollabTokenCommand) {
    return this.useCases.issueCollabToken(command.scope, command.id)
  }
}

export const CONTENT_COMMAND_HANDLERS = [
  BeginUploadHandler,
  SignUploadPartsHandler,
  CompleteUploadHandler,
  UpdateAssetHandler,
  DeleteAssetHandler,
  RestoreAssetHandler,
  PurgeAssetHandler,
  RetryJobHandler,
  IngestImageHandler,
  IngestUrlHandler,
  IngestVideoHandler,
  BatchAssetsHandler,
  CreateSavedViewHandler,
  UpdateSavedViewHandler,
  DeleteSavedViewHandler,
  CreateDocHandler,
  ImportDocHandler,
  ShareDocHandler,
  SetDocMemberHandler,
  RemoveDocMemberHandler,
  IssueCollabTokenHandler,
  CreateProjectHandler,
  UpdateProjectHandler,
  DeleteProjectHandler,
  CreateTagHandler,
  UpdateTagHandler,
  DeleteTagHandler
]
