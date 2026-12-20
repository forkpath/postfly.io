/* 用 Canvas 2D 画出场景里漂浮的素材卡片与成品帖子，作为 three.js 贴图的来源。 */
export interface CardPalette {
  paper: string
  ink: string
  soft: string
  accent: string
  accentSoft: string
  warm: string
}

export const LIGHT_PALETTE: CardPalette = {
  paper: '#fbfaf6',
  ink: '#2b3022',
  soft: '#d9d8cf',
  accent: '#56673a',
  accentSoft: '#b9c79a',
  warm: '#c9a86a'
}

export const DARK_PALETTE: CardPalette = {
  paper: '#1f231b',
  ink: '#eef0e4',
  soft: '#454b3c',
  accent: '#b4c38c',
  accentSoft: '#6c7b4c',
  warm: '#d2b477'
}

export const ASSET_KINDS = ['image', 'video', 'audio', 'doc'] as const
export type AssetKind = (typeof ASSET_KINDS)[number]
export const POST_KINDS = ['post', 'note', 'clip'] as const
export type PostKind = (typeof POST_KINDS)[number]

export const ASSET_SIZE = { width: 256, height: 192 } as const
export const POST_SIZE = { width: 256, height: 320 } as const

type Ctx = CanvasRenderingContext2D

function panel(ctx: Ctx, w: number, h: number, fill: string, stroke: string) {
  ctx.clearRect(0, 0, w, h)
  ctx.beginPath()
  ctx.roundRect(3, 3, w - 6, h - 6, 30)
  ctx.fillStyle = fill
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = stroke
  ctx.stroke()
}

function pill(ctx: Ctx, x: number, y: number, w: number, h: number, fill: string) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, h / 2)
  ctx.fillStyle = fill
  ctx.fill()
}

function landscape(ctx: Ctx, x: number, y: number, w: number, h: number, p: CardPalette, radius = 18) {
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, radius)
  ctx.clip()
  const sky = ctx.createLinearGradient(0, y, 0, y + h)
  sky.addColorStop(0, p.accentSoft)
  sky.addColorStop(1, p.soft)
  ctx.fillStyle = sky
  ctx.fillRect(x, y, w, h)
  ctx.fillStyle = p.warm
  ctx.beginPath()
  ctx.arc(x + w * 0.74, y + h * 0.3, h * 0.13, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = p.accent
  ctx.beginPath()
  ctx.moveTo(x, y + h)
  ctx.lineTo(x + w * 0.3, y + h * 0.42)
  ctx.lineTo(x + w * 0.52, y + h * 0.74)
  ctx.lineTo(x + w * 0.7, y + h * 0.54)
  ctx.lineTo(x + w, y + h * 0.9)
  ctx.lineTo(x + w, y + h)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

function play(ctx: Ctx, cx: number, cy: number, r: number, disc: string, glyph: string) {
  ctx.fillStyle = disc
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = glyph
  ctx.beginPath()
  ctx.moveTo(cx - r * 0.3, cy - r * 0.45)
  ctx.lineTo(cx + r * 0.5, cy)
  ctx.lineTo(cx - r * 0.3, cy + r * 0.45)
  ctx.closePath()
  ctx.fill()
}

export function drawAsset(ctx: Ctx, kind: AssetKind, p: CardPalette) {
  const { width: w, height: h } = ASSET_SIZE
  panel(ctx, w, h, p.paper, p.soft)
  if (kind === 'image') {
    landscape(ctx, 20, 20, w - 40, h - 40, p)
    return
  }
  if (kind === 'video') {
    ctx.beginPath()
    ctx.roundRect(20, 20, w - 40, h - 62, 18)
    ctx.fillStyle = p.accent
    ctx.fill()
    play(ctx, w / 2, (h - 22) / 2, 26, p.paper, p.accent)
    pill(ctx, 20, h - 32, w - 40, 10, p.soft)
    pill(ctx, 20, h - 32, (w - 40) * 0.42, 10, p.accent)
    return
  }
  if (kind === 'audio') {
    const bars = [0.3, 0.55, 0.85, 0.5, 1, 0.7, 0.4, 0.9, 0.6, 0.35, 0.75, 0.45]
    const gap = (w - 56) / bars.length
    bars.forEach((level, index) => {
      const height = level * (h - 70)
      pill(ctx, 28 + index * gap, h / 2 - height / 2, gap * 0.5, height, index < 5 ? p.accent : p.accentSoft)
    })
    return
  }
  pill(ctx, 28, 30, w * 0.5, 18, p.ink)
  ;[0.78, 0.7, 0.8, 0.46].forEach((length, index) => pill(ctx, 28, 68 + index * 26, (w - 56) * length, 11, p.soft))
}

export function drawPost(ctx: Ctx, kind: PostKind, p: CardPalette) {
  const { width: w, height: h } = POST_SIZE
  panel(ctx, w, h, p.paper, p.soft)
  if (kind === 'post') {
    ctx.fillStyle = p.accent
    ctx.beginPath()
    ctx.arc(44, 46, 20, 0, Math.PI * 2)
    ctx.fill()
    pill(ctx, 76, 30, 92, 13, p.ink)
    pill(ctx, 76, 52, 60, 10, p.soft)
    ;[0.86, 0.74, 0.5].forEach((length, index) => pill(ctx, 26, 86 + index * 24, (w - 52) * length, 11, p.soft))
    landscape(ctx, 26, 164, w - 52, 100, p)
    ;[0, 1, 2].forEach(index => pill(ctx, 26 + index * 70, h - 38, 34, 11, p.accentSoft))
    return
  }
  if (kind === 'note') {
    landscape(ctx, 18, 18, w - 36, 190, p, 20)
    pill(ctx, 26, 224, w * 0.62, 14, p.ink)
    pill(ctx, 26, 248, w * 0.4, 11, p.soft)
    ctx.fillStyle = p.warm
    ctx.beginPath()
    ctx.arc(40, h - 34, 13, 0, Math.PI * 2)
    ctx.fill()
    pill(ctx, 62, h - 40, 70, 11, p.soft)
    pill(ctx, w - 70, h - 40, 44, 11, p.accentSoft)
    return
  }
  ctx.beginPath()
  ctx.roundRect(18, 18, w - 36, h - 36, 20)
  ctx.fillStyle = p.accent
  ctx.fill()
  play(ctx, w / 2, h / 2 - 16, 34, p.paper, p.accent)
  pill(ctx, 34, h - 78, w * 0.56, 13, p.paper)
  pill(ctx, 34, h - 54, w * 0.36, 10, p.accentSoft)
}
