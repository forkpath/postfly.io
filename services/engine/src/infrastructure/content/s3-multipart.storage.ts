import type { MultipartStorage, SignReadOptions, StoredPart } from '~/domain/content/content.ports'

import { Inject, Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'

import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListPartsCommand,
  S3Client,
  UploadPartCommand
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

function isMissing(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const candidate = error as { name?: string; $metadata?: { httpStatusCode?: number } }
  return (
    candidate.name === 'NotFound' ||
    candidate.name === 'NoSuchKey' ||
    candidate.name === 'NoSuchUpload' ||
    candidate.$metadata?.httpStatusCode === 404
  )
}

/** S3 returns ETags wrapped in quotes; clients may or may not keep them. */
export function normalizeEtag(etag: string): string {
  return etag.replace(/^(W\/)?"|"$/g, '')
}

/** RFC 6266: an ASCII fallback plus the UTF-8 name, so non-Latin titles survive the download. */
export function contentDisposition(disposition: 'attachment' | 'inline', filename: string): string {
  const fallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  )
  return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encoded}`
}

/** AWS S3 in deployed environments, MinIO locally; both speak the same multipart API. */
@Injectable()
export class S3MultipartStorage implements MultipartStorage {
  private readonly client: S3Client
  private readonly signer: S3Client
  private readonly bucket: string

  constructor(@Inject(ConfigService) config: ConfigService) {
    const region = config.get<string>('storage.region', 'us-east-1')
    const endpoint = config.get<string>('storage.endpoint', '')
    // Browsers and phones upload to the public endpoint; the server may reach storage on an internal one.
    const publicEndpoint = config.get<string>('storage.publicEndpoint', '') || endpoint
    const credentials = {
      accessKeyId: config.get<string>('storage.accessKeyId', ''),
      secretAccessKey: config.get<string>('storage.accessKeySecret', '')
    }
    this.bucket = config.get<string>('storage.bucket', 'postfly')
    const build = (target: string) =>
      new S3Client({
        region,
        credentials,
        // Presigned part URLs must not carry SDK-computed checksums: the browser sends the bytes, not the SDK.
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
        ...(target ? { endpoint: target } : {}),
        ...(target && !target.includes('.amazonaws.com') ? { forcePathStyle: true } : {})
      })
    this.client = build(endpoint)
    this.signer = publicEndpoint === endpoint ? this.client : build(publicEndpoint)
  }

  async begin(key: string, mime: string): Promise<{ storageUploadId: string }> {
    const result = await this.client.send(
      new CreateMultipartUploadCommand({ Bucket: this.bucket, Key: key, ContentType: mime })
    )
    if (!result.UploadId) throw new Error('Object storage did not return an upload id')
    return { storageUploadId: result.UploadId }
  }

  signPart(key: string, storageUploadId: string, partNumber: number, expiresInSeconds: number): Promise<string> {
    return getSignedUrl(
      this.signer,
      new UploadPartCommand({ Bucket: this.bucket, Key: key, UploadId: storageUploadId, PartNumber: partNumber }),
      { expiresIn: expiresInSeconds }
    )
  }

  async listParts(key: string, storageUploadId: string): Promise<StoredPart[]> {
    const parts: StoredPart[] = []
    let marker: string | undefined
    try {
      do {
        const page = await this.client.send(
          new ListPartsCommand({ Bucket: this.bucket, Key: key, UploadId: storageUploadId, PartNumberMarker: marker })
        )
        for (const part of page.Parts ?? []) {
          if (part.PartNumber && part.ETag && part.Size) {
            parts.push({ partNumber: part.PartNumber, etag: normalizeEtag(part.ETag), sizeBytes: part.Size })
          }
        }
        marker = page.IsTruncated ? page.NextPartNumberMarker : undefined
      } while (marker)
    } catch (error) {
      if (isMissing(error)) return []
      throw error
    }
    return parts.sort((a, b) => a.partNumber - b.partNumber)
  }

  async complete(
    key: string,
    storageUploadId: string,
    parts: Array<{ partNumber: number; etag: string }>
  ): Promise<void> {
    await this.client.send(
      new CompleteMultipartUploadCommand({
        Bucket: this.bucket,
        Key: key,
        UploadId: storageUploadId,
        MultipartUpload: { Parts: parts.map(part => ({ PartNumber: part.partNumber, ETag: part.etag })) }
      })
    )
  }

  async abort(key: string, storageUploadId: string): Promise<void> {
    try {
      await this.client.send(
        new AbortMultipartUploadCommand({ Bucket: this.bucket, Key: key, UploadId: storageUploadId })
      )
    } catch (error) {
      if (!isMissing(error)) throw error
    }
  }

  async stat(key: string): Promise<{ sizeBytes: number } | null> {
    try {
      const head = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }))
      return { sizeBytes: head.ContentLength ?? 0 }
    } catch (error) {
      if (isMissing(error)) return null
      throw error
    }
  }

  async remove(keys: string[]): Promise<void> {
    for (let index = 0; index < keys.length; index += 1000) {
      await this.client.send(
        new DeleteObjectsCommand({
          Bucket: this.bucket,
          Delete: { Objects: keys.slice(index, index + 1000).map(Key => ({ Key })), Quiet: true }
        })
      )
    }
  }

  signRead(key: string, options: SignReadOptions): Promise<string> {
    return getSignedUrl(
      this.signer,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ...(options.download
          ? {
              ResponseContentDisposition: contentDisposition(options.download.disposition, options.download.filename)
            }
          : {})
      }),
      { expiresIn: options.expiresInSeconds, signingDate: options.signedAt }
    )
  }
}
