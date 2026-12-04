/*
 * The operationId of a dialog's workflow call. It stays the same while the dialog would send the
 * same request, so clicking again after a lost response replays the stored result instead of
 * starting a new operation. A changed request needs a new id: the server refuses a reused one.
 */
export function useOperationId() {
  let last: { request: string, id: string } | null = null
  return (input: object): string => {
    const request = JSON.stringify(input)
    if (last?.request !== request) last = { request, id: crypto.randomUUID() }
    return last.id
  }
}
