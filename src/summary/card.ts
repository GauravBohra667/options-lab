/** Draws a result as a picture to keep or share. Everything on it is real data. */

export const WIDTH = 1200
export const HEIGHT = 675
const EDGE = 48
/** Twice the size, so it stays sharp on phones and in print. */
const SCALE = 2

export interface Figure {
  label: string
  value: string
  tone?: 'gain' | 'lost'
}

export interface Card {
  title: string
  /** What was traded, and under which conditions. */
  detail: string
  figures: Figure[]
  chartTitle: string
  draw(plot: Plot): void
  key: { text: string; colour: Colour; dashed?: boolean }[]
}

const COLOURS = {
  page: '--page',
  rail: '--rail',
  line: '--line',
  ink: '--ink',
  soft: '--soft',
  accent: '--accent',
  profit: '--profit',
  loss: '--loss',
  gain: '--gain-ink',
  lost: '--lost-ink',
} as const
export type Colour = keyof typeof COLOURS

export interface Plot {
  ctx: CanvasRenderingContext2D
  colours: Record<Colour, string>
  left: number
  top: number
  right: number
  bottom: number
  text(value: string, x: number, y: number, align?: CanvasTextAlign): void
}

const sans = (size: number, weight = 400) => `${weight} ${size}px 'Source Sans 3', 'Segoe UI', sans-serif`
const terminal = (size: number) => `400 ${size}px VT323, 'Source Sans 3', monospace`

/** Breaks text into lines. The last one is cut short if there is no room. */
export function wrap(text: string, fits: (line: string) => boolean, most: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    const longer = line ? `${line} ${word}` : word
    if (line && !fits(longer)) {
      lines.push(line)
      line = word
    } else {
      line = longer
    }
  }
  lines.push(line)
  if (lines.length <= most) return lines
  let last = lines[most - 1]!
  while (last && !fits(`${last}…`)) last = last.slice(0, -1)
  return [...lines.slice(0, most - 1), `${last}…`]
}

export async function drawCard(card: Card, address: string): Promise<HTMLCanvasElement> {
  // Canvas text does not wait for fonts, so make sure they are here.
  await Promise.all([document.fonts.load(sans(20)), document.fonts.load(sans(20, 600)), document.fonts.load(terminal(48))])
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH * SCALE
  canvas.height = HEIGHT * SCALE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser cannot draw the image.')
  ctx.scale(SCALE, SCALE)
  const style = getComputedStyle(document.documentElement)
  const colours = Object.fromEntries(
    Object.entries(COLOURS).map(([name, variable]) => [name, style.getPropertyValue(variable).trim()]),
  ) as Record<Colour, string>

  const write = (value: string, x: number, y: number, font: string, colour: Colour, align: CanvasTextAlign = 'left', room = WIDTH) => {
    ctx.font = font
    ctx.fillStyle = colours[colour]
    ctx.textAlign = align
    ctx.fillText(value, x, y, room)
  }

  ctx.fillStyle = colours.page
  ctx.fillRect(0, 0, WIDTH, HEIGHT)

  // Heading
  write(card.title, EDGE, 74, terminal(48), 'ink', 'left', 760)
  write('Options Lab', WIDTH - EDGE, 67, sans(21, 600), 'ink', 'right')
  const logo = WIDTH - EDGE - ctx.measureText('Options Lab').width - 36
  ctx.fillStyle = colours.accent
  ctx.fillRect(logo, 46, 26, 26)
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 2.6
  ctx.beginPath()
  ctx.moveTo(logo + 4, 64)
  ctx.lineTo(logo + 13, 64)
  ctx.lineTo(logo + 22, 53)
  ctx.stroke()

  ctx.font = sans(20)
  const lines = wrap(card.detail, (line) => ctx.measureText(line).width <= WIDTH - 2 * EDGE, 2)
  lines.forEach((line, i) => write(line, EDGE, 108 + i * 26, sans(20), 'soft'))

  // Figures, side by side
  const top = 108 + (lines.length - 1) * 26 + 32
  const cell = (WIDTH - 2 * EDGE) / card.figures.length
  card.figures.forEach((figure, i) => {
    const x = EDGE + i * cell + (i ? 24 : 0)
    if (i) {
      ctx.fillStyle = colours.line
      ctx.fillRect(EDGE + i * cell, top, 1, 74)
    }
    const arrow = figure.tone === 'gain' ? '▲ ' : figure.tone === 'lost' ? '▼ ' : ''
    write(figure.label, x, top + 18, sans(18), 'soft', 'left', cell - 32)
    let start = x
    if (arrow) {
      write(arrow, x, top + 60, sans(22), figure.tone!)
      start += ctx.measureText(arrow).width
    }
    write(figure.value, start, top + 64, terminal(48), figure.tone ?? 'ink', 'left', x + cell - 32 - start)
  })

  // Chart
  const chartTop = top + 112
  write(card.chartTitle, EDGE, chartTop, sans(18), 'soft')
  let x = WIDTH - EDGE
  for (const { text, colour, dashed } of [...card.key].reverse()) {
    write(text, x, chartTop, sans(18), 'soft', 'right')
    x -= ctx.measureText(text).width + 32
    ctx.strokeStyle = colours[colour]
    ctx.lineWidth = 3
    ctx.setLineDash(dashed ? [5, 4] : [])
    ctx.beginPath()
    ctx.moveTo(x, chartTop - 6)
    ctx.lineTo(x + 22, chartTop - 6)
    ctx.stroke()
    ctx.setLineDash([])
    x -= 24
  }
  ctx.save()
  card.draw({
    ctx,
    colours,
    left: EDGE + 72,
    top: chartTop + 18,
    right: WIDTH - EDGE,
    bottom: HEIGHT - 84,
    text: (value, tx, ty, align = 'left') => write(value, tx, ty, sans(16), 'soft', align),
  })
  ctx.restore()

  write('Results from a simplified model with made-up inputs. For education, not financial advice.', EDGE, HEIGHT - 24, sans(16), 'soft')
  write(address, WIDTH - EDGE, HEIGHT - 24, sans(16), 'soft', 'right', 480)
  return canvas
}

export async function saveCard(card: Card, name: string): Promise<void> {
  const canvas = await drawCard(card, `${location.host}${location.pathname}`.replace(/\/$/, ''))
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('The image could not be made.')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  // Some browsers read the file a moment after the click.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}
