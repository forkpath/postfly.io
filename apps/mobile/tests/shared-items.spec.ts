import { sharePath } from '~/modules/product/share-path'
import { intakeCount, sortShared } from '~/modules/product/shared-items'

describe('@m1.4 C-3.1 C-3.2 C-3.3 sorting what another app shared', () => {
  it('uploads shared photos, videos and audio as files filed under "share"', () => {
    const intake = sortShared([
      { shareType: 'image', value: 'file:///group/expo-sharing/IMG_1.heic', mimeType: 'image/heic' },
      { shareType: 'video', value: 'file:///group/expo-sharing/clip.mov', mimeType: 'video/quicktime' },
      { shareType: 'audio', value: 'file:///group/expo-sharing/memo.m4a' },
      { shareType: 'file', value: 'file:///group/expo-sharing/draft.md', mimeType: 'application/octet-stream' }
    ])

    expect(intake.files).toEqual([
      { uri: 'file:///group/expo-sharing/IMG_1.heic', name: 'IMG_1.heic', mime: 'image/heic', source: 'share' },
      { uri: 'file:///group/expo-sharing/clip.mov', name: 'clip.mov', mime: 'video/quicktime', source: 'share' },
      { uri: 'file:///group/expo-sharing/memo.m4a', name: 'memo.m4a', mime: 'audio/mp4', source: 'share' },
      { uri: 'file:///group/expo-sharing/draft.md', name: 'draft.md', mime: 'text/markdown', source: 'share' }
    ])
    expect(intake.links).toEqual([])
    expect(intakeCount(intake)).toBe(4)
  })

  it('sends a shared web address to the server as a link', () => {
    expect(sortShared([{ shareType: 'url', value: ' https://blog.example.com/posts/harbor ' }])).toEqual({
      files: [],
      links: [{ url: 'https://blog.example.com/posts/harbor', title: null }],
      notes: []
    })
  })

  it('finds the address in text shared as "title + link", and keeps the rest as the title', () => {
    const intake = sortShared([
      { shareType: 'text', value: 'Harbor at dawn — a photo essay\nhttps://blog.example.com/posts/harbor?ref=share.' },
      { shareType: 'text', value: '看看这篇：https://example.cn/a/1，写得不错' }
    ])

    expect(intake.links).toEqual([
      { url: 'https://blog.example.com/posts/harbor?ref=share', title: 'Harbor at dawn — a photo essay' },
      { url: 'https://example.cn/a/1', title: '看看这篇： ，写得不错' }
    ])
    expect(intake.notes).toEqual([])
  })

  it('keeps text without an address as a note', () => {
    const intake = sortShared([{ shareType: 'text', value: '  Remember the tide tables.  ' }])
    expect(intake).toEqual({ files: [], links: [], notes: ['Remember the tide tables.'] })
  })

  it('keeps one of a link that arrives twice, as apps that send both a url and a text do', () => {
    const intake = sortShared([
      { shareType: 'url', value: 'https://example.com/a' },
      { shareType: 'text', value: 'A page https://example.com/a' }
    ])
    expect(intake.links).toEqual([{ url: 'https://example.com/a', title: null }])
  })

  it('treats a file shared as an address as a file, and leaves out what it cannot collect', () => {
    const intake = sortShared([
      { shareType: 'url', value: 'file:///group/expo-sharing/report.txt' },
      { shareType: 'url', value: 'tel:+15550100' },
      { shareType: 'url', value: 'javascript:alert(1)' },
      { shareType: 'text', value: '   ' },
      { shareType: 'image', value: '' }
    ])

    expect(intake.files).toEqual([
      { uri: 'file:///group/expo-sharing/report.txt', name: 'report.txt', mime: 'text/plain', source: 'share' }
    ])
    expect(intake.links).toEqual([])
    expect(intake.notes).toEqual([])
  })
})

describe('@m1.4 C-3.1 opening the app from a share', () => {
  it('routes the address a share opens the app with to the save page', () => {
    expect(sharePath('postfly://expo-sharing')).toBe('/dashboard/share')
    expect(sharePath('postfly-e2e://expo-sharing/')).toBe('/dashboard/share')
  })

  it('leaves every other address alone', () => {
    expect(sharePath('postfly:///auth/login?email=a%40b.c')).toBeNull()
    expect(sharePath('/auth/login')).toBeNull()
    expect(sharePath('https://postfly.io/dashboard/library')).toBeNull()
    expect(sharePath('')).toBeNull()
  })
})
