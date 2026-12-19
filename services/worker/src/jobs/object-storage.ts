import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { Readable } from 'node:stream'

import { Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'

import { DeleteObjectsCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

/**
 * The worker's access to stored files. Tools get a short-lived URL instead of credentials; the worker
 * itself writes the renditions it makes and deletes the files of purged assets.
 */
@Injectable()
export class ObjectStorage {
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

  /** SHA-256 of an object, read as a stream so a multi-gigabyte original never sits in memory. */
  async sha256(key: string): Promise<string> {
    const response = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }))
    const hash = createHash('sha256')
    for await (const chunk of response.Body as Readable) hash.update(chunk as Buffer)
    return hash.digest('hex')
  }

  /** Reads a small object into memory; null when it is larger than `maxBytes`. */
  async read(key: string, maxBytes: number): Promise<Buffer | null> {
    const response = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }))
    const body = response.Body as Readable
    if ((response.ContentLength ?? 0) > maxBytes) {
      body.destroy()
      return null
    }
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of body) {
      size += (chunk as Buffer).length
      if (size > maxBytes) {
        body.destroy()
        return null
      }
      chunks.push(chunk as Buffer)
    }
    return Buffer.concat(chunks)
  }

  async put(key: string, body: Buffer, mime: string): Promise<void> {
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: mime }))
  }

  /** Uploads a file from disk as a stream, so a large rendition never sits in memory. */
  async putFile(key: string, path: string, mime: string): Promise<void> {
    const { size } = await stat(path)
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: createReadStream(path),
        ContentLength: size,
        ContentType: mime
      })
    )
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
