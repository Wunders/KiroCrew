/**
 * `allocateComposerSpots`: which calling apps hold the two composer boxes. Each open tab
 * runs it over its own arrival order, so the owner's list must decide the boxes alone.
 */
import { describe, expect, it } from 'vitest'
import { MAX_COMPOSER_SPOTS, allocateComposerSpots } from './composerSpots'

function permutations(names: readonly string[]): string[][] {
  if (names.length <= 1) return [[...names]]
  return names.flatMap((name, i) =>
    permutations([...names.slice(0, i), ...names.slice(i + 1)]).map(rest => [name, ...rest]))
}

describe('allocateComposerSpots', () => {
  it('caps the boxes at two, the session controls cap', () => {
    expect(MAX_COMPOSER_SPOTS).toBe(2)
    expect(allocateComposerSpots(['a', 'b', 'c'], [], [])).toEqual(['a', 'b'])
  })

  it('gives the two listed apps their boxes, in the listed order, whatever order they arrive in', () => {
    const results = permutations(['alpha', 'beta', 'yak', 'zed'])
      .map(arrival => allocateComposerSpots(arrival, ['zed', 'yak'], []))

    expect(new Set(results.map(r => r.join()))).toEqual(new Set(['zed,yak']))
  })

  it('agrees across two tabs that saw the apps arrive in different orders and held different boxes', () => {
    const firstTab = allocateComposerSpots(['alpha', 'zed', 'yak'], ['zed', 'yak'], ['alpha', 'zed'])
    const secondTab = allocateComposerSpots(['yak', 'beta', 'zed'], ['zed', 'yak'], ['beta', 'yak'])

    expect(firstTab).toEqual(['zed', 'yak'])
    expect(secondTab).toEqual(firstTab)
  })

  it('fills a box the list leaves free with the earliest unlisted caller', () => {
    expect(allocateComposerSpots(['beta', 'alpha', 'zed'], ['zed'], [])).toEqual(['zed', 'beta'])
  })

  it('keeps an unlisted holder in its box when a later unlisted app arrives', () => {
    expect(allocateComposerSpots(['beta', 'gamma', 'aardvark'], [], ['beta', 'gamma'])).toEqual(['beta', 'gamma'])
  })

  it('skips a listed app that is not calling', () => {
    expect(allocateComposerSpots(['beta'], ['zed', 'yak'], [])).toEqual(['beta'])
  })
})
