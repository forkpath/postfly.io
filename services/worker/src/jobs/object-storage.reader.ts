import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'

import { DeleteObjectsCommand, GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

/**
 * The worker's access to stored files. Tools get a short-lived URL instead of credentials; the only
 * write is deleting the files of assets that were purged.
 */
@Injectable()
export class ObjectStorageReader {
  private readonly client: S3Client
  private readonly bucket: string

  constructor(config: ConfigService) {
    const endpoint = config.get<string>('storage.endpoint', '')
    this.bucket = config.get<string>('storage.bucket', 'postfly')
    this.client = new S3Client({
      region: config.get<string>('storage.region', 'us-east-1'),
      credentials: {
        accessKeyId: config.get<string>('storage.accessKeyId', ''),
        secretAccessKey: config.get<string>('storage.accessKeySecret', '')
      },
      ...(endpoint ? { endpoint } : {}),
      ...(endpoint && !endpoint.includes('.amazonaws.com') ? { forcePathStyle: true } : {})
    })
  }

  signedReadUrl(key: string, expiresInSeconds: number): Promise<string> {
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: key }), {
      expiresIn: expiresInSeconds
    })
  }

  /** Deletes objects in batches of 1000, the most one request may carry. Missing keys are not an error. */
  async remove(keys: string[]): Promise<void> {
    for (let offset = 0; offset < keys.length; offset += 1000) {
      await this.client.send(
        new DeleteObjectsCommand({
          Bucket: this.bucket,
          Delete: { Objects: keys.slice(offset, offset + 1000).map(Key => ({ Key })), Quiet: true }
        })
      )
    }
  }
}
