import * as Updates from 'expo-updates'

/**
 * 手动检查更新的结果（D-068）。
 * - `unavailable`：这个安装包不接收应用内更新（开发版，或构建时没有配置更新通道）。
 * - `current`：已经是最新。
 * - `ready`：新版本已下载好，重启后生效。
 * - `failed`：没查成（多半是网络）。
 */
export type UpdateCheck = 'unavailable' | 'current' | 'ready' | 'failed'

interface UpdatesApi {
  readonly isEnabled: boolean
  readonly channel: string | null
  checkForUpdateAsync: () => Promise<{ isAvailable: boolean }>
  fetchUpdateAsync: () => Promise<unknown>
}

export async function checkForUpdate(isDev: boolean = __DEV__, updates: UpdatesApi = Updates): Promise<UpdateCheck> {
  if (isDev || !updates.isEnabled || !updates.channel) return 'unavailable'
  try {
    const { isAvailable } = await updates.checkForUpdateAsync()
    if (!isAvailable) return 'current'
    await updates.fetchUpdateAsync()
    return 'ready'
  } catch {
    return 'failed'
  }
}

export const restartToUpdate = () => Updates.reloadAsync()
