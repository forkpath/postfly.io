import type { UploadCandidate } from '@libs/api-client'

import { useCallback, useState } from 'react'

import * as ImagePicker from 'expo-image-picker'

import { logger } from '@libs/common'

import { describePickedAsset } from './picked-asset'
import { useProduct } from './product-provider'

export type PhotoUploadProblem = 'permissionDenied' | 'pickFailed'

/**
 * 从系统相册选择照片或视频并加入上传队列。
 * 原文件不经压缩直接分片上传；Blob 由原生层按 uri 持有，不会把整段视频读进 JS 内存。
 */
export function usePhotoUpload() {
  const { uploads } = useProduct()
  const [picking, setPicking] = useState(false)
  const [problem, setProblem] = useState<PhotoUploadProblem | null>(null)
  const { start } = uploads

  const pick = useCallback(async () => {
    setProblem(null)
    setPicking(true)
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
      if (!permission.granted) {
        setProblem('permissionDenied')
        return
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: true,
        quality: 1
      })
      if (result.canceled) return

      const candidates: UploadCandidate[] = []
      for (const asset of result.assets) {
        const blob = await (await fetch(asset.uri)).blob()
        const { name, mime } = describePickedAsset(asset)
        candidates.push({ name, mime: mime || blob.type, size: asset.fileSize ?? blob.size, open: () => blob })
      }
      start(candidates)
    } catch (error) {
      logger.error('Failed to pick media for upload', error)
      setProblem('pickFailed')
    } finally {
      setPicking(false)
    }
  }, [start])

  return { pick, picking, problem }
}
