/** Reads option quotes from CSV files. Files are untrusted, so check it all. */
import type { Kind } from '../engine/protocol'

export interface ParsedQuote {
  /** Line in the file, counting from 1. */
  line: number
  kind: Kind
  strike: number
  days: number
  bid: number
  ask: number
}

export interface ParsedChain {
  quotes: ParsedQuote[]
  skipped: { line: number; reason: string }[]
  /** The share price, when the file has a column for it. */
  spot: number | null
  /** The file has one price per option instead of a bid and an ask. */
  singlePrice: boolean
  /** Days were worked out from expiry dates and the date given. */
  usedDate: boolean
}

export const MAX_ROWS = 5_000
export const MAX_BYTES = 2_000_000

const COLUMNS = {
  type: ['type', 'optiontype', 'callput', 'cp', 'putcall', 'pc', 'right', 'kind'],
  strike: ['strike', 'strikeprice', 'exerciseprice'],
  days: ['days', 'dte', 'daystoexpiry', 'daystoexpiration'],
  expiry: ['expiry', 'expiration', 'expirationdate', 'expirydate', 'expdate', 'expiredate', 'maturity'],
  bid: ['bid', 'bidprice'],
  ask: ['ask', 'askprice', 'offer'],
  price: ['mid', 'price', 'mark', 'last', 'lastprice', 'close', 'premium'],
  spot: ['underlying', 'underlyingprice', 'underlyinglast', 'spot', 'spotprice', 'stockprice', 'shareprice'],
  quoteDate: ['quotedate', 'tradedate', 'asof', 'asofdate'],
} as const
type Column = keyof typeof COLUMNS

export class CsvError extends Error {}

/** `today` (YYYY-MM-DD) is when the prices were taken, for files with dates. */
export function parseChain(text: string, today: string): ParsedChain {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)
  const start = lines.findIndex((line) => line.trim() !== '' && !line.startsWith('#'))
  if (start === -1) throw new CsvError('The file is empty.')

  const separator = [';', '\t', ','].find((s) => lines[start]!.includes(s)) ?? ','
  const names = split(lines[start]!, separator).map((name) => name.toLowerCase().replace(/[^a-z]/g, ''))
  const at = {} as Record<Column, number>
  for (const [column, aliases] of Object.entries(COLUMNS) as [Column, readonly string[]][]) {
    // Aliases are listed best first, so a mid is used in preference to a last trade.
    at[column] = aliases.map((alias) => names.indexOf(alias)).find((i) => i >= 0) ?? -1
  }
  const singlePrice = at.bid < 0 || at.ask < 0
  const missing = [
    at.type < 0 && 'type (call or put)',
    at.strike < 0 && 'strike',
    at.days < 0 && at.expiry < 0 && 'days or expiry',
    singlePrice && at.price < 0 && 'bid and ask',
  ].filter((name) => name !== false)
  if (missing.length) throw new CsvError(`The first line needs column names. Could not find: ${missing.join(', ')}.`)

  const rows = lines
    .slice(start + 1)
    .map((line, i) => ({ line: start + 2 + i, cells: split(line, separator), blank: line.trim() === '' || line.startsWith('#') }))
    .filter((row) => !row.blank)
  if (rows.length > MAX_ROWS) throw new CsvError(`The file has ${rows.length.toLocaleString('en-US')} rows. The limit is ${MAX_ROWS.toLocaleString('en-US')}.`)

  const usesDates = at.days < 0
  const dates = rows.flatMap(({ cells }) => [cells[at.expiry], cells[at.quoteDate]]).filter((d) => d !== undefined)
  const readDate = dateReader(usesDates ? dates : [])
  const quotes: ParsedQuote[] = []
  const skipped: ParsedChain['skipped'] = []
  let spot: number | null = null

  for (const { line, cells } of rows) {
    const read = (column: Column) => toNumber(cells[at[column]] ?? '', separator)
    const skip = (reason: string) => skipped.push({ line, reason })
    const kind = toKind(cells[at.type] ?? '')
    const strike = read('strike')
    if (!kind) {
      skip('type is not call or put')
      continue
    }
    if (!(strike > 0)) {
      skip('strike is not a number above zero')
      continue
    }
    let days: number
    if (usesDates) {
      const expiry = readDate(cells[at.expiry] ?? '')
      const from = at.quoteDate >= 0 ? readDate(cells[at.quoteDate] ?? '') : Date.parse(today)
      if (expiry === null || from === null || Number.isNaN(from)) {
        skip('date is not clear. Write it as YYYY-MM-DD')
        continue
      }
      days = Math.round((expiry - from) / 86_400_000)
    } else {
      days = read('days')
    }
    if (!(days > 0)) {
      skip(Number.isNaN(days) ? 'days is not a number' : 'it has already expired')
      continue
    }
    const single = singlePrice ? read('price') : 0
    // Exports often leave the bid blank when nobody is buying.
    const bid = singlePrice ? single : /^[-\s]*$/.test(cells[at.bid] ?? '') ? 0 : read('bid')
    const ask = singlePrice ? single : read('ask')
    if (!(bid >= 0) || !(ask > 0)) {
      skip(singlePrice ? 'price is not a number above zero' : 'bid or ask is missing or negative')
      continue
    }
    if (days > 36_500 || Math.max(strike, bid, ask) > 1e9) {
      skip('a number is too large')
      continue
    }
    if (at.spot >= 0 && spot === null) {
      const value = read('spot')
      if (value > 0 && value <= 1e6) spot = value
    }
    quotes.push({ line, kind, strike, days, bid, ask })
  }
  if (quotes.length === 0) {
    const first = skipped[0]
    throw new CsvError(first ? `No usable rows. Line ${first.line}: ${first.reason}.` : 'There are no rows under the column names.')
  }
  return { quotes, skipped, spot, singlePrice, usedDate: usesDates && at.quoteDate < 0 }
}

