import type { JobType } from './job'

/**
 * Names for what a job is and why it failed, shared by every client. They are the last segment of
 * a translation key (`activity.reason.<name>`, `activity.type.<name>`, `activity.<name>`); the
 * wording itself lives in the `product` translations.
 */

/** Failure codes with wording of their own. Every other code reads as a general failure. */
const REASON_NAMES: ReadonlyMap<string, string> = new Map([
  ['unreadable_media', 'unreadableMedia'],
  ['ffprobe_failed', 'unreadableMedia'],
  ['ffprobe_output_invalid', 'unreadableMedia'],
  ['ffmpeg_failed', 'conversionFailed'],
  ['asset_missing', 'assetMissing'],
  ['fetch_blocked', 'fetchBlocked'],
  ['fetch_not_image', 'fetchNotImage'],
  ['fetch_too_large', 'fetchTooLarge'],
  ['fetch_refused', 'fetchFailed'],
  ['fetch_redirects', 'fetchFailed'],
  ['fetch_unreachable', 'fetchFailed'],
  ['clip_too_large', 'clipTooLarge'],
  ['clip_unreadable', 'clipUnreadable'],
  ['site_not_enabled', 'videoSiteOff'],
  ['video_unavailable', 'videoUnavailable'],
  ['no_video', 'videoTooLarge'],
  ['too_large', 'videoTooLarge'],
  ['download_failed', 'videoFailed'],
  ['timeout', 'videoFailed'],
  ['yt_dlp_unavailable', 'videoFailed'],
  ['url_unsupported', 'linkUnsupported'],
  ['url_too_large', 'linkTooLarge'],
  ['url_failed', 'linkFailed']
])

export const JOB_REASON_UNKNOWN = 'unknown'

/** The reason a person is shown for a job's error code; internal messages never reach the screen. */
export function jobReasonName(code: string | null | undefined): string {
  return REASON_NAMES.get(code ?? '') ?? JOB_REASON_UNKNOWN
}

export const JOB_TYPE_NAMES: Readonly<Record<JobType, string>> = {
  'media.extract-metadata': 'extractMetadata',
  'media.make-preview': 'makePreview',
  'ingest.image': 'ingestImage',
  'ingest.web': 'ingestWeb',
  'ingest.video': 'ingestVideo',
  'ingest.url': 'ingestUrl'
}

/** What a job is called before it has made its asset; jobs that start from an asset have none. */
export const JOB_PENDING_TITLE_NAMES: Readonly<Partial<Record<JobType, string>>> = {
  'ingest.image': 'webImage',
  'ingest.video': 'webVideo',
  'ingest.url': 'sharedLink'
}

/** What a job without an asset title is called: its pending name, or "deleted asset" once it had one. */
export function jobTitleName(type: JobType): string {
  return JOB_PENDING_TITLE_NAMES[type] ?? 'deletedAsset'
}
