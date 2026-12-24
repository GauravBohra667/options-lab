import { describe, expect, it } from 'vitest'
import { EXAMPLE, STORIES } from '../hedge/hedge'
import { describeHedge } from './cards'
import { wrap } from './card'

describe('text on the image', () => {
  it('wraps between words and shortens what cannot fit', () => {
    const fits = (line: string) => line.length <= 10
    expect(wrap('one two three four', fits, 2)).toEqual(['one two', 'three four'])
    expect(wrap('one two three four five', fits, 2)).toEqual(['one two', 'three fou…'])
    expect(wrap('short', fits, 2)).toEqual(['short'])
  })

  it('states the whole hedging setup', () => {
    expect(describeHedge(EXAMPLE)).toBe(
      'Buy a $100 call on 100 shares, 45 days to expiry, share at $100. Implied volatility 20%, realised 32%. Hedged once a day, trades cost 0.05%.',
    )
    const jumps = STORIES.find((story) => story.name === 'Sudden jumps')!
    expect(describeHedge({ ...EXAMPLE, ...jumps.setup })).toContain('realised 20%, 4 jumps a year averaging \u221212%.')
    expect(describeHedge({ ...EXAMPLE, frequency: 'never' })).toMatch(/Never hedged\.$/)
  })
})
