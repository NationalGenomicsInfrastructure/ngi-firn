/* Never resolves, so a value that leaves this origin was pointing somewhere else. */
const BASE = 'http://local.invalid'

/*
 * The path to redirect to when it comes from the request, or null unless it stays on this site.
 * It is parsed the way a browser would, which reads "/\host" and "/<tab>/host" as another host.
 */
export function toLocalRedirect(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/')) return null
  try {
    const url = new URL(value, BASE)
    const path = `${url.pathname}${url.search}${url.hash}`
    // Dot segments can collapse into a leading "//", which is a protocol-relative URL.
    return url.origin === BASE && !path.startsWith('//') ? path : null
  }
  catch {
    return null
  }
}
