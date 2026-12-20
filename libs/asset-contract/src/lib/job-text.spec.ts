import { describe, expect, it } from 'vitest'

import { JOB_TYPES } from './job'
import { JOB_REASON_UNKNOWN, JOB_TYPE_NAMES, jobReasonName, jobTitleName } from './job-text'

describe('names for jobs shown to people', () => {
  it('names known failure codes and treats the rest as a general failure', () => {
    expect(jobReasonName('ffprobe_failed')).toBe('unreadableMedia')
    expect(jobReasonName('url_too_large')).toBe('linkTooLarge')
    expect(jobReasonName('timeout')).toBe('videoFailed')
    expect(jobReasonName('ENOENT /tmp/job-1')).toBe(JOB_REASON_UNKNOWN)
    expect(jobReasonName(null)).toBe(JOB_REASON_UNKNOWN)
    expect(jobReasonName(undefined)).toBe(JOB_REASON_UNKNOWN)
  })

  it('has a name for every job type', () => {
    expect(Object.keys(JOB_TYPE_NAMES).sort()).toEqual([...JOB_TYPES].sort())
  })

  it('calls a job without an asset by what it is fetching, or a deleted asset once it had one', () => {
    expect(jobTitleName('ingest.url')).toBe('sharedLink')
    expect(jobTitleName('ingest.video')).toBe('webVideo')
    expect(jobTitleName('ingest.image')).toBe('webImage')
    expect(jobTitleName('media.make-preview')).toBe('deletedAsset')
  })
})
