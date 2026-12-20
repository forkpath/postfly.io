const SITE_NAME = 'Postfly'

export const seo = ({
  title,
  description,
  keywords,
  image
}: {
  title: string
  description?: string
  image?: string
  keywords?: string
}) => {
  const tags = [
    { title },
    { name: 'description', content: description },
    { name: 'keywords', content: keywords },
    { name: 'twitter:title', content: title },
    { name: 'twitter:description', content: description },
    { property: 'og:site_name', content: SITE_NAME },
    { property: 'og:type', content: 'website' },
    { property: 'og:title', content: title },
    { property: 'og:description', content: description },
    ...(image
      ? [
          { name: 'twitter:image', content: image },
          { name: 'twitter:card', content: 'summary_large_image' },
          { property: 'og:image', content: image }
        ]
      : [])
  ]

  return tags
}

/* 营销页的标题与描述。搜索引擎与分享卡片读取的是服务端输出，统一用主要语言英文。 */
export const MARKETING_META = {
  home: {
    title: 'Postfly: save anything, post everywhere',
    description:
      'Postfly collects ideas and media from every screen, turns them into finished posts with AI, and publishes them to your channels on a schedule. Built for creators and teams growing a social audience.'
  },
  pricing: {
    title: 'Pricing · Postfly',
    description:
      'Free, Plus and Pro. Compare storage, AI credits, channels, workflows and tracked accounts on every Postfly plan.'
  },
  download: {
    title: 'Download · Postfly',
    description:
      'Get Postfly for the web, macOS, Windows, iPhone, Android and your browser. See what each app does best.'
  },
  faq: {
    title: 'FAQ · Postfly',
    description: 'Answers about collecting, creating, publishing, billing and privacy in Postfly.'
  },
  contact: {
    title: 'Contact us · Postfly',
    description: 'Reach the Postfly team for support, sales and press.'
  }
} as const

export function marketingHead(page: keyof typeof MARKETING_META) {
  return { meta: seo(MARKETING_META[page]) }
}
