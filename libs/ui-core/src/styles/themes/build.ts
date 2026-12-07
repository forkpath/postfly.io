import * as fs from 'fs'
import * as path from 'path'
import { fileURLToPath } from 'url'
import type { ColorVariable, ThemeColorsVariables } from '../../types'

import { theme } from './theme'

const OUTPUT_PATH = 'variables.css'

const oklchToString = (l: number, c: number, h: number, a?: number) =>
  `oklch(${l} ${c} ${h}${a === undefined ? '' : ` / ${Number((a * 100).toFixed(2))}%`})`

const indent = (level: number) => '  '.repeat(level)

const generateCSSVariables = (variables: ThemeColorsVariables, indentLevel = 0) =>
  Object.entries(variables)
    .map(
      ([key, [l, c, h, a]]: [string, ColorVariable]) => `${indent(indentLevel)}--${key}: ${oklchToString(l, c, h, a)};`
    )
    .join('\n')

const generateThemeCSS = () =>
  [
    '/*',
    ' * This file is auto-generated. Do NOT edit it directly.',
    ' *',
    ' * Edit ./theme.ts instead, then run:',
    ' * npx tsx libs/ui-core/src/styles/themes/build.ts',
    ' */',
    '',
    '@layer theme {',
    `${indent(1)}:root {`,
    `${indent(2)}@variant light {`,
    generateCSSVariables(theme.light, 3),
    `${indent(2)}}`,
    '',
    `${indent(2)}@variant dark {`,
    generateCSSVariables(theme.dark, 3),
    `${indent(2)}}`,
    `${indent(1)}}`,
    '}'
  ].join('\n')

const outputPath = path.join(path.dirname(fileURLToPath(import.meta.url)), `./${OUTPUT_PATH}`)

fs.writeFileSync(outputPath, `${generateThemeCSS()}\n`, 'utf8')
console.log(`CSS file generated at: ${outputPath}`)
