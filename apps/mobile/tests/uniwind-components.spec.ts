// Uniwind's Metro resolver redirects app imports of `react-native` to `uniwind/components`, which
// re-exports React Native by name. Any export missing there is `undefined` at runtime (React Native
// 0.88 added `AssetRegistry`, which expo-asset and expo-font need). See patches/README.md.
describe('uniwind/components', () => {
  it('forwards every React Native export', () => {
    const reactNative = jest.requireActual<Record<string, unknown>>('react-native/index.js')
    const uniwind = jest.requireActual<Record<string, unknown>>('uniwind/components')
    const forwarded = new Set(Object.getOwnPropertyNames(uniwind))
    const missing = Object.getOwnPropertyNames(reactNative).filter(name => !forwarded.has(name))
    expect(missing).toEqual([])
  })
})
