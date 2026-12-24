/**
 * The welcome pages, in order. Each one shows a single animation for one thing the product does,
 * with a title and one sentence (`common:onboarding.<key>.title|description`).
 */
export const ONBOARDING_PAGES = ['brand', 'save', 'organize', 'create', 'publish'] as const

export type OnboardingPage = (typeof ONBOARDING_PAGES)[number]

/**
 * How long one pass takes, in milliseconds. The brand page plays its entrance once; the others are
 * loops whose last frame is their first, so a pass flows into the next without a pause or a cut.
 */
export const ONBOARDING_DURATION: Record<OnboardingPage, number> = {
  brand: 1200,
  save: 2400,
  organize: 3200,
  create: 3000,
  publish: 2700
}

/** After its entrance, the brand page's rings slowly grow and shrink, one breath this long. */
export const ONBOARDING_BREATH = 4000

/**
 * Where each animation stands still when the device asks for reduced motion: the moment of the
 * loop that shows the most (things saved, the grid in order, the text rewritten, a channel lit).
 */
export const ONBOARDING_REST: Record<OnboardingPage, number> = {
  brand: 1,
  save: 0.56,
  organize: 0.5,
  create: 0.55,
  publish: 0.2
}
