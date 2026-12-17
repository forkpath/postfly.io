import { execFile } from 'node:child_process'

import { Injectable } from '@nestjs/common'

import { PermanentJobError, TransientJobError } from './job.error'

export interface MediaMetadata {
  width: number | null
  height: number | null
  durationMs: number | null
}

export const MEDIA_PROBE = Symbol('MediaProbe')

export interface MediaProbe {
  /** Reads metadata from a URL the worker itself signed. */
  probe(url: string, kind: 'image' | 'video' | 'audio'): Promise<MediaMetadata>
}

/**
 * Containers ffprobe may open. Playlist and script formats (HLS, DASH, concat, SVG) are left out on
 * purpose: they can make ffprobe fetch other URLs, and the file being probed is user-supplied.
 */
export const MEDIA_DEMUXERS = [
  'mov,mp4,m4a,3gp,3g2,mj2',
  'matroska,webm',
  'mp3',
  'wav',
  'flac',
  'ogg',
  'aac',
  'avi',
  'mpegts',
  'mpeg',
  'asf',
  'flv',
  'aiff',
  'caf',
  'png_pipe',
  'jpeg_pipe',
  'webp_pipe',
  'gif',
  'bmp_pipe',
  'tiff_pipe',
  'jpegxl_pipe'
].join(',')

interface FfprobeOutput {
  streams?: Array<{ codec_type?: string; width?: number; height?: number; duration?: string }>
  format?: { duration?: string }
}

function positiveInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null
}

function milliseconds(value: unknown): number | null {
  const seconds = typeof value === 'string' ? Number(value) : NaN
  return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : null
}

/** Turns ffprobe's JSON into the metadata an asset stores; throws when the file is not what its type claims. */
export function readFfprobeOutput(raw: string, kind: 'image' | 'video' | 'audio'): MediaMetadata {
  let output: FfprobeOutput
  try {
    output = JSON.parse(raw) as FfprobeOutput
  } catch {
    throw new TransientJobError('ffprobe_output_invalid', 'ffprobe did not return JSON')
  }
  const streams = output.streams ?? []
  const video = streams.find(stream => stream.codec_type === 'video')
  const audio = streams.find(stream => stream.codec_type === 'audio')
  const width = positiveInt(video?.width)
  const height = positiveInt(video?.height)

  if (kind === 'audio') {
    if (!audio) throw new PermanentJobError('unreadable_media', 'The file has no audio stream')
    return { width: null, height: null, durationMs: milliseconds(output.format?.duration ?? audio.duration) }
  }
  if (!video || width === null || height === null) {
    throw new PermanentJobError('unreadable_media', `The file has no readable ${kind} stream`)
  }
  if (kind === 'image') return { width, height, durationMs: null }
  return { width, height, durationMs: milliseconds(output.format?.duration ?? video.duration) }
}

const UNREADABLE = /Invalid data found|moov atom not found|not on whitelist|Invalid argument|could not find codec/i

@Injectable()
export class FfprobeMediaProbe implements MediaProbe {
  private readonly binary = process.env['FFPROBE_PATH'] || 'ffprobe'

  probe(url: string, kind: 'image' | 'video' | 'audio'): Promise<MediaMetadata> {
    const args = [
      '-v',
      'error',
      '-protocol_whitelist',
      'http,https,tcp,tls',
      '-format_whitelist',
      MEDIA_DEMUXERS,
      '-print_format',
      'json',
      '-show_entries',
      'format=duration:stream=codec_type,width,height,duration',
      url
    ]
    return new Promise((resolve, reject) => {
      execFile(this.binary, args, { timeout: 60_000, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
        if (error) {
          const code = (error as NodeJS.ErrnoException).code
          if (code === 'ENOENT') {
            reject(new TransientJobError('ffprobe_unavailable', `ffprobe was not found (${this.binary})`))
          } else if (UNREADABLE.test(stderr)) {
            reject(new PermanentJobError('unreadable_media', 'The file could not be read as media'))
          } else {
            // Never echo the signed URL into the job row.
            reject(new TransientJobError('ffprobe_failed', error.killed ? 'ffprobe timed out' : 'ffprobe failed'))
          }
          return
        }
        try {
          resolve(readFfprobeOutput(stdout, kind))
        } catch (failure) {
          reject(failure)
        }
      })
    })
  }
}
