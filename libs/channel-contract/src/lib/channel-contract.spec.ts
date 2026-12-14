import { canPublishTo, isPlatform, PLATFORM_PUBLISH_MODE, PLATFORMS } from '../index'

describe('@m0 channel contract', () => {
  it('lists each platform once', () => {
    expect(new Set(PLATFORMS).size).toBe(PLATFORMS.length)
  })

  it('publishes to the first-batch platforms only', () => {
    expect(PLATFORM_PUBLISH_MODE.x).toBe('api')
    expect(PLATFORM_PUBLISH_MODE.xiaohongshu).toBe('assisted')
    expect(canPublishTo('x')).toBe(true)
    expect(canPublishTo('youtube')).toBe(false)
  })

  it('recognizes platforms', () => {
    expect(isPlatform('bilibili')).toBe(true)
    expect(isPlatform('weibo')).toBe(false)
  })
})
