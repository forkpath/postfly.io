#!/usr/bin/env node
// Fills one workspace with many ready assets, each with its own thumbnail in object storage,
// so the Library can be measured at size (acceptance M1.1-A6). Local and test environments only.
//
//   pnpm dotenv -e .env -- node scripts/testing/seed-library.mjs --count 10000
//   pnpm dotenv -e .env -- node scripts/testing/seed-library.mjs --purge
//
// Options: --email <account> (default developer+user@example.test), --count <n> (default 10000).
// Seeded assets carry source_url `seed://library-perf`; --purge removes exactly those, rows and files.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { DeleteObjectsCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import pg from 'pg'

const MARK = 'seed://library-perf'
const THUMBNAILS = 24
const BATCH = 500

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const index = args.indexOf(name)
  return index === -1 ? fallback : args[index + 1]
}
const email = option('--email', 'developer+user@example.test')
const count = Number(option('--count', '10000'))
const purge = args.includes('--purge')

const required = ['POSTGRES_DATABASE_URL', 'STORAGE_BUCKET', 'STORAGE_ACCESS_KEY_ID', 'STORAGE_ACCESS_KEY_SECRET']
const missing = required.filter(name => !process.env[name])
if (missing.length > 0)
  throw new Error(`Missing environment: ${missing.join(', ')}. Run through dotenv with the local .env.`)
if (!process.env.STORAGE_END_POINT)
  throw new Error(
    'STORAGE_END_POINT is empty: this looks like a deployed environment. The seeder only runs against local storage.'
  )
if (!Number.isInteger(count) || count < 1 || count > 200_000) throw new Error('--count must be between 1 and 200000')

const bucket = process.env.STORAGE_BUCKET
const storage = new S3Client({
  region: process.env.STORAGE_REGION || 'us-east-1',
  endpoint: process.env.STORAGE_END_POINT,
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.STORAGE_ACCESS_KEY_ID,
    secretAccessKey: process.env.STORAGE_ACCESS_KEY_SECRET
  }
})
const db = new pg.Client({ connectionString: process.env.POSTGRES_DATABASE_URL })
await db.connect()

/** Runs `work` over `items`, at most `limit` at a time. */
async function pooled(items, limit, work) {
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await work(items[next++])
    })
  )
}

