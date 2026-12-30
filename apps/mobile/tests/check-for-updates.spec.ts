import { checkForUpdate } from '~/modules/common/check-for-updates'

jest.mock('expo-updates', () => ({}))

const api = (over: Partial<Parameters<typeof checkForUpdate>[1]> = {}) => ({
  isEnabled: true,
  channel: 'staging',
  checkForUpdateAsync: jest.fn().mockResolvedValue({ isAvailable: false }),
  fetchUpdateAsync: jest.fn().mockResolvedValue(undefined),
  ...over
})

describe('manual update check (D-068)', () => {
  it.each([
    ['a development build', true, {}],
    ['a build with updates turned off', false, { isEnabled: false }],
    ['a build made without an update channel', false, { channel: null }]
  ])('does not ask the server from %s', async (_name, isDev, over) => {
    const updates = api(over)
    await expect(checkForUpdate(isDev, updates)).resolves.toBe('unavailable')
    expect(updates.checkForUpdateAsync).not.toHaveBeenCalled()
  })

  it('reports the latest version without downloading anything', async () => {
    const updates = api()
    await expect(checkForUpdate(false, updates)).resolves.toBe('current')
    expect(updates.fetchUpdateAsync).not.toHaveBeenCalled()
  })

  it('downloads a new version before reporting it ready', async () => {
    const updates = api({ checkForUpdateAsync: jest.fn().mockResolvedValue({ isAvailable: true }) })
    await expect(checkForUpdate(false, updates)).resolves.toBe('ready')
    expect(updates.fetchUpdateAsync).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['the check', { checkForUpdateAsync: jest.fn().mockRejectedValue(new Error('offline')) }],
    [
      'the download',
      {
        checkForUpdateAsync: jest.fn().mockResolvedValue({ isAvailable: true }),
        fetchUpdateAsync: jest.fn().mockRejectedValue(new Error('offline'))
      }
    ]
  ])('reports a failure when %s fails', async (_name, over) => {
    await expect(checkForUpdate(false, api(over))).resolves.toBe('failed')
  })
})
