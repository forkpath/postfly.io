import { spawn } from 'node:child_process'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

export interface VideoFetchOptions {
  /** An empty directory of the caller's; the file is left there and the caller removes the directory. */
  directory: string
  maxBytes: number
  timeoutMs: number
}

export interface VideoFetchResult {
  path: string
  contentType: string
  sizeBytes: number
  /** The video's own title on the site, when the site tells. */
  title: string | null
}

/** `retry` says whether another attempt could go differently. */
export class VideoFetchError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retry: boolean
  ) {
    super(message)
    this.name = 'VideoFetchError'
  }
}

/** The download of a page's video, as a dependency: the job is tested without the network. */
export type VideoFetch = (address: string, options: VideoFetchOptions) => Promise<VideoFetchResult>
export const VIDEO_FETCH = Symbol('VideoFetch')

const STEM = 'video'

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mov: 'video/quicktime',
  flv: 'video/x-flv'
}

/**
 * The yt-dlp command line. Nothing of the machine's configuration is read, one video is taken
 * even when the page is also a playlist, and the result is an MP4 with H.264 where the site has
 * one, so it plays in every browser without converting.
 */
export function ytDlpArguments(address: string, options: VideoFetchOptions): string[] {
  return [
    '--ignore-config',
    '--no-playlist',
    '--max-downloads',
    '1',
    '--no-cache-dir',
    '--no-progress',
    '--no-warnings',
    '--no-mtime',
    '--socket-timeout',
    '30',
    '--retries',
    '3',
    '--max-filesize',
    String(options.maxBytes),
    '--match-filters',
    '!is_live',
    '-S',
    'vcodec:h264,res,acodec:aac',
    '--merge-output-format',
    'mp4',
    '--remux-video',
    'mp4',
    '--print',
    'after_move:%(title)s',
    '-o',
    join(options.directory, `${STEM}.%(ext)s`),
    // After `--` nothing is read as an option, whatever the address looks like.
    '--',
    address
  ]
}

const GONE =
  /unsupported url|video unavailable|private video|has been removed|no longer available|not available|does not exist|members[- ]only|sign in|log ?in|login required|age[- ]restricted|copyright|geo[- ]?restricted|no video (formats )?(could be )?found|there is no video|is not a valid url/i

/** What a failed yt-dlp run means: a video that cannot be had is not tried again, anything else is. */
export function ytDlpFailure(stderr: string): VideoFetchError {
  const line =
    stderr
      .split('\n')
      .map(text => text.trim())
      .filter(text => text.startsWith('ERROR:'))
      .pop() ?? ''
  const message = line.replace(/^ERROR:\s*/, '').slice(0, 300)
  if (GONE.test(line)) {
    return new VideoFetchError('video_unavailable', message || 'The video cannot be downloaded', false)
  }
  return new VideoFetchError('download_failed', message || 'The download failed', true)
}

/** Downloads with yt-dlp (`YT_DLP_PATH`, or `yt-dlp` on the path). ffmpeg must be installed for it to join streams. */
export const fetchVideo: VideoFetch = async (address, options) => {
  const binary = process.env['YT_DLP_PATH'] || 'yt-dlp'
  const { stdout } = await run(binary, ytDlpArguments(address, options), options.timeoutMs)

  const name = (await readdir(options.directory)).find(file => file.startsWith(`${STEM}.`) && !file.endsWith('.part'))
  // yt-dlp leaves without an error when the file is over `--max-filesize` or the page is a live stream.
  if (!name) throw new VideoFetchError('no_video', 'No video was downloaded: it is too large or a live stream', false)
  const path = join(options.directory, name)
  const { size } = await stat(path)
  if (size > options.maxBytes) throw new VideoFetchError('too_large', 'The video is larger than the limit', false)
  if (size === 0) throw new VideoFetchError('download_failed', 'The downloaded file is empty', true)

  const extension = name.slice(STEM.length + 1).toLowerCase()
  const title = stdout
    .split('\n')
    .map(text => text.trim())
    .filter(Boolean)
    .pop()
  return {
    path,
    contentType: CONTENT_TYPES[extension] ?? 'video/mp4',
    sizeBytes: size,
    title: title && title !== 'NA' ? title : null
  }
}

function run(binary: string, args: string[], timeoutMs: number): Promise<{ stdout: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const keep = (text: string, chunk: Buffer) => (text + chunk.toString('utf8')).slice(-64 * 1024)
    child.stdout.on('data', (chunk: Buffer) => (stdout = keep(stdout, chunk)))
    child.stderr.on('data', (chunk: Buffer) => (stderr = keep(stderr, chunk)))
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeoutMs)
    child.on('error', error => {
      clearTimeout(timer)
      const missing = (error as NodeJS.ErrnoException).code === 'ENOENT'
      reject(
        new VideoFetchError(
          missing ? 'yt_dlp_unavailable' : 'download_failed',
          missing ? `yt-dlp was not found (${binary})` : 'yt-dlp could not be started',
          true
        )
      )
    })
    child.on('close', code => {
      clearTimeout(timer)
      if (timedOut) reject(new VideoFetchError('timeout', 'The download took too long', true))
      // 101: stopped by --max-downloads after the one video, which is what was asked for.
      else if (code === 0 || code === 101) resolve({ stdout })
      else reject(ytDlpFailure(stderr))
    })
  })
}