try {
  if (purge) {
    const { rows } = await db.query(
      `SELECT v."storage_key" FROM "content"."asset_version" v
       JOIN "content"."asset" a ON a."id" = v."asset_id" WHERE a."source_url" = $1`,
      [MARK]
    )
    const keys = rows.map(row => row.storage_key)
    for (let start = 0; start < keys.length; start += 1000) {
      await storage.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Objects: keys.slice(start, start + 1000).map(Key => ({ Key })), Quiet: true }
        })
      )
    }
    const removed = await db.query(`DELETE FROM "content"."asset" WHERE "source_url" = $1`, [MARK])
    console.log(`Removed ${removed.rowCount} seeded assets and ${keys.length} stored files.`)
  } else {
    const owner = await db.query(
      `SELECT u."id" AS "userId", m."organization_id" AS "organizationId"
       FROM "public"."user" u JOIN "public"."member" m ON m."user_id" = u."id"
       WHERE u."email" = $1 ORDER BY m."created_at" LIMIT 1`,
      [email]
    )
    if (owner.rowCount === 0)
      throw new Error(`${email} has no workspace yet. Sign in once in the browser so one is created, then run again.`)
    const { userId, organizationId } = owner.rows[0]

    // A handful of different pictures, reused: enough variety for the grid to look and paint like a real library.
    const dir = mkdtempSync(join(tmpdir(), 'postfly-seed-'))
    const pictures = Array.from({ length: THUMBNAILS }, (_, index) => {
      const file = join(dir, `${index}.webp`)
      const source =
        index % 2 === 0 ? `testsrc2=size=480x400:rate=1` : `mandelbrot=size=480x400:rate=1:start_scale=${1 + index}`
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        source,
        '-ss',
        String(index),
        '-frames:v',
        '1',
        file
      ])
      return readFileSync(file)
    })
    rmSync(dir, { recursive: true, force: true })

    const adjectives = ['Quiet', 'Bright', 'Coastal', 'Urban', 'Golden', 'Misty', 'Northern', 'Hidden', '晨间', '城市']
    const nouns = [
      'harbor',
      'market',
      'interview',
      'teaser',
      'skyline',
      'workshop',
      'podcast',
      'storyboard',
      '街景',
      '访谈'
    ]
    const kinds = [
      { type: 'image', mime: 'image/jpeg', ext: 'jpg', width: 4032, height: 3024, durationMs: null },
      { type: 'video', mime: 'video/mp4', ext: 'mp4', width: 1920, height: 1080, durationMs: 48_000 },
      { type: 'audio', mime: 'audio/mpeg', ext: 'mp3', width: null, height: null, durationMs: 134_000 },
      { type: 'doc', mime: 'text/markdown', ext: 'md', width: null, height: null, durationMs: null }
    ]
    const newest = Date.now()
    const assets = Array.from({ length: count }, (_, index) => {
      const kind = kinds[index % 10 < 5 ? 0 : index % 10 < 8 ? 1 : index % 10 < 9 ? 2 : 3]
      const id = randomUUID()
      return {
        id,
        kind,
        title: `${adjectives[index % adjectives.length]} ${nouns[Math.floor(index / adjectives.length) % nouns.length]} ${index + 1}`,
        sizeBytes: 200_000 + ((index * 7919) % 50_000_000),
        // A minute apart, newest first: equal timestamps would leave the order to the random ids.
        // updated_at is the moment of seeding instead, because that is what the search indexer follows.
        createdAt: new Date(newest - index * 60_000),
        picture: kind.type === 'doc' ? null : pictures[index % THUMBNAILS],
        originalKey: `seed/${organizationId}/${id}/original.${kind.ext}`,
        thumbnailKey: `seed/${organizationId}/${id}/thumbnail.webp`
      }
    })

    let stored = 0
    await pooled(
      assets.filter(asset => asset.picture),
      32,
      async asset => {
        await storage.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: asset.thumbnailKey,
            Body: asset.picture,
            ContentType: 'image/webp'
          })
        )
        stored += 1
        if (stored % 2000 === 0) console.log(`Stored ${stored} thumbnails`)
      }
    )

    for (let start = 0; start < assets.length; start += BATCH) {
      const batch = assets.slice(start, start + BATCH)
      const assetValues = []
      const versionValues = []
      const assetRows = batch.map((asset, row) => {
        assetValues.push(
          asset.id,
          organizationId,
          userId,
          asset.kind.type,
          asset.title,
          MARK,
          asset.kind.mime,
          asset.sizeBytes,
          asset.kind.durationMs,
          asset.kind.width,
          asset.kind.height,
          asset.createdAt
        )
        const at = row * 12
        return `($${at + 1}, $${at + 2}, $${at + 3}, $${at + 4}::"content"."asset_type", $${at + 5}, 'upload', $${at + 6}, 'ready', $${at + 7}, $${at + 8}, $${at + 9}, $${at + 10}, $${at + 11}, $${at + 12}, NOW())`
      })
      const versionRows = []
      const version = (asset, kind, key, mime, size, params) => {
        const at = versionValues.length
        versionValues.push(
          randomUUID(),
          asset.id,
          organizationId,
          userId,
          kind,
          key,
          mime,
          size,
          params,
          asset.createdAt
        )
        versionRows.push(
          `($${at + 1}, $${at + 2}, $${at + 3}, $${at + 4}, $${at + 5}::"content"."asset_version_kind", $${at + 6}, $${at + 7}, $${at + 8}, $${at + 9}::jsonb, $${at + 10})`
        )
      }
      for (const asset of batch) {
        version(asset, 'original', asset.originalKey, asset.kind.mime, asset.sizeBytes, null)
        if (asset.picture)
          version(asset, 'rendition', asset.thumbnailKey, 'image/webp', asset.picture.length, '{"role":"thumbnail"}')
      }
      await db.query('BEGIN')
      await db.query(
        `INSERT INTO "content"."asset" ("id", "organization_id", "user_id", "type", "title", "source", "source_url", "status", "mime", "size_bytes", "duration_ms", "width", "height", "created_at", "updated_at") VALUES ${assetRows.join(', ')}`,
        assetValues
      )
      await db.query(
        `INSERT INTO "content"."asset_version" ("id", "asset_id", "organization_id", "user_id", "kind", "storage_key", "mime", "size_bytes", "params", "created_at") VALUES ${versionRows.join(', ')}`,
        versionValues
      )
      await db.query('COMMIT')
    }
    console.log(`Seeded ${count} assets for ${email} (workspace ${organizationId}). Remove them with --purge.`)
  }
} finally {
  await db.end()
  storage.destroy()
}
