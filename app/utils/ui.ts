// @unocss-include
/*
 * Shared class strings of the Firn visual language. See docs/ui-style.md.
 *
 * They are plain strings (not UnoCSS shortcuts) so they can be passed straight to Una's `:una`
 * slot overrides. UnoCSS scans .vue files, and this file because of the `@unocss-include` comment
 * above. A class string in any other .ts file is not generated unless it is safelisted.
 */

/* Small uppercase caption: form labels, filter group names, read-only field labels. */
export const UI_LABEL_STYLE = 'text-xs uppercase tracking-wider font-semibold text-muted'

/* Signature left edge of cards and surfaces that carry results or filters. */
export const UI_ACCENT_EDGE = 'border-l-8 border-l-primary-700 dark:border-l-primary-500'

/* Quiet counterpart of the accent edge, for the second and further panels of a page. */
export const UI_NEUTRAL_EDGE = 'border-l-8 border-l-gray-300 dark:border-l-gray-700'

/* Soft top edge for cards that repeat in a grid and would look heavy with a left edge (room cards). */
export const UI_ACCENT_TOP = 'border-t-6 border-t-primary-300 dark:border-t-primary-700'

/* Faint blue wash at the head of a surface, as on `CardPanel`; add to a card with a `bg-background`. */
export const UI_HEAD_WASH = 'bg-gradient-to-b from-primary-50/60 to-transparent bg-[length:100%_80px] bg-no-repeat dark:from-primary-950/60'

/* Slimmer variant for small, repeated cards (e.g. room cards in a grid). */
export const UI_ACCENT_EDGE_SM = 'border-l-6 border-l-primary-700 dark:border-l-primary-500'

/*
 * Content frame of a form stepper step. Full width up to a cap: a frame sized by its content makes
 * the cards jump in width from step to step.
 */
export const UI_STEPPER_CONTENT = 'h-full w-full max-w-4xl flex flex-col p-2 sm:p-4 mx-auto'

/*
 * The one table header of Firn, for `una.tableHead` (table level and column `meta`): a light tint
 * on a primary rule, so it structures a table without competing with the heading above it.
 */
export const UI_TABLE_HEAD = 'text-left bg-gradient-to-b from-primary-50 to-primary-100 dark:from-primary-950 dark:to-primary-900 border-b-2 border-primary-700 dark:border-primary-500 text-primary-800 dark:text-primary-100 font-semibold [&_button]:bg-transparent [&_button]:font-semibold [&_button]:text-primary-800 [&_button]:hover:bg-primary-200 [&_button]:hover:text-primary-900 dark:[&_button]:bg-transparent dark:[&_button]:text-primary-100 dark:[&_button]:hover:bg-primary-800 dark:[&_button]:hover:text-primary-50'

/* The frame around a table, for `una.tableRoot`. */
export const UI_TABLE_FRAME = 'border-primary-100 dark:border-primary-900 rounded-[10px]'

/*
 * For `una.tableBody` of a table whose expanded rows use `TableExpandedPanel`: tints the row whose
 * panel is open and continues the panel's left edge through it.
 */
export const UI_TABLE_EXPANDABLE_BODY = '[&_tr:has(+tr_[data-expanded-panel])]:bg-primary-50 dark:[&_tr:has(+tr_[data-expanded-panel])]:bg-primary-950 [&_tr:has(+tr_[data-expanded-panel])>td:first-child]:shadow-[inset_8px_0_0_rgb(var(--una-primary-700))]'
