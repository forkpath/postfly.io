import { defineBackground } from 'wxt/utils/define-background'

import { logger } from '@libs/common'

import './messaging/hello'
import './sign-in'
import './capture'
import './video'

const main = () => {
  logger.info('Background service worker is running! Edit `src/app/background` and save to reload.')
}

export default defineBackground(main)
