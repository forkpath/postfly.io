// Stand-ins for the React Native and Expo modules that `@better-auth/expo` imports, so its real
// client code can run in Node specs. Aliased in vitest.config.mts.
export const Platform = { OS: 'ios' }
export const AppState = { addEventListener: () => ({ remove: () => undefined }) }
export const addNetworkStateListener = () => ({ remove: () => undefined })
export const createURL = (path: string) => `postfly-e2e://${path}`

export default { expoConfig: { scheme: 'postfly-e2e' }, platform: {} }
