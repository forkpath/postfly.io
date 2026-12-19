import {
  DEFAULT_VIDEO_SITE_RULES,
  enabledVideoSites,
  ingestVideoInputSchema,
  ingestVideoReqSchema,
  matchVideoSite,
  VIDEO_CAPTURE_FLAG,
  VIDEO_SITES,
  videoSiteFlag,
  videoSiteRuleSchema
} from './video-site'

const ID = '00000000-0000-4000-8000-0000000000aa'
const site = (address: string, rules = DEFAULT_VIDEO_SITE_RULES) => matchVideoSite(rules, address)?.site ?? null
const allOn = Object.fromEntries([VIDEO_CAPTURE_FLAG, ...VIDEO_SITES.map(videoSiteFlag)].map(key => [key, true]))

describe('@m1.3 C-1.4 video site rules', () => {
  it('has one valid built-in rule for each site', () => {
    expect(DEFAULT_VIDEO_SITE_RULES.map(rule => rule.site)).toEqual([...VIDEO_SITES])
    for (const rule of DEFAULT_VIDEO_SITE_RULES)
      expect(videoSiteRuleSchema.safeParse(rule).success, rule.site).toBe(true)
  })

  it('recognises the video pages of the four sites', () => {
    expect(site('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('youtube')
    expect(site('https://www.youtube.com/watch?list=PL1&v=dQw4w9WgXcQ&t=3s')).toBe('youtube')
    expect(site('https://m.youtube.com/shorts/abcdefghijk')).toBe('youtube')
    expect(site('https://www.bilibili.com/video/BV1xx411c7mD/?spm_id_from=333')).toBe('bilibili')
    expect(site('https://www.bilibili.com/video/av170001')).toBe('bilibili')
    expect(site('https://www.xiaohongshu.com/explore/64f0a1b2c3d4e5f6a7b8c9d0?xsec_token=a')).toBe('xiaohongshu')
    expect(site('https://x.com/someone/status/1790000000000000000')).toBe('x')
    expect(site('https://twitter.com/someone/status/1790000000000000000/video/1')).toBe('x')
  })

  it('leaves other pages, other sites and look-alike hosts alone', () => {
    for (const address of [
      'https://www.youtube.com/',
      'https://www.youtube.com/feed/subscriptions',
      'https://www.youtube.com/watch?list=PL1',
      'https://music.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
      'https://evil.example/www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://evil.example/?u=https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://www.bilibili.com/read/cv1',
      'https://x.com/someone',
      'https://vimeo.com/1',
      'ftp://x.com/someone/status/1',
      'not an address',
      ''
    ]) {
      expect(site(address), address).toBeNull()
    }
  })

  it('@m1.3 A8 follows a changed rule without a change to the code that matches', () => {
    const moved = DEFAULT_VIDEO_SITE_RULES.map(rule =>
      rule.site === 'x' ? { ...rule, hosts: ['x.com'], pages: ['^/i/videos/\\d+'] } : rule
    )
    expect(site('https://x.com/i/videos/42')).toBeNull()
    expect(site('https://x.com/i/videos/42', moved)).toBe('x')
    expect(site('https://x.com/someone/status/1790000000000000000', moved)).toBeNull()
  })

  it('refuses rules that could not be used', () => {
    const good = { site: 'x', hosts: ['x.com'], pages: ['^/a'], player: null }
    expect(videoSiteRuleSchema.safeParse(good).success).toBe(true)
    for (const bad of [
      { ...good, site: 'vimeo' },
      { ...good, hosts: [] },
      { ...good, hosts: ['X.com'] },
      { ...good, hosts: ['https://x.com'] },
      { ...good, hosts: ['*.x.com'] },
      { ...good, hosts: ['localhost'] },
      { ...good, pages: [] },
      { ...good, pages: ['('] },
      { ...good, pages: ['a'.repeat(301)] },
      { ...good, player: '' },
      { ...good, script: 'alert(1)' }
    ]) {
      expect(videoSiteRuleSchema.safeParse(bad).success, JSON.stringify(bad).slice(0, 80)).toBe(false)
    }
  })
})

describe('@m1.3 C-1.4 video site switches', () => {
  it("@m1.3 A7 offers no site unless the switch for all sites and the site's own are both on", () => {
    expect(enabledVideoSites({}, [])).toEqual([])
    expect(enabledVideoSites({ [VIDEO_CAPTURE_FLAG]: true }, [])).toEqual([])
    expect(enabledVideoSites({ ...allOn, [VIDEO_CAPTURE_FLAG]: false }, [])).toEqual([])
    expect(enabledVideoSites({ [VIDEO_CAPTURE_FLAG]: true, [videoSiteFlag('bilibili')]: true }, [])).toEqual(
      DEFAULT_VIDEO_SITE_RULES.filter(rule => rule.site === 'bilibili')
    )
    expect(enabledVideoSites(allOn, [])).toEqual(DEFAULT_VIDEO_SITE_RULES)
  })

  it('uses a stored rule in place of the built-in one, and never for a site that is off', () => {
    const stored = { site: 'x' as const, hosts: ['x.com'], pages: ['^/i/videos/\\d+'], player: null }
    expect(enabledVideoSites(allOn, [stored]).find(rule => rule.site === 'x')).toEqual(stored)
    expect(enabledVideoSites({ ...allOn, [videoSiteFlag('x')]: false }, [stored]).map(rule => rule.site)).toEqual([
      'youtube',
      'bilibili',
      'xiaohongshu'
    ])
  })
})

describe('@m1.3 C-1.4 ingest.video request', () => {
  const url = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'

  it('takes a page address, an id and where to file it', () => {
    expect(ingestVideoReqSchema.parse({ id: ID, url })).toEqual({ id: ID, url })
    expect(
      ingestVideoReqSchema.parse({ id: ID, url, sourceTitle: '  A talk ', projectId: null, tagIds: [ID] })
    ).toEqual({ id: ID, url, sourceTitle: 'A talk', projectId: null, tagIds: [ID] })
  })

  it('refuses anything else', () => {
    for (const bad of [
      { url },
      { id: 'job-1', url },
      { id: ID },
      { id: ID, url: 'file:///etc/passwd' },
      { id: ID, url: `https://www.youtube.com/watch?v=${'a'.repeat(2100)}` },
      { id: ID, url, site: 'youtube' },
      { id: ID, url, tagIds: Array.from({ length: 51 }, () => ID) }
    ]) {
      expect(ingestVideoReqSchema.safeParse(bad).success, JSON.stringify(bad).slice(0, 80)).toBe(false)
    }
  })

  it('keeps on the job what the worker needs', () => {
    const input = { url, site: 'youtube', sourceTitle: null, projectId: null, tagIds: [] }
    expect(ingestVideoInputSchema.parse(input)).toEqual(input)
    expect(ingestVideoInputSchema.safeParse({ ...input, site: 'vimeo' }).success).toBe(false)
  })
})
