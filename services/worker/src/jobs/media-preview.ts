import { spawn } from 'node:child_process'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Injectable } from '@nestjs/common'

import { PermanentJobError, TransientJobError } from './job.error'
import { MEDIA_DEMUXERS } from './media-probe'

export const MEDIA_PREVIEWER = Symbol('MediaPreviewer')

/** A preview fits inside 1280×720, or 720×1280 for portrait video. It is never larger than the original. */
export const PREVIEW_LONG_EDGE = 1280
export const PREVIEW_SHORT_EDGE = 720

export const PREVIEW_FORMATS = {
  video: { mime: 'video/mp4', filename: 'preview.mp4' },
  audio: { mime: 'audio/mp4', filename: 'preview.m4a' }
} as const

/** Audio every current browser plays as it is; anything else gets an AAC preview. */
const PLAYABLE_AUDIO = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/flac',
  'audio/x-flac'
])

/**
 * Video always gets a preview: originals come in codecs and sizes a browser may not play or cannot
 * seek quickly. Audio only when its format is one browsers do not play.
 */
export function needsPreview(type: string, mime: string): type is 'video' | 'audio' {
  if (type === 'video') return true
  if (type !== 'audio') return false
  return !PLAYABLE_AUDIO.has((mime.split(';')[0] ?? '').trim().toLowerCase())
}

/** ffmpeg arguments for one preview file; the input is restricted exactly like the probe's. */
export function previewArgs(url: string, kind: 'video' | 'audio', output: string): string[] {
  const input = [
    '-v',
    'error',
    '-nostdin',
    '-protocol_whitelist',
    'http,https,tcp,tls',
    '-format_whitelist',
    MEDIA_DEMUXERS,
    '-i',
    url
  ]
  const audio = ['-c:a', 'aac', '-b:a', '128k', '-ac', '2']
  // The index sits at the front of the file, so playback and seeking start before it has all arrived.
  const container = ['-map_metadata', '-1', '-movflags', '+faststart', '-f', 'mp4', '-progress', 'pipe:1', '-y', output]
  if (kind === 'audio') return [...input, '-map', '0:a:0', '-vn', '-sn', '-dn', ...audio, ...container]
  // Landscape fits 1280×720, portrait 720×1280; never upscale; keep the aspect ratio and even dimensions.
  const long = PREVIEW_LONG_EDGE
  const short = PREVIEW_SHORT_EDGE
  const scale =
    `scale=w='if(gte(iw,ih),min(${long},iw),min(${short},iw))'` +
    `:h='if(gte(iw,ih),min(${short},ih),min(${long},ih))'` +
    ':force_original_aspect_ratio=decrease:force_divisible_by=2'
  return [
    ...input,
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-sn',
    '-dn',
    '-vf',
    scale,
    '-fpsmax',
    '30',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '28',
    '-pix_fmt',
    'yuv420p',
    ...audio,
    ...container
  ]
}

/** Four times the running time, at least ten minutes and at most three hours. */
export function previewTimeoutMs(durationMs: number | null): number {
  return Math.min(3 * 3_600_000, Math.max(600_000, (durationMs ?? 0) * 4))
}

/** Reads how far ffmpeg is from a chunk of its `-progress` output: 0–100, or null when it does not say. */
export function previewProgress(chunk: string, durationMs: number | null): number | null {
  if (!durationMs || durationMs <= 0) return null
  const matches = [...chunk.matchAll(/^out_time_(?:us|ms)=(\d+)$/gm)]
  const last = matches[matches.length - 1]?.[1]
  if (!last) return null
  // Both keys count microseconds; `out_time_ms` is a long-standing misnomer in ffmpeg.
  return Math.max(0, Math.min(100, Math.round((Number(last) / 1000 / durationMs) * 100)))
}

export interface PreviewFile {
  path: string
  sizeBytes: number
  mime: string
  filename: string
  /** Removes the temporary file; safe to call more than once. */
  dispose(): Promise<void>
}

export interface MediaPreviewer {
  /** Transcodes a preview from a URL the worker itself signed into a temporary file. */
  preview(
    url: string,
    kind: 'video' | 'audio',
    durationMs: number | null,
    onProgress: (percent: number) => void
  ): Promise<PreviewFile>
}

const UNREADABLE =
  /Invalid data found|moov atom not found|not on whitelist|could not find codec|matches no streams|does not contain any stream/i

@Injectable()
export class FfmpegMediaPreviewer implements MediaPreviewer {
  private readonly binary = process.env['FFMPEG_PATH'] || 'ffmpeg'

  async preview(
    url: string,
    kind: 'video' | 'audio',
    durationMs: number | null,
    onProgress: (percent: number) => void
  ): Promise<PreviewFile> {
    const directory = await mkdtemp(join(tmpdir(), 'postfly-preview-'))
    const dispose = () => rm(directory, { recursive: true, force: true })
    const { mime, filename } = PREVIEW_FORMATS[kind]
    const path = join(directory, filename)
    try {
      await this.run(previewArgs(url, kind, path), previewTimeoutMs(durationMs), chunk => {
        const percent = previewProgress(chunk, durationMs)
        if (percent !== null) onProgress(percent)
      })
      const { size } = await stat(path)
      if (size === 0) throw new TransientJobError('ffmpeg_failed', 'ffmpeg produced an empty preview')
      return { path, sizeBytes: size, mime, filename, dispose }
    } catch (error) {
      await dispose()
      throw error
    }
  }

  private run(args: string[], timeoutMs: number, onOutput: (chunk: string) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.binary, args, { stdio: ['ignore', 'pipe', 'pipe'] })
      let stderr = ''
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        child.kill('SIGKILL')
      }, timeoutMs)
      child.stdout.setEncoding('utf8').on('data', onOutput)
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
        stderr = (stderr + chunk).slice(-4000)
      })
      child.on('error', error => {
        clearTimeout(timer)
        const missing = (error as NodeJS.ErrnoException).code === 'ENOENT'
        reject(
          new TransientJobError(
            missing ? 'ffmpeg_unavailable' : 'ffmpeg_failed',
            missing ? `ffmpeg was not found (${this.binary})` : 'ffmpeg could not be started'
          )
        )
      })
      child.on('close', code => {
        clearTimeout(timer)
        if (code === 0) resolve()
        // Never echo ffmpeg's output: it contains the signed URL.
        else if (timedOut) reject(new TransientJobError('ffmpeg_failed', 'ffmpeg timed out'))
        else if (UNREADABLE.test(stderr)) {
          reject(new PermanentJobError('unreadable_media', 'The file could not be read as media'))
        } else reject(new TransientJobError('ffmpeg_failed', 'ffmpeg failed'))
      })
    })
  }
}
