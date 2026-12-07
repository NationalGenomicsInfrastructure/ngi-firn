/*
 * NGI project names look like "A.Doe_23_01": the first two fragments identify the PI,
 * the last two are the year and the sequence number.
 */
export function projectNameFragments(projectName?: string | null): string[] {
  return projectName?.split(/[_.]/g) ?? []
}

/* "A.Doe_23_01" → "A. Doe"; falls back to the raw name when it does not follow the pattern. */
export function projectPiLabel(projectName?: string | null): string {
  const fragments = projectNameFragments(projectName)
  return [fragments[0], fragments[1]].filter(Boolean).join('. ') || (projectName ?? '')
}

/* Closed and aborted projects are shown muted. Unknown status counts as active. */
export function isProjectActive(status?: string | null): boolean {
  return !['closed', 'aborted'].includes(status?.toLowerCase() ?? '')
}
