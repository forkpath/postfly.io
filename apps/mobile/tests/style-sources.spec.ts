import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

// Uniwind only generates a style for a class it finds in a scanned folder. The folders are listed
// as `@source` lines, each relative to the stylesheet that contains it. A line that points at a
// folder that does not exist is ignored without any warning, and every class used only there
// silently has no effect in the app (this happened: the app's own folders were one level off).
const stylesheet = path.resolve(__dirname, '../../../libs/ui-native/src/styles/globals.css')

const scannedFolders = () =>
  [...readFileSync(stylesheet, 'utf8').matchAll(/^@source\s+'([^']+)';/gm)].map(([, source]) =>
    path.resolve(path.dirname(stylesheet), source)
  )

describe('style sources', () => {
  it('points every scanned folder at a folder that exists', () => {
    expect(scannedFolders().filter(folder => !existsSync(folder))).toEqual([])
  })

  it('scans the screens and modules of the mobile app', () => {
    const app = path.resolve(__dirname, '..')
    expect(scannedFolders()).toEqual(expect.arrayContaining([path.join(app, 'src/app'), path.join(app, 'src/modules')]))
  })
})
