import { execFile } from 'node:child_process'

import { Injectable } from '@nestjs/common'

import { MEDIA_DEMUXERS } from './media-probe'

export const MEDIA_THUMBNAILER = Symbol('MediaThumbnailer')

export const THUMBNAIL_MIME = 'image/webp'
export const THUMBNAIL_FILENAME = 'thumbnail.webp'
/** Longest edge of a Library card thumbnail, in pixels. */
export const THUMBNAIL_MAX_EDGE = 640
/** Size of the waveform drawn for an audio file. */
export const WAVEFORM_SIZE = { width: 640, height: 160 } as const

export interface MediaThumbnailer {
  /**
   * Draws a WebP preview from a URL the worker itself signed: the picture scaled down, a frame of the
   * video, or the waveform of the audio. `durationMs` picks the video frame.
   */
  thumbnail(url: string, kind: 'image' | 'video' | 'audio', durationMs: number | null): Promise<Buffer>
}

/** A frame one second in, or a tenth of the way through a clip shorter than ten seconds. */
export function thumbnailSeekSeconds(durationMs: number | null): number {
  if (!durationMs || durationMs <= 0) return 0
  return Math.min(1, durationMs / 10_000)
}

/** ffmpeg arguments for one preview; the input is restricted exactly like the probe's. */
export function thumbnailArgs(url: string, kind: 'image' | 'video' | 'audio', durationMs: number | null): string[] {
  const input = ['-v', 'error', '-protocol_whitelist', 'http,https,tcp,tls', '-format_whitelist', MEDIA_DEMUXERS]
  const output = ['-frames:v', '1', '-c:v', 'libwebp', '-quality', '75', '-f', 'webp', 'pipe:1']
  if (kind === 'audio') {
    const { width, height } = WAVEFORM_SIZE
    return [...input, '-i', url, '-filter_complex', `showwavespic=s=${width}x${height}:colors=0x8A9A5B`, ...output]
  }
  // Never upscale; keep the aspect ratio and even dimensions.
  const scale = `scale='min(${THUMBNAIL_MAX_EDGE},iw)':'min(${THUMBNAIL_MAX_EDGE},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`
  const seek = kind === 'video' ? ['-ss', thumbnailSeekSeconds(durationMs).toFixed(3)] : []
  return [...input, ...seek, '-i', url, '-an', '-vf', scale, ...output]
}

@Injectable()
export class FfmpegMediaThumbnailer implements MediaThumbnailer {
  private readonly binary = process.env['FFMPEG_PATH'] || 'ffmpeg'

  thumbnail(url: string, kind: 'image' | 'video' | 'audio', durationMs: number | null): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      execFile(
        this.binary,
        thumbnailArgs(url, kind, durationMs),
        { timeout: 120_000, maxBuffer: 16 * 1024 * 1024, encoding: 'buffer' },
        (error, stdout) => {
          // Never echo the signed URL: the caller only learns that no preview could be drawn.
          if (error) reject(new Error(error.killed ? 'ffmpeg timed out' : 'ffmpeg failed'))
          else if (stdout.length === 0) reject(new Error('ffmpeg produced no image'))
          else resolve(stdout)
        }
      )
    })
  }
}
