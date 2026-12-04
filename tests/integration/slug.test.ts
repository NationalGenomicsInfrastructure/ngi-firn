/*
 * Slugs are URL path segments (docs/data.md, "Slugs"), so generateSlug must leave nothing a route
 * could trip over.
 */
import { describe, expect, it } from 'vitest'
import { generateSlug } from '../../server/database/couchdb'

/* The slug without its random suffix. */
const stem = (name: string) => generateSlug(name).replace(/-?[a-z0-9]+$/, '')

describe('generateSlug', () => {
  it.each([
    ['What is this? public!', 'what-is-this-public'],
    ['  Plate #3: 50% A/B  ', 'plate-3-50-a-b'],
    ['Another plate ?!?!?', 'another-plate'],
    ['my task, only_mine.v2', 'my-task-only-mine-v2'],
    ['Kylskåp Östra', 'kylskap-ostra'],
    ['Sállajiegŋa Rack A', 'sallajiegna-rack-a'],
    ['Blåbær ø 5 µl', 'blabaer-o-5-ul']
  ])('reduces %j to %j', (name, expected) => {
    expect(stem(name)).toBe(expected)
    expect(generateSlug(name)).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  })

  it('is just the suffix for a name with nothing usable', () => {
    expect(generateSlug('???')).toMatch(/^[a-z0-9]+$/)
  })

  it('differs between calls with the same name', () => {
    expect(generateSlug('Box')).not.toBe(generateSlug('Box'))
  })
})
