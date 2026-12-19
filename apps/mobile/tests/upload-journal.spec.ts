import AsyncStorage from '@react-native-async-storage/async-storage'

import { fileCandidate } from '~/modules/product/file-upload'
import { createUploadJournal, UPLOAD_JOURNAL_MAX_AGE_MS } from '~/modules/product/upload-journal'

// Boundaries: the device's key-value storage (kept in memory here) and the native file module.
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock')
)
jest.mock('expo-file-system', () => ({
  UploadType: { BINARY_CONTENT: 0 },
  File: class {
    size = 1
    uri: string
    constructor(uri: string) {
      this.uri = uri
    }
  }
}))
jest.mock('@libs/common', () => ({ logger: { error: jest.fn() } }))

const ORG = 'org-1'
const clip = () =>
  fileCandidate({ uri: 'file:///cache/clip.mov', name: 'clip.mov', mime: 'video/quicktime', size: 9000 })
const note = () => fileCandidate({ uri: 'file:///cache/note.md', name: 'note.md', mime: 'text/markdown', size: 12 })

/** What a journal created after an app restart finds. */
const afterRestart = (now?: () => number) => createUploadJournal(now).load(ORG)

beforeEach(async () => {
  await AsyncStorage.clear()
})

describe('@m1.4 C-2.3 remembering uploads across an app restart', () => {
  it('gives back an unfinished upload with its file, id and destination', async () => {
    const journal = createUploadJournal()
    journal.started(ORG, { uploadId: 'up-1', candidate: clip(), destination: { projectId: 'p-1', tagIds: ['t-1'] } })
    await journal.load(ORG)

    const pending = await afterRestart()

    expect(pending).toHaveLength(1)
    expect(pending[0]).toMatchObject({
      uploadId: 'up-1',
      destination: { projectId: 'p-1', tagIds: ['t-1'] },
      candidate: { name: 'clip.mov', mime: 'video/quicktime', size: 9000 }
    })
    const source = await pending[0]?.candidate.open()
    expect(source?.slice(0, 9000)).toMatchObject({ uri: 'file:///cache/clip.mov' })
  })

  it('@m1.4 C-4.1 remembers that a file was captured in the app', async () => {
    const journal = createUploadJournal()
    const shot = fileCandidate({
      uri: 'file:///cache/shot.jpg',
      name: 'shot.jpg',
      mime: 'image/jpeg',
      source: 'capture'
    })
    journal.started(ORG, { uploadId: 'up-1', candidate: shot, destination: {} })
    journal.started(ORG, { uploadId: 'up-2', candidate: clip(), destination: {} })
    await journal.load(ORG)

    const pending = await afterRestart()

    expect(pending.map(upload => upload.candidate.source)).toEqual(['capture', undefined])
  })

  it('forgets an upload once it has ended, and keeps the others', async () => {
    const journal = createUploadJournal()
    journal.started(ORG, { uploadId: 'up-1', candidate: clip(), destination: {} })
    journal.started(ORG, { uploadId: 'up-2', candidate: note(), destination: {} })
    journal.ended(ORG, 'up-1')
    await journal.load(ORG)

    expect((await afterRestart()).map(upload => upload.uploadId)).toEqual(['up-2'])
  })

  it('keeps both of two uploads that start at the same moment', async () => {
    const journal = createUploadJournal()
    journal.started(ORG, { uploadId: 'up-1', candidate: clip(), destination: {} })
    journal.started(ORG, { uploadId: 'up-2', candidate: note(), destination: {} })
    await journal.load(ORG)

    expect((await afterRestart()).map(upload => upload.uploadId)).toEqual(['up-1', 'up-2'])
  })

  it('keeps each workspace apart', async () => {
    const journal = createUploadJournal()
    journal.started(ORG, { uploadId: 'up-1', candidate: clip(), destination: {} })
    await journal.load(ORG)

    expect(await createUploadJournal().load('org-2')).toEqual([])
  })

  it('drops uploads older than the server keeps a session, for good', async () => {
    let clock = 1_000
    const journal = createUploadJournal(() => clock)
    journal.started(ORG, { uploadId: 'up-old', candidate: clip(), destination: {} })
    await journal.load(ORG)

    clock += UPLOAD_JOURNAL_MAX_AGE_MS
    expect(await afterRestart(() => clock)).toEqual([])
    expect(await AsyncStorage.getItem(`postfly.uploads.${ORG}`)).toBeNull()
  })

  it('does not record an upload that has no file on this device to come back to', async () => {
    const journal = createUploadJournal()
    journal.started(ORG, {
      uploadId: 'up-1',
      candidate: { name: 'a.png', mime: 'image/png', size: 1, open: () => ({ size: 1, slice: () => null }) },
      destination: {}
    })
    await journal.load(ORG)

    expect(await afterRestart()).toEqual([])
  })

  it('treats unreadable stored content as nothing to continue', async () => {
    await AsyncStorage.setItem(`postfly.uploads.${ORG}`, '{not json')
    expect(await afterRestart()).toEqual([])

    await AsyncStorage.setItem(`postfly.uploads.${ORG}`, JSON.stringify([{ uploadId: 7 }, 'x']))
    expect(await afterRestart()).toEqual([])
  })
})
