import type { LocalFile } from './file-upload'

import { useCallback, useState } from 'react'

import * as DocumentPicker from 'expo-document-picker'
import * as ImagePicker from 'expo-image-picker'

import { logger } from '@libs/common'

import { fileCandidate } from './file-upload'
import { describePickedAsset } from './picked-asset'
import { useProduct } from './product-provider'

export type DeviceUploadProblem = 'permissionDenied' | 'cameraDenied' | 'pickFailed'
/** photos、files：从相册或文件 App 选；takePhoto、recordVideo：打开系统相机现拍（C-4.1）。 */
export type DeviceUploadSource = 'photos' | 'files' | 'takePhoto' | 'recordVideo'

/** 文件 App 里可选的类型：与服务端接受的上传类型一致。 */
export const PICKABLE_FILE_TYPES = ['image/*', 'video/*', 'audio/*', 'text/markdown', 'text/plain', 'text/html']

async function fromPhotos(): Promise<LocalFile[] | 'denied' | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
  if (!permission.granted) return 'denied'
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images', 'videos'],
    allowsMultipleSelection: true,
    quality: 1
  })
  if (result.canceled) return null
  return result.assets.map(asset => ({ uri: asset.uri, size: asset.fileSize, ...describePickedAsset(asset) }))
}

async function fromFiles(): Promise<LocalFile[] | null> {
  // 复制到应用缓存目录：原位置的访问权限在选择器关闭后可能失效，后台发送需要一个稳定的本地文件。
  const result = await DocumentPicker.getDocumentAsync({
    type: PICKABLE_FILE_TYPES,
    multiple: true,
    copyToCacheDirectory: true
  })
  if (result.canceled) return null
  return result.assets.map(asset => ({
    uri: asset.uri,
    size: asset.size,
    ...describePickedAsset({ uri: asset.uri, fileName: asset.name, mimeType: asset.mimeType })
  }))
}

/**
 * 用系统相机拍一张照片或录一段视频。拍完后的预览、重拍和确认由系统相机界面提供；
 * 录像时系统会另外询问麦克风权限。结果按原画质入库，来源记为「拍摄」。
 */
async function fromCamera(kind: 'takePhoto' | 'recordVideo'): Promise<LocalFile[] | 'cameraDenied' | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync()
  if (!permission.granted) return 'cameraDenied'
  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: kind === 'takePhoto' ? ['images'] : ['videos'],
    quality: 1
  })
  if (result.canceled) return null
  return result.assets.map(asset => ({
    uri: asset.uri,
    size: asset.fileSize,
    source: 'capture' as const,
    ...describePickedAsset(asset)
  }))
}

function choose(source: DeviceUploadSource) {
  if (source === 'photos') return fromPhotos()
  if (source === 'files') return fromFiles()
  return fromCamera(source)
}

/**
 * 从系统相册、文件 App 或相机取得文件并加入上传队列。
 * 原文件不经压缩，整个交给系统发送，应用切到后台后继续（C-2.3）。
 */
export function useDeviceUpload() {
  const { uploads } = useProduct()
  const [picking, setPicking] = useState<DeviceUploadSource | null>(null)
  const [problem, setProblem] = useState<DeviceUploadProblem | null>(null)
  const { start } = uploads

  const pick = useCallback(
    async (source: DeviceUploadSource) => {
      setProblem(null)
      setPicking(source)
      try {
        const picked = await choose(source)
        if (picked === 'denied' || picked === 'cameraDenied') {
          setProblem(picked === 'denied' ? 'permissionDenied' : 'cameraDenied')
          return
        }
        if (picked) start(picked.map(fileCandidate))
      } catch (error) {
        logger.error('Failed to pick files for upload', error)
        setProblem('pickFailed')
      } finally {
        setPicking(null)
      }
    },
    [start]
  )

  return { pick, picking, problem }
}
