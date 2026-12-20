import { createFileRoute } from '@tanstack/react-router'

import { DownloadPage } from '~/components/marketing/download/download-page'
import { marketingHead } from '~/utils/seo'

/* 下载页 */
export const Route = createFileRoute('/_marketing/download')({
  head: () => marketingHead('download'),
  component: DownloadPage
})
