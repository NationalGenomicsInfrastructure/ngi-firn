import { BARCODE_PAYLOAD_LENGTH, STEP_CODE_PREFIX, withCheckCharacter } from '../inventory/barcode'

/*
 * Step codes.
 * ***********
 *
 * A step of an activation can be printed on the paper checklist as a barcode and scanned back on the
 * scanner page's Plans tab, which ticks the step as done. The code is derived from the activation
 * and the step, never stored: it only means something to the person whose open activation holds the
 * step, and it stops resolving once the step is recorded.
 *
 * Layout as for the inventory barcodes: "fs" + 8 base36 characters + check character. The prefix is
 * new, so a step code can never be mistaken for an item, container, equipment or action code.
 */

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'
const PAYLOAD_SPACE = 36 ** BARCODE_PAYLOAD_LENGTH

/* A well-mixed 53-bit hash (cyrb53), plenty for telling apart the steps of one person's activations. */
function hash53(text: string): number {
  let h1 = 0xDEADBEEF
  let h2 = 0x41C6CE57
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index)
    h1 = Math.imul(h1 ^ code, 2654435761)
    h2 = Math.imul(h2 ^ code, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}

/* The code printed for a step of an activation. Deterministic, so a reprint is identical. */
export function buildStepCode(activationId: string, stepId: string): string {
  let rest = hash53(`${activationId}:${stepId}`) % PAYLOAD_SPACE
  let payload = ''
  for (let index = 0; index < BARCODE_PAYLOAD_LENGTH; index++) {
    payload = ALPHABET[rest % 36]! + payload
    rest = Math.floor(rest / 36)
  }
  return withCheckCharacter(`${STEP_CODE_PREFIX}${payload}`)
}

/* The step of the activations that a scanned code belongs to, or null. */
export function findStepByCode<A extends { activationId: string, steps: { stepId: string }[] }>(
  activations: A[],
  code: string
): { activation: A, stepId: string } | null {
  for (const activation of activations) {
    const step = activation.steps.find(candidate => buildStepCode(activation.activationId, candidate.stepId) === code)
    if (step) return { activation, stepId: step.stepId }
  }
  return null
}
