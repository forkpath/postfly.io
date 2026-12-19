import { createZodDto } from 'nestjs-zod'

import {
  assetBatchReqSchema,
  completeUploadReqSchema,
  createDocCommentReqSchema,
  createDocCommentThreadReqSchema,
  createDocReqSchema,
  createProjectReqSchema,
  createSavedViewReqSchema,
  createTagReqSchema,
  createUploadReqSchema,
  docCommentThreadParamsSchema,
  docMemberParamsSchema,
  entityParamsSchema,
  importDocReqSchema,
  ingestImageReqSchema,
  ingestUrlReqSchema,
  ingestVideoReqSchema,
  listAssetsReqSchema,
  listJobsReqSchema,
  listNotificationsReqSchema,
  markNotificationsReadReqSchema,
  organizationParamsSchema,
  registerPushDeviceReqSchema,
  removePushDeviceReqSchema,
  setDocMemberReqSchema,
  signUploadPartsReqSchema,
  updateAssetReqSchema,
  updateDocCommentThreadReqSchema,
  updateDocReqSchema,
  updateProjectReqSchema,
  updateSavedViewReqSchema,
  updateTagReqSchema,
  versionDownloadReqSchema,
  versionParamsSchema
} from '@libs/asset-contract'

export class OrganizationParamsDto extends createZodDto(organizationParamsSchema) {}
export class EntityParamsDto extends createZodDto(entityParamsSchema) {}
export class VersionParamsDto extends createZodDto(versionParamsSchema) {}
export class VersionDownloadDto extends createZodDto(versionDownloadReqSchema) {}

export class CreateUploadDto extends createZodDto(createUploadReqSchema) {}
export class SignUploadPartsDto extends createZodDto(signUploadPartsReqSchema) {}
export class CompleteUploadDto extends createZodDto(completeUploadReqSchema) {}

export class ListAssetsDto extends createZodDto(listAssetsReqSchema) {}
export class UpdateAssetDto extends createZodDto(updateAssetReqSchema) {}

export class ListJobsDto extends createZodDto(listJobsReqSchema) {}
export class IngestImageDto extends createZodDto(ingestImageReqSchema) {}
export class IngestUrlDto extends createZodDto(ingestUrlReqSchema) {}
export class IngestVideoDto extends createZodDto(ingestVideoReqSchema) {}

export class CreateProjectDto extends createZodDto(createProjectReqSchema) {}
export class UpdateProjectDto extends createZodDto(updateProjectReqSchema) {}

export class CreateTagDto extends createZodDto(createTagReqSchema) {}
export class UpdateTagDto extends createZodDto(updateTagReqSchema) {}

export class AssetBatchDto extends createZodDto(assetBatchReqSchema) {}

export class CreateSavedViewDto extends createZodDto(createSavedViewReqSchema) {}
export class UpdateSavedViewDto extends createZodDto(updateSavedViewReqSchema) {}

export class ListNotificationsDto extends createZodDto(listNotificationsReqSchema) {}
export class MarkNotificationsReadDto extends createZodDto(markNotificationsReadReqSchema) {}
export class RegisterPushDeviceDto extends createZodDto(registerPushDeviceReqSchema) {}
export class RemovePushDeviceDto extends createZodDto(removePushDeviceReqSchema) {}

export class CreateDocDto extends createZodDto(createDocReqSchema) {}
export class ImportDocDto extends createZodDto(importDocReqSchema) {}
export class UpdateDocDto extends createZodDto(updateDocReqSchema) {}
export class DocMemberParamsDto extends createZodDto(docMemberParamsSchema) {}
export class SetDocMemberDto extends createZodDto(setDocMemberReqSchema) {}
export class DocCommentThreadParamsDto extends createZodDto(docCommentThreadParamsSchema) {}
export class CreateDocCommentThreadDto extends createZodDto(createDocCommentThreadReqSchema) {}
export class CreateDocCommentDto extends createZodDto(createDocCommentReqSchema) {}
export class UpdateDocCommentThreadDto extends createZodDto(updateDocCommentThreadReqSchema) {}
