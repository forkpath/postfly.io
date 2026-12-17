import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'

import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

/** Read-only access to stored originals; the worker hands tools a short-lived URL instead of credentials. */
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
}
