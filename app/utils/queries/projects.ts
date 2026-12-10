import { projectNameFragments } from '~/utils/projects/name'
import type {
  ProjectsAvailableResultSchema,
  ProjectSingleResultSchema,
  ProjectListResultSchema,
  ProjectListWithDetailsResultSchema,
  ListProjectsSummaryInputSchema,
  ProjectSearchResultSchema,
  ProjectFilterOptionsResultSchema,
  SearchProjectsInputSchema
} from '~~/schemas/projects'
import type { FirnProjectBookmark } from '~~/types/projects-firn'
import { defineQueryOptions } from '@pinia/colada'

// Key factory for projects domain
export const PROJECTS_QUERY_KEYS = {
  root: ['projects'] as const,
  available: () => [...PROJECTS_QUERY_KEYS.root, 'available'] as const,
  summaries: (params?: ListProjectsSummaryInputSchema) => [...PROJECTS_QUERY_KEYS.root, 'summaries', params ?? {}] as const,
  summariesWithDetails: (params?: ListProjectsSummaryInputSchema) => [...PROJECTS_QUERY_KEYS.root, 'summariesWithDetails', params ?? {}] as const,
  /** Meilisearch-backed (CouchDB fallback) project search; embeds a stable serialization of the debounced request. */
  search: (params: SearchProjectsInputSchema) => [...PROJECTS_QUERY_KEYS.root, 'search', JSON.stringify(params)] as const,
  filterOptions: () => [...PROJECTS_QUERY_KEYS.root, 'filterOptions'] as const,
  newest: (limit: number) => [...PROJECTS_QUERY_KEYS.root, 'newest', limit] as const,
  /** Single project by project_id (public identifier, used in URLs). */
  project: (projectId: string) => [...PROJECTS_QUERY_KEYS.root, 'project', projectId] as const,
  /** Project bookmarks for the current user. */
  bookmarks: () => [...PROJECTS_QUERY_KEYS.root, 'bookmarks'] as const
} as const

// Query for projects database availability
export const projectsAvailableQuery = defineQueryOptions<ProjectsAvailableResultSchema>({
  key: PROJECTS_QUERY_KEYS.available(),
  query: () => {
    const { $trpc } = useNuxtApp()
    return $trpc.projects.isAvailable.query()
  }
})

// Query for project summaries – top-level fields only (lean, for overview and Pinia Colada cache)
export const projectSummariesQuery = defineQueryOptions(
  (params?: ListProjectsSummaryInputSchema) => ({
    key: PROJECTS_QUERY_KEYS.summaries(params),
    query: () => {
      const { $trpc } = useNuxtApp()
      return $trpc.projects.listSummaries.query(params)
    }
  })
)

export type ProjectSummariesQueryResult = ProjectListResultSchema

// The most recently opened projects
export const newestProjectsQuery = defineQueryOptions(
  (limit: number) => ({
    key: PROJECTS_QUERY_KEYS.newest(limit),
    query: () => {
      const { $trpc } = useNuxtApp()
      return $trpc.projects.listNewest.query({ limit })
    }
  })
)

// Query for project summaries with full view value (details, project_summary, order_details, etc.). For subset use (e.g. bookmarked projects).
export const projectSummariesQueryWithDetails = defineQueryOptions(
  (params?: ListProjectsSummaryInputSchema) => ({
    key: PROJECTS_QUERY_KEYS.summariesWithDetails(params),
    query: () => {
      const { $trpc } = useNuxtApp()
      return $trpc.projects.listSummariesWithDetails.query(params)
    }
  })
)

export type ProjectSummariesQueryWithDetailsResult = ProjectListWithDetailsResultSchema

// Query for the full-text project search (catalog index, degrading to the CouchDB summary view)
export const projectSearchQuery = defineQueryOptions(
  (params: SearchProjectsInputSchema) => ({
    key: PROJECTS_QUERY_KEYS.search(params),
    query: (): Promise<ProjectSearchResultSchema> => {
      const { $trpc } = useNuxtApp()
      return $trpc.projects.search.query(params)
    }
  })
)

// Unique coordinators / lab & bioinfo responsibles / applications for the filter dropdowns
export const projectFilterOptionsQuery = defineQueryOptions({
  key: PROJECTS_QUERY_KEYS.filterOptions(),
  query: (): Promise<ProjectFilterOptionsResultSchema> => {
    const { $trpc } = useNuxtApp()
    return $trpc.projects.filterOptions.query()
  },
  staleTime: 5 * 60 * 1000
})

// Query for a single project by project_id (public identifier, e.g. URL slug)
export const projectQuery = defineQueryOptions(
  (projectId: string) => ({
    key: PROJECTS_QUERY_KEYS.project(projectId),
    query: () => {
      const { $trpc } = useNuxtApp()
      return $trpc.projects.getProject.query({ projectId })
    }
  })
)

export type ProjectQueryResult = ProjectSingleResultSchema

// Query for project bookmarks of the current user
export const projectBookmarksQuery = defineQueryOptions<FirnProjectBookmark[]>({
  key: PROJECTS_QUERY_KEYS.bookmarks(),
  query: async () => {
    const { $trpc } = useNuxtApp()
    const bookmarks = await $trpc.projects.getProjectBookmarks.query()

    // Sort bookmarks by last name.
    return [...bookmarks].sort((a, b) => {
      const aSecondFragment = projectNameFragments(a.projectName)[1] ?? ''
      const bSecondFragment = projectNameFragments(b.projectName)[1] ?? ''

      return aSecondFragment.localeCompare(bSecondFragment, undefined, { numeric: true, sensitivity: 'base' })
    })
  }
})
