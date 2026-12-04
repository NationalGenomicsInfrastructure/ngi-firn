# Data handling

## Data storage

This application uses **CouchDB** as the document database, connected via the **IBM Cloudant** library. CouchDB is a NoSQL document database that stores data in JSON format, making it flexible for storing complex data structures.

Please find the detail information on the database [in the separate document](./couchDatabase.md).

### Slugs

Entities are addressed in URLs by their slug. Build slugs from names only with `generateSlug` (`server/database/couchdb.ts`), which keeps `a-z`, `0-9` and hyphens. This is not cosmetic: during server rendering Nuxt decodes the path before routing, so an encoded `?` in a slug ends the path there. Clicking a link still works, while a reload or a shared address does not.

Slugs created before this rule may contain other characters. Input schemas therefore accept any non-empty slug; tightening them would make those entities unreachable.

### Display projections

`Display*` objects are built field by field. Spreading a stored object into one (`{ ...rest }`)
passes the typecheck with the extra properties still attached, so internal fields and CouchDB
document ids reach the client.

## Data fetching

For data transmission between the `server` and the client `app`, traditional [REST](./api.md) and [tRPC](./trpc.md) are available. The latter is preferred for type-safety.

## Optimistic updates

When building user interfaces, fast reactivity is an easily overlooked, but relevant factor for good user experience. As a rule of thumb, [actions that are completed in 100ms](https://medium.com/shakuro/milliseconds-matter-how-time-builds-ux-6cac50fb472e) or less are perceived instantaneous by human users. For that reason, you will want to give a user the impression that something has happened, even if the server takes longer to handle the request.

In an _optimistic update_, the user interface behaves as though a change was successfully completed before receiving confirmation from the server that it actually was - it is being optimistic that it will eventually get the confirmation rather than an error. This allows for a more responsive user experience.

When you optimistically update the state in your client before performing a mutation, there is, however, a chance that the mutation will fail. In most of these failure cases, you can just trigger a refetch for your optimistic queries to revert them to their true server state. In some circumstances though, refetching may not work correctly and the mutation error could represent some type of server issue that won't make it possible to refetch. In this event, you can instead choose to rollback the client's state update.

For a single component, this is relatively straightforward using variables and updating the UI directly. However, if you have multiple places on the screen that would require to know about the update, manipulating the store directly will take care of these rollbacks for you automatically. That is exactly cache invalidation with [Pinia Colada](https://pinia-colada.esm.dev) is simplifying.

### Optimistic updates with Pinia Colada

In Firn, we use Pinia Colada as data fetching layer. The following example makes use of its [Reuseable Query](https://pinia-colada.esm.dev/advanced/reusable-queries.html) and [DynamicKey](https://pinia-colada.esm.dev/guide/query-keys.html#Dynamic-keys-with-variables) features.

Updating the cache directly is the most efficient way to implement optimistic updates because you are collocating the optimistic update with the mutation itself. Since you are touching the cache directly, any query relying on the updated data will automatically reflect the changes. However, this also requires handling the **rollback** in case of errors.

The basic template for a mutation looks like this:

```ts twoslash
import { defineMutation, useMutation, useQueryCache } from '@pinia/colada'
import type { DeleteUserByAdminInput } from '~~/schemas/users'

export const deleteUserByAdmin = defineMutation(() => {
  const { mutate, ...mutation } = useMutation({
  mutation: (input: DeleteUserByAdminInput) => {
    const { $trpc } = useNuxtApp()
    return $trpc.users.deleteUserByAdmin.mutate(input)
  },
  onMutate(input) {
    const queryCache = useQueryCache()
    return(context)
  },
  onSettled(_, input, context) {
    const queryCache = useQueryCache()
  },
  onError(error, input, context) {
    const queryCache = useQueryCache()
  },
  onSuccess(_, input, context) {
    const queryCache = useQueryCache()
  },
})
return { deleteUser: mutate, ...mutation }
})
```

To be able to reuse a mutation, we typically do not define them with `useMutation()` directly on the component and explicitly call it with `mutate` or `mutateAsync`, but wrap it in a separate utility function with `defineMutation()`. You can find all mutations in `app/utils/mutations`, split across multiple files according to functionality.

The mutation itself is a call to a REST / GraphQL endpoint or a tRPC procedure. Each mutation lifecycle consists of four main callbacks:

- `onMutate`: This is called immediately before the mutation function is executed. It is the ideal place to perform optimistic updates—such as updating the cache or UI to reflect the expected result—before the server responds. You can also return a context object here, which will be passed to the later callbacks for potential rollback.

- `onError`: This is triggered if the mutation fails (for example, due to a network or server error). It receives the error, the mutation input, and the context returned from `onMutate`. Here, you should use the context to rollback any optimistic updates and restore the previous state.

- `onSuccess`: This is called when the mutation completes successfully. You can use this to show success notifications or perform any side effects that should only happen after a confirmed update.

- `onSettled`: This is always called after the mutation finishes, regardless of whether it succeeded or failed. It is typically used to invalidate or refetch queries so that the UI stays in sync with the server state.

By leveraging these lifecycle hooks, you can provide a responsive and robust user experience, handling both optimistic UI updates and error recovery gracefully.

> :warning: Because `useQueryCache()` requires that the pinia instance is already injected into the app, it can only be used inside the callbacks, but not outside. Therefore, the `const queryCache = useQueryCache()` has to be declared separately for each callback, if it needs to be accessed.

### Using mutations in components

The function returned by `defineMutation()` is a **composable**: calling it creates the reactive mutation state (`isLoading`, `error`, …) inside an effect scope that is tied to the calling component's lifecycle. Like every composable, it must be called at `<script setup>` scope — not inside an event or submit handler.

```ts
// In a .vue component <script setup>
import { updateEquipment } from '~/utils/mutations/inventory/equipment'

// ✅ call the composable ONCE during setup ...
const { mutateAsync: updateEquipmentAsync, isLoading } = updateEquipment()

const onSubmit = handleSubmit(async (values) => {
  // ... and only invoke the returned function in handlers
  const result = await updateEquipmentAsync(values)
})
```

Calling `updateEquipment()` itself inside the handler *appears* to work, but creates a fresh effect scope on every invocation that is never disposed. This leaks memory and Pinia Colada warns about it in the console:

```console
[@pinia/colada]: defineMutation() composable was called outside of a component
or effect scope. The mutation effects will never be cleaned up, which may
cause memory leaks.
```

Use `mutate` for fire-and-forget calls (the lifecycle callbacks handle cache updates and notifications either way) and `mutateAsync` when the handler needs to await the result — for example to close a dialog, reset a form, or advance a stepper only on success.

### Interacting with the queryCache

Common functions you may often need to interact with the query cache are shown below:

```ts twoslash
import { useQueryCache } from '@pinia/colada'
import type { DisplayUserToAdmin } from '~~/types/auth'
import { approvedUsersQuery, USERS_QUERY_KEYS } from '~/utils/queries/users'

// QAccess the query cache
const queryCache = useQueryCache()

// Refresh and ensure data is present
queryCache.refresh(queryCache.ensure(approvedUsersQuery))

// get data from the cache
const approvedUsers = queryCache.getQueryData<DisplayUserToAdmin[]>(USERS_QUERY_KEYS.approved())

// write the local data to the cache. Useful after optimistic updates or as roll-back.
queryCache.setQueryData(USERS_QUERY_KEYS.approved(), approvedUsers)

// interrupt ongoing queries to the cache from other components
queryCache.cancelQueries({ key: USERS_QUERY_KEYS.approved(), exact: true })

// declare the cache contents invalid. If the data is queried, it will be fetched from the server instead.
queryCache.invalidateQueries({ key: USERS_QUERY_KEYS.approved(), exact: true })
```

### Data Loaders and defineColadaLoader()

A future improvement is the emerging standard in the Vue ecosystem to use [Data Loaders](https://router.vuejs.org/data-loaders/) for data fetching. They offer some additional convenience out of the box with parallelism,automatic loading state management, SSR support and error handling that is currently still implemented with own code in Firn.

There is native support for [Data Loaders opn top of Pinia Colada](https://router.vuejs.org/data-loaders/colada/).