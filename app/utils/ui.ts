/*
 * Shared class strings of the Firn visual language. See docs/ui-style.md.
 *
 * They are plain strings (not UnoCSS shortcuts) so they can be passed straight to Una's `:una`
 * slot overrides. UnoCSS only scans .vue files, so a class that appears nowhere in a template is
 * generated only if it is listed in the `safelist` of uno.config.ts (as `border-l-primary-700` is for
 * UI_ACCENT_EDGE). A new string with unusual classes belongs in the component that uses it instead.
 */

/* Small uppercase caption: form labels, filter group names, read-only field labels. */
export const UI_LABEL_STYLE = 'text-xs uppercase tracking-wider font-semibold text-muted'

/* Signature left edge of cards and surfaces that carry results or filters. */
export const UI_ACCENT_EDGE = 'border-l-8 border-l-primary-700 dark:border-l-primary-500'

/* Slimmer variant for small, repeated cards (e.g. room cards in a grid). */
export const UI_ACCENT_EDGE_SM = 'border-l-6 border-l-primary-700 dark:border-l-primary-500'

/*
 * Content frame of a form stepper step. Full width up to a cap: a frame sized by its content makes
 * the cards jump in width from step to step.
 */
export const UI_STEPPER_CONTENT = 'h-full w-full max-w-4xl flex flex-col p-2 sm:p-4 mx-auto'
