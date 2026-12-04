import { createSharedComposable, useLocalStorage } from '@vueuse/core'
import type { DisplayTaskActivation } from '~~/types/productivity'
import {
  type RecordingDraft,
  type StepMarks,
  attemptFor,
  markedOutcomes,
  reconcileDraft
} from '~/utils/tasks/recording'

/*
 * Ticks that have not been recorded yet, kept in localStorage: a bench phone gets locked, reloaded
 * and switched between tabs. Lab devices are shared, so plugins/shared-device.client.ts clears them
 * whenever nobody is logged in.
 */

export const ACTIVATION_DRAFTS_KEY = 'firn-activation-drafts'

type ActivationKey = Pick<DisplayTaskActivation, 'activationId' | 'activationVersion'>

/* A handover raises the version, so a draft never follows work to another executor. */
const draftKey = ({ activationId, activationVersion }: ActivationKey) => `${activationId}:${activationVersion}`

export const useActivationDrafts = createSharedComposable(() => {
  const drafts = useLocalStorage<Record<string, RecordingDraft>>(ACTIVATION_DRAFTS_KEY, {}, { flush: 'sync' })

  function draftOf(activation: DisplayTaskActivation): RecordingDraft {
    return reconcileDraft(drafts.value[draftKey(activation)], activation)
  }

  function write(activation: ActivationKey, draft: RecordingDraft) {
    drafts.value = { ...drafts.value, [draftKey(activation)]: draft }
  }

  function setMarks(activation: DisplayTaskActivation, marks: StepMarks) {
    write(activation, { ...draftOf(activation), marks })
  }

  /* The attempt to record the ticks with, remembered until the server answers. */
  function startAttempt(activation: DisplayTaskActivation) {
    const draft = draftOf(activation)
    const attempt = attemptFor(draft.attempt, markedOutcomes(activation, draft.marks), () => ({
      operationId: crypto.randomUUID(),
      reportedAt: new Date().toISOString()
    }))
    write(activation, { ...draft, attempt })
    return attempt
  }

  /* The server answered: the attempt is over. Ticks of steps still held stay. */
  function finishAttempt(activation: DisplayTaskActivation) {
    write(activation, { ...draftOf(activation), attempt: null })
  }

  /*
   * Forget the drafts of work that is not (or no longer) the user's to record. Pass only a list the
   * server has just answered with, or a failed request at the bench would wipe every tick.
   */
  function prune(mine: DisplayTaskActivation[]) {
    const live = new Set(mine.filter(activation => activation.state === 'active').map(draftKey))
    const kept = Object.entries(drafts.value).filter(([key]) => live.has(key))
    if (kept.length !== Object.keys(drafts.value).length) drafts.value = Object.fromEntries(kept)
  }

  function clear() {
    drafts.value = {}
  }

  return { draftOf, setMarks, startAttempt, finishAttempt, prune, clear }
})
