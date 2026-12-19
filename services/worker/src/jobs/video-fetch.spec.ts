// @vitest-environment node
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { fetchVideo, VideoFetchError, ytDlpArguments, ytDlpFailure } from './video-fetch'

const PAGE = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'

describe('@m1.3 C-1.4 the yt-dlp command line', () => {
  const args = ytDlpArguments(PAGE, { directory: '/tmp/work', maxBytes: 1024, timeoutMs: 1000 })

  it('reads no configuration, takes one video, and caps its size', () => {
    expect(args).toContain('--ignore-config')
    expect(args).toContain('--no-playlist')
    expect(args.slice(args.indexOf('--max-downloads'), args.indexOf('--max-downloads') + 2)).toEqual([
      '--max-downloads',
      '1'
    ])
    expect(args.slice(args.indexOf('--max-filesize'), args.indexOf('--max-filesize') + 2)).toEqual([
      '--max-filesize',
      '1024'
    ])
    expect(args.slice(args.indexOf('-o'), args.indexOf('-o') + 2)).toEqual(['-o', '/tmp/work/video.%(ext)s'])
    expect(args).not.toContain('--exec')
    expect(args).not.toContain('--cookies')
    expect(args).not.toContain('--cookies-from-browser')
  })

  it('passes the address last, after --, so it is never read as an option', () => {
    const hostile = ytDlpArguments('--exec=rm -rf /', { directory: '/tmp/work', maxBytes: 1, timeoutMs: 1 })
    expect(hostile.slice(-2)).toEqual(['--', '--exec=rm -rf /'])
    expect(args.slice(-2)).toEqual(['--', PAGE])
  })
})

describe('@m1.3 C-1.4 what a failed download means', () => {
  it('does not try again for a video that cannot be had', () => {
    for (const line of [
      'ERROR: [youtube] abc: Video unavailable. This video is private',
      "ERROR: [youtube] abc: Private video. Sign in if you've been granted access to this video",
      'ERROR: Unsupported URL: https://www.youtube.com/feed',
      'ERROR: [BiliBili] 1: This video is only available for members-only',
      'ERROR: [twitter] 1: No video could be found in this tweet'
    ]) {
      expect(ytDlpFailure(`WARNING: slow\n${line}\n`), line).toMatchObject({ code: 'video_unavailable', retry: false })
    }
  })

  it('tries again for anything else, and never echoes more than the last error line', () => {
    const failure = ytDlpFailure(
      'ERROR: first\nWARNING: x\nERROR: [youtube] abc: HTTP Error 503: Service Unavailable\n'
    )
    expect(failure).toMatchObject({ code: 'download_failed', retry: true })
    expect(failure.message).toBe('[youtube] abc: HTTP Error 503: Service Unavailable')
    expect(ytDlpFailure('')).toMatchObject({ code: 'download_failed', retry: true, message: 'The download failed' })
    expect(ytDlpFailure(`ERROR: ${'x'.repeat(5000)}`).message.length).toBeLessThanOrEqual(300)
  })
})

describe('@m1.3 C-1.4 downloading through yt-dlp', () => {
  let work: string
  let directory: string
  const previous = process.env['YT_DLP_PATH']

  /** A stand-in for yt-dlp: a shell script that sees the same arguments the real one would. */
  async function tool(body: string): Promise<void> {
    const path = join(work, 'yt-dlp')
    await writeFile(path, `#!/bin/sh\necho "$@" > "${join(work, 'args')}"\n${body}\n`)
    await chmod(path, 0o755)
    process.env['YT_DLP_PATH'] = path
  }
  const options = (maxBytes = 1024, timeoutMs = 5000) => ({ directory, maxBytes, timeoutMs })

  beforeEach(async () => {
    work = await mkdtemp(join(tmpdir(), 'video-fetch-spec-'))
    directory = join(work, 'out')
    await mkdir(directory)
  })
  afterEach(async () => {
    if (previous === undefined) delete process.env['YT_DLP_PATH']
    else process.env['YT_DLP_PATH'] = previous
    await rm(work, { recursive: true, force: true })
  })

  it('returns the file, its type, its size and the title the site gave', async () => {
    await tool(`printf 'movie' > "${join(work, 'out', 'video.mp4')}"\necho 'A talk about harbors'`)
    await expect(fetchVideo(PAGE, options())).resolves.toEqual({
      path: join(directory, 'video.mp4'),
      contentType: 'video/mp4',
      sizeBytes: 5,
      title: 'A talk about harbors'
    })
    expect((await readFile(join(work, 'args'), 'utf8')).trim().endsWith(`-- ${PAGE}`)).toBe(true)
  })

  it('accepts the exit code yt-dlp uses after --max-downloads, another container, and a missing title', async () => {
    await tool(`printf 'movie' > "${join(work, 'out', 'video.webm')}"\necho NA\nexit 101`)
    await expect(fetchVideo(PAGE, options())).resolves.toMatchObject({ contentType: 'video/webm', title: null })
  })

  it('reports a video that was skipped for its size, and one that came out over the limit', async () => {
    await tool('exit 0')
    await expect(fetchVideo(PAGE, options())).rejects.toMatchObject({ code: 'no_video', retry: false })
    await tool(`printf 'movie!' > "${join(work, 'out', 'video.mp4')}"`)
    await expect(fetchVideo(PAGE, options(5))).rejects.toMatchObject({ code: 'too_large', retry: false })
  })

  it('reports a refused video, a broken run, a run that takes too long and a missing tool', async () => {
    await tool(`echo 'ERROR: [youtube] abc: Video unavailable' >&2\nexit 1`)
    await expect(fetchVideo(PAGE, options())).rejects.toMatchObject({ code: 'video_unavailable', retry: false })
    await tool(`echo 'ERROR: [youtube] abc: HTTP Error 503' >&2\nexit 1`)
    await expect(fetchVideo(PAGE, options())).rejects.toMatchObject({ code: 'download_failed', retry: true })
    await tool('exec sleep 30')
    await expect(fetchVideo(PAGE, options(1024, 200))).rejects.toMatchObject({ code: 'timeout', retry: true })
    process.env['YT_DLP_PATH'] = join(work, 'missing')
    const missing = await fetchVideo(PAGE, options()).catch((error: unknown) => error)
    expect(missing).toBeInstanceOf(VideoFetchError)
    expect(missing).toMatchObject({ code: 'yt_dlp_unavailable', retry: true })
  })
})
