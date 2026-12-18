import { createZodDto } from 'nestjs-zod'

import {
  assetBatchReqSchema,
  completeUploadReqSchema,
  createDocReqSchema,
  createProjectReqSchema,
  createSavedViewReqSchema,
  createTagReqSchema,
  createUploadReqSchema,
  docMemberParamsSchema,
  entityParamsSchema,
  listAssetsReqSchema,
  listJobsReqSchema,
  organizationParamsSchema,
  setDocMemberReqSchema,
  signUploadPartsReqSchema,
  updateAssetReqSchema,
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

export class CreateProjectDto extends createZodDto(createProjectReqSchema) {}
export class UpdateProjectDto extends createZodDto(updateProjectReqSchema) {}

export class CreateTagDto extends createZodDto(createTagReqSchema) {}
export class UpdateTagDto extends createZodDto(updateTagReqSchema) {}

export class AssetBatchDto extends createZodDto(assetBatchReqSchema) {}

export class CreateSavedViewDto extends createZodDto(createSavedViewReqSchema) {}
export class UpdateSavedViewDto extends createZodDto(updateSavedViewReqSchema) {}

export class CreateDocDto extends createZodDto(createDocReqSchema) {}
export class UpdateDocDto extends createZodDto(updateDocReqSchema) {}
export class DocMemberParamsDto extends createZodDto(docMemberParamsSchema) {}
export class SetDocMemberDto extends createZodDto(setDocMemberReqSchema) {}
