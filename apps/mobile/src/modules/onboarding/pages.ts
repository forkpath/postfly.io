/**
 * The welcome pages, in order. Each one shows a single animation for one thing the product does,
 * with a title and one sentence (`common:onboarding.<key>.title|description`).
 */
export const ONBOARDING_PAGES = ['brand', 'save', 'organize', 'create', 'publish'] as const

export type OnboardingPage = (typeof ONBOARDING_PAGES)[number]

/** How long one pass of a page's animation takes, in milliseconds. */
export const ONBOARDING_DURATION: Record<OnboardingPage, number> = {
  brand: 1200,
  save: 1600,
  organize: 1400,
  create: 1600,
  publish: 1800
}

/** The brand page plays once and rests; the others repeat after a short hold on the last frame. */
export const ONBOARDING_LOOPS: Record<OnboardingPage, boolean> = {
  brand: false,
  save: true,
  organize: true,
  create: true,
  publish: true
}

export const ONBOARDING_HOLD = 1100
