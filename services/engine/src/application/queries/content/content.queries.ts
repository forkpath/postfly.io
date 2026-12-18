import type { Usage } from '@libs/asset-contract'
import type { AssetView, VersionDownload } from '~/application/use-cases/content/asset.use-cases'
import type { ContentScope } from '~/application/use-cases/content/content-access'
import type { DocVersionView, DocView } from '~/application/use-cases/content/doc.use-cases'
import type { UploadStatusView } from '~/application/use-cases/content/upload.use-cases'
import type { AssetVersionSnapshot } from '~/domain/content/asset.entity'
import type { AssetFilter, JobFilter, Page, PageRequest } from '~/domain/content/content.ports'
import type { JobSnapshot } from '~/domain/content/job.entity'
import type { ProjectSnapshot, TagSnapshot } from '~/domain/content/project.entity'
import type { SavedViewSnapshot } from '~/domain/content/saved-view.entity'

import { Inject } from '@nestjs/common'
import { IQueryHandler, Query, QueryHandler } from '@nestjs/cqrs'

import { AssetUseCases, JobUseCases } from '~/application/use-cases/content/asset.use-cases'
import { DocUseCases } from '~/application/use-cases/content/doc.use-cases'
import { ProjectUseCases, TagUseCases } from '~/application/use-cases/content/project.use-cases'
import { SavedViewUseCases } from '~/application/use-cases/content/saved-view.use-cases'
import { UploadUseCases } from '~/application/use-cases/content/upload.use-cases'

export class GetUploadStatusQuery extends Query<UploadStatusView> {
  constructor(
    readonly scope: ContentScope,
    readonly uploadId: string
  ) {
    super()
  }
}
export class ListAssetsQuery extends Query<Page<AssetView>> {
  constructor(
    readonly scope: ContentScope,
    readonly filter: AssetFilter,
    readonly page: PageRequest
  ) {
    super()
  }
}
export class GetAssetQuery extends Query<{ asset: AssetView; versions: AssetVersionSnapshot[] }> {
  constructor(
    readonly scope: ContentScope,
    readonly id: string
  ) {
    super()
  }
}
export class GetVersionDownloadQuery extends Query<VersionDownload> {
  constructor(
    readonly scope: ContentScope,
    readonly id: string,
    readonly versionId: string,
    readonly disposition: 'attachment' | 'inline'
  ) {
    super()
  }
}
export class ListJobsQuery extends Query<Page<JobSnapshot>> {
  constructor(
    readonly scope: ContentScope,
    readonly filter: JobFilter,
    readonly page: PageRequest
  ) {
    super()
  }
}
export class GetJobQuery extends Query<JobSnapshot> {
  constructor(
    readonly scope: ContentScope,
    readonly id: string
  ) {
    super()
  }
}
export class GetUsageQuery extends Query<Usage> {
  constructor(readonly scope: ContentScope) {
    super()
  }
}
export class ListSavedViewsQuery extends Query<SavedViewSnapshot[]> {
  constructor(readonly scope: ContentScope) {
    super()
  }
}
export class ListProjectsQuery extends Query<ProjectSnapshot[]> {
  constructor(readonly scope: ContentScope) {
    super()
  }
}
export class ListTagsQuery extends Query<TagSnapshot[]> {
  constructor(readonly scope: ContentScope) {
    super()
  }
}

export class GetDocQuery extends Query<DocView> {
  constructor(
    readonly scope: ContentScope,
    readonly id: string
  ) {
    super()
  }
}

export class ListDocVersionsQuery extends Query<DocVersionView[]> {
  constructor(
    readonly scope: ContentScope,
    readonly id: string
  ) {
    super()
  }
}

