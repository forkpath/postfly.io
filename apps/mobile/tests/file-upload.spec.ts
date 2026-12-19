import type { FilePart } from '~/modules/product/file-upload'

import { fileCandidate, fileUploadTransport, MOBILE_UPLOAD_OPTIONS } from '~/modules/product/file-upload'

// The native file module is the boundary: a file here is its address and a size on disk.
jest.mock('expo-file-system', () => ({
  UploadType: { BINARY_CONTENT: 0, MULTIPART: 1 },
  File: class {
    size = 4096
    uri: string
    constructor(uri: string) {
      this.uri = uri
    }
  }
}))

type Upload = FilePart['upload']
type Result = Awaited<ReturnType<Upload>>

function part(result: Partial<Result>) {
  const upload = jest.fn<ReturnType<Upload>, Parameters<Upload>>(async () => ({
    status: 200,
    headers: {},
    body: '',
    ...result
  }))
  return { upload }
}

describe('@m1.4 C-2.3 handing a file to the system to send', () => {
  it('puts the whole file to the address in a background session and returns the storage tag', async () => {
    const body = part({ headers: { ETag: '"abc"' } })
    const signal = new AbortController().signal

    await expect(fileUploadTransport({ url: 'https://storage.test/part-1', body, signal })).resolves.toBe('"abc"')

    expect(body.upload).toHaveBeenCalledTimes(1)
    const [url, options] = body.upload.mock.calls[0] ?? []
    expect(url).toBe('https://storage.test/part-1')
    expect(options).toMatchObject({ httpMethod: 'PUT', uploadType: 0, sessionType: 'background', signal })
  })

  it('passes on how many bytes the system has sent', async () => {
    const body = part({ headers: { etag: '"abc"' } })
    body.upload.mockImplementationOnce(async (_url, options) => {
      options?.onProgress?.({ bytesSent: 1024, totalBytes: 4096 })
      options?.onProgress?.({ bytesSent: 4096, totalBytes: 4096 })
      return { status: 200, headers: { etag: '"abc"' }, body: '' }
    })
    const onProgress = jest.fn()

    await fileUploadTransport({ url: 'https://storage.test/part-1', body, onProgress })

    expect(onProgress.mock.calls).toEqual([[1024], [4096]])
  })

  it('fails with the status when storage refuses the file', async () => {
    const body = part({ status: 403, headers: { etag: '"abc"' } })
    await expect(fileUploadTransport({ url: 'https://storage.test/part-1', body })).rejects.toThrow('HTTP 403')
  })

  it('fails when storage answers without a tag, since the upload could not be completed', async () => {
    await expect(fileUploadTransport({ url: 'https://storage.test/part-1', body: part({}) })).rejects.toThrow('ETag')
  })

  it('asks the queue for one part per file and this way of sending', () => {
    expect(MOBILE_UPLOAD_OPTIONS).toEqual({ transport: fileUploadTransport, singlePart: true })
  })
})

describe('@m1.4 C-2.3 a local file as an upload', () => {
  it('uses the size the picker reports and gives the whole file as the only part', async () => {
    const candidate = fileCandidate({
      uri: 'file:///cache/clip.mov',
      name: 'clip.mov',
      mime: 'video/quicktime',
      size: 9000
    })

    expect(candidate).toMatchObject({ name: 'clip.mov', mime: 'video/quicktime', size: 9000 })
    const source = await candidate.open()
    expect(source.size).toBe(9000)
    expect(source.slice(0, 9000)).toMatchObject({ uri: 'file:///cache/clip.mov' })
  })

  it('reads the size from disk when the picker reports none', async () => {
    const candidate = fileCandidate({
      uri: 'file:///cache/note.md',
      name: 'note.md',
      mime: 'text/markdown',
      size: null
    })

    expect(candidate.size).toBe(4096)
    expect((await candidate.open()).size).toBe(4096)
  })
})
