import { describePickedAsset } from '~/modules/product/picked-asset'

describe('describePickedAsset', () => {
  it('keeps the name and type the photo library reports', () => {
    expect(
      describePickedAsset({ uri: 'file:///tmp/cache/abc.jpg', fileName: 'IMG_0042.HEIC', mimeType: 'image/heic' })
    ).toEqual({ name: 'IMG_0042.HEIC', mime: 'image/heic' })
  })

  it('derives the type from the extension when the device reports none', () => {
    expect(describePickedAsset({ uri: 'file:///var/mobile/clip%20one.MOV?token=1', fileName: null })).toEqual({
      name: 'clip one.MOV',
      mime: 'video/quicktime'
    })
    expect(describePickedAsset({ uri: 'file:///tmp/x.bin', fileName: 'photo.png', mimeType: ' ' })).toEqual({
      name: 'photo.png',
      mime: 'image/png'
    })
  })

  it('names Android content addresses that carry no file name', () => {
    expect(
      describePickedAsset({ uri: 'content://media/external/video/media/1024', mimeType: 'video/mp4', type: 'video' })
    ).toEqual({ name: 'video.mp4', mime: 'video/mp4' })
    expect(describePickedAsset({ uri: 'content://media/external/images/media/7', mimeType: 'image/jpeg' })).toEqual({
      name: 'photo.jpg',
      mime: 'image/jpeg'
    })
  })

  it('leaves the type empty when nothing identifies it, so the upload is rejected locally', () => {
    expect(describePickedAsset({ uri: 'content://media/external/file/9' })).toEqual({ name: 'photo', mime: '' })
  })
})

describe('@m1.4 C-2.3 files chosen in the Files app', () => {
  it('recognises audio and text files by their extension', () => {
    expect(describePickedAsset({ uri: 'file:///cache/voice.m4a', fileName: 'voice.m4a' })).toEqual({
      name: 'voice.m4a',
      mime: 'audio/mp4'
    })
    expect(describePickedAsset({ uri: 'file:///cache/draft.md', fileName: 'draft.md' })).toEqual({
      name: 'draft.md',
      mime: 'text/markdown'
    })
  })

  it('trusts the extension over an unknown-binary type', () => {
    expect(
      describePickedAsset({ uri: 'file:///cache/draft.md', fileName: 'draft.md', mimeType: 'application/octet-stream' })
    ).toEqual({ name: 'draft.md', mime: 'text/markdown' })
    expect(
      describePickedAsset({ uri: 'file:///cache/blob.bin', fileName: 'blob.bin', mimeType: 'application/octet-stream' })
    ).toEqual({ name: 'blob.bin', mime: '' })
  })
})
