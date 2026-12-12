import { useQuery, type UseQueryOptions } from '@pinia/colada'
import { formatDate } from '~/utils/dates/formatting'
import { pendingUsersQuery } from '~/utils/queries/users'

/*
 * One kind of thing that waits for an administrator. The landing page only says that it waits and
 * links to where it is handled: deciding happens there, on purpose, so that nothing is approved or
 * deleted in passing.
 *
 * To add a kind, append a `defineAdminTask` entry to ADMIN_TASKS:
 * - `query` lists the waiting entries, and its procedure must be an `adminProcedure`: hiding the
 *   widget from others is no access control.
 * - What counts as waiting is decided by that procedure, not here.
 * - Add `icon` to the safelist in uno.config.ts, which does not scan this file.
 */
interface AdminTaskDefinition<T> {
  id: string
  icon: string
  /* The page where the entries are dealt with. */
  to: string
  linkLabel: string
  query: UseQueryOptions<T[]>
  /* Says what waits, e.g. "2 accounts waiting for approval". */
  label: (count: number) => string
  /* Optional second line; only asked for when something waits. */
  detail?: (entries: T[]) => string | undefined
}

function defineAdminTask<T>({ query, label, detail, ...task }: AdminTaskDefinition<T>) {
  return {
    ...task,
    /* Call from a component's setup. `count` stays undefined until the entries have loaded. */
    useSummary() {
      const { state } = useQuery(query)

      return computed(() => {
        const entries = state.value.data
        return {
          failed: state.value.status === 'error',
          count: entries?.length,
          label: entries ? label(entries.length) : undefined,
          detail: entries?.length ? detail?.(entries) : undefined
        }
      })
    }
  }
}

export const ADMIN_TASKS = [
  defineAdminTask({
    id: 'pending-users',
    icon: 'i-lucide-user-check',
    to: '/administration/users/add',
    linkLabel: 'Review requests',
    query: pendingUsersQuery,
    label: count => count === 1 ? '1 account waiting for approval' : `${count} accounts waiting for approval`,
    detail: (users) => {
      const oldest = users.map(user => user.createdAt).filter(createdAt => createdAt !== undefined).sort()[0]
      return oldest ? `Oldest request: ${formatDate(oldest, { relative: true })}` : undefined
    }
  })
]
