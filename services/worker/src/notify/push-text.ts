import type { JobType, NotificationKind, PushLocale } from '@libs/asset-contract'

interface PushText {
  title: string
  body: string
}

type Subject = 'link' | 'video'

const TEXTS: Record<PushLocale, Record<NotificationKind, Record<Subject, PushText>>> = {
  en: {
    'job.succeeded': {
      link: { title: 'Saved to Postfly', body: 'Your link is in Library.' },
      video: { title: 'Video saved to Postfly', body: 'Your video is in Library.' }
    },
    'job.failed': {
      link: { title: "Couldn't save the link", body: 'Open Activity to see what went wrong.' },
      video: { title: "Couldn't save the video", body: 'Open Activity to see what went wrong.' }
    }
  },
  zh: {
    'job.succeeded': {
      link: { title: '已保存到 Postfly', body: '链接已保存到 Library。' },
      video: { title: '视频已保存到 Postfly', body: '视频已保存到 Library。' }
    },
    'job.failed': {
      link: { title: '链接保存失败', body: '打开 Activity 查看原因。' },
      video: { title: '视频保存失败', body: '打开 Activity 查看原因。' }
    }
  }
}

const BODY_MAX_LENGTH = 120

/** The words of one push. The body names the thing when it has a name, and says where to look when not. */
export function pushText(locale: PushLocale, kind: NotificationKind, jobType: JobType, title: string | null): PushText {
  const text = TEXTS[locale][kind][jobType === 'ingest.video' ? 'video' : 'link']
  const named = title?.trim()
  if (!named) return text
  return { title: text.title, body: named.length > BODY_MAX_LENGTH ? `${named.slice(0, BODY_MAX_LENGTH - 1)}…` : named }
}
