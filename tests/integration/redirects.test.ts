/*
 * Unit test of the check on redirect targets taken from a request. Pure, but kept with the other
 * tests so it runs in the same suite.
 */
import { describe, expect, it } from 'vitest'

import { toLocalRedirect } from '../../server/security/redirects.server'

describe('toLocalRedirect', () => {
  it.each(['/', '/scan', '/settings/profile', '/?step=pending-approval', '/firn#top'])(
    'keeps the local path %s', (path) => {
      expect(toLocalRedirect(path)).toBe(path)
    })

  it.each([
    'https://example.org', '//example.org', '/\\example.org', '/\t/example.org', '/\n/example.org',
    '/..//example.org', 'scan', 'javascript:alert(1)', '', undefined, ['/scan']
  ])('refuses %j', (value) => {
    expect(toLocalRedirect(value)).toBeNull()
  })
})