/** Splits one line, allowing "quoted, cells" and "" for a quote mark. */
function split(line: string, separator: string): string[] {
  const cells: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const character = line[i]!
    if (character === '"') {
      if (quoted && line[i + 1] === '"') cell += line[++i]!
      else quoted = !quoted
    } else if (character === separator && !quoted) {
      cells.push(cell.trim())
      cell = ''
    } else cell += character
  }
  return [...cells, cell.trim()]
}

function toKind(text: string): Kind | null {
  const word = text.toLowerCase()
  if (word === 'c' || word === 'call' || word === 'calls') return 'call'
  if (word === 'p' || word === 'put' || word === 'puts') return 'put'
  return null
}

function toNumber(text: string, separator: string): number {
  let clean = text.replace(/[$\s]/g, '')
  // Files separated by semicolons usually write 1,5 for one and a half.
  if (separator === ';' && /^-?\d+,\d+$/.test(clean)) clean = clean.replace(',', '.')
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(clean)) clean = clean.replaceAll(',', '')
  return /^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(clean) ? Number(clean) : NaN
}

/**
 * 03/04/2027 is March in the US and April elsewhere. Another date in the file
 * with a number above 12 settles it. If none does, refuse instead of guessing.
 */
function dateReader(all: string[]) {
  const parts = (text: string) => /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text)?.slice(1).map(Number)
  const slashed = all.map(parts).filter((p) => p !== undefined)
  const dayFirst = slashed.some(([a]) => a! > 12)
  const monthFirst = slashed.some(([, b]) => b! > 12)
  return (text: string): number | null => {
    const iso = /^(\d{4})-?(\d{2})-?(\d{2})(?:[T ].*)?$/.exec(text)
    if (iso) return toTime(Number(iso[1]), Number(iso[2]), Number(iso[3]))
    const found = parts(text)
    if (!found || dayFirst === monthFirst) return null
    const [a, b, year] = found as [number, number, number]
    return dayFirst ? toTime(year, b, a) : toTime(year, a, b)
  }
}

function toTime(year: number, month: number, day: number): number | null {
  const time = Date.UTC(year, month - 1, day)
  const date = new Date(time)
  // Rejects dates that do not exist, such as 31 February.
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? time : null
}
