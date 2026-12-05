import type { ThemeColor, ThemeColors } from '../../types'

import { blue } from './colors/blue'
import { brass } from './colors/brass'
import { bronze } from './colors/bronze'
import { gray } from './colors/gray'
import { green } from './colors/green'
import { jade } from './colors/jade'
import { moss } from './colors/moss'
import { orange } from './colors/orange'
import { red } from './colors/red'
import { rose } from './colors/rose'
import { sage } from './colors/sage'
import { stone } from './colors/stone'
import { taupe } from './colors/taupe'
import { violet } from './colors/violet'
import { yellow } from './colors/yellow'

// The first entry is the default theme written to `:root` in variables.css.
export const themes: Record<ThemeColor, ThemeColors> = {
  moss,
  jade,
  sage,
  brass,
  bronze,
  taupe,
  orange,
  blue,
  gray,
  green,
  red,
  rose,
  stone,
  violet,
  yellow
}