@QueryHandler(GetUploadStatusQuery)
export class GetUploadStatusHandler implements IQueryHandler<GetUploadStatusQuery> {
  constructor(@Inject(UploadUseCases) private readonly useCases: UploadUseCases) {}
  execute(query: GetUploadStatusQuery) {
    return this.useCases.status(query.scope, query.uploadId)
  }
}
@QueryHandler(ListAssetsQuery)
export class ListAssetsHandler implements IQueryHandler<ListAssetsQuery> {
  constructor(@Inject(AssetUseCases) private readonly useCases: AssetUseCases) {}
  execute(query: ListAssetsQuery) {
    return this.useCases.list(query.scope, query.filter, query.page)
  }
}
@QueryHandler(GetAssetQuery)
export class GetAssetHandler implements IQueryHandler<GetAssetQuery> {
  constructor(@Inject(AssetUseCases) private readonly useCases: AssetUseCases) {}
  execute(query: GetAssetQuery) {
    return this.useCases.get(query.scope, query.id)
  }
}
@QueryHandler(GetVersionDownloadQuery)
export class GetVersionDownloadHandler implements IQueryHandler<GetVersionDownloadQuery> {
  constructor(@Inject(AssetUseCases) private readonly useCases: AssetUseCases) {}
  execute(query: GetVersionDownloadQuery) {
    return this.useCases.download(query.scope, query.id, query.versionId, query.disposition)
  }
}
@QueryHandler(ListJobsQuery)
export class ListJobsHandler implements IQueryHandler<ListJobsQuery> {
  constructor(@Inject(JobUseCases) private readonly useCases: JobUseCases) {}
  execute(query: ListJobsQuery) {
    return this.useCases.list(query.scope, query.filter, query.page)
  }
}
@QueryHandler(GetJobQuery)
export class GetJobHandler implements IQueryHandler<GetJobQuery> {
  constructor(@Inject(JobUseCases) private readonly useCases: JobUseCases) {}
  execute(query: GetJobQuery) {
    return this.useCases.get(query.scope, query.id)
  }
}
@QueryHandler(ListSavedViewsQuery)
export class ListSavedViewsHandler implements IQueryHandler<ListSavedViewsQuery> {
  constructor(@Inject(SavedViewUseCases) private readonly useCases: SavedViewUseCases) {}
  execute(query: ListSavedViewsQuery) {
    return this.useCases.list(query.scope)
  }
}
@QueryHandler(GetUsageQuery)
export class GetUsageHandler implements IQueryHandler<GetUsageQuery> {
  constructor(@Inject(AssetUseCases) private readonly useCases: AssetUseCases) {}
  execute(query: GetUsageQuery) {
    return this.useCases.usage(query.scope)
  }
}
@QueryHandler(ListProjectsQuery)
export class ListProjectsHandler implements IQueryHandler<ListProjectsQuery> {
  constructor(@Inject(ProjectUseCases) private readonly useCases: ProjectUseCases) {}
  execute(query: ListProjectsQuery) {
    return this.useCases.list(query.scope)
  }
}
@QueryHandler(ListTagsQuery)
export class ListTagsHandler implements IQueryHandler<ListTagsQuery> {
  constructor(@Inject(TagUseCases) private readonly useCases: TagUseCases) {}
  execute(query: ListTagsQuery) {
    return this.useCases.list(query.scope)
  }
}

@QueryHandler(GetDocQuery)
export class GetDocHandler implements IQueryHandler<GetDocQuery> {
  constructor(@Inject(DocUseCases) private readonly useCases: DocUseCases) {}
  execute(query: GetDocQuery) {
    return this.useCases.get(query.scope, query.id)
  }
}

@QueryHandler(ListDocVersionsQuery)
export class ListDocVersionsHandler implements IQueryHandler<ListDocVersionsQuery> {
  constructor(@Inject(DocUseCases) private readonly useCases: DocUseCases) {}
  execute(query: ListDocVersionsQuery) {
    return this.useCases.listVersions(query.scope, query.id)
  }
}

export const CONTENT_QUERY_HANDLERS = [
  GetUploadStatusHandler,
  ListAssetsHandler,
  GetAssetHandler,
  GetVersionDownloadHandler,
  ListJobsHandler,
  GetJobHandler,
  GetUsageHandler,
  ListProjectsHandler,
  ListTagsHandler,
  ListSavedViewsHandler,
  GetDocHandler,
  ListDocVersionsHandler
]
