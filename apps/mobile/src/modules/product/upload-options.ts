import type { UploadQueueOptions } from '@libs/api-client'

import { fileUploadTransport } from './file-upload'
import { createUploadJournal } from './upload-journal'

/** 传给上传队列的固定设置；必须是同一个对象，队列才不会在每次渲染时重建。 */
export const MOBILE_UPLOAD_OPTIONS: UploadQueueOptions = {
  transport: fileUploadTransport,
  singlePart: true,
  journal: createUploadJournal()
}
