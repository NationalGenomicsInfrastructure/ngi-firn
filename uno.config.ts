import { defaultConfig } from '@una-ui/nuxt/una.config'
import { presetTypography } from '@unocss/preset-typography'
import { presetWebFonts, presetAttributify, presetWind3 } from 'unocss'
import { ngi, charcoal, coffee, burgundy, ytterby, mahogany, ocean } from './app/config/theme'

export default defaultConfig({
  /*
   * UnoCSS Configuration Options
   *
   * You can extend the default UnoCSS configuration here by adding rules,
   * themes, variants, and other options.
   *
   * @see https://unocss.dev/guide/config-file
   * @see https://unocss.dev/config/
   */

  extendTheme: (theme) => {
    theme.colors ??= {}
    theme.colors.ngi = { ...ngi }
    theme.colors.charcoal = { ...charcoal }
    theme.colors.coffee = { ...coffee }
    theme.colors.burgundy = { ...burgundy }
    theme.colors.ytterby = { ...ytterby }
    theme.colors.mahogany = { ...mahogany }
    theme.colors.ocean = { ...ocean }
  },

  presets: [
    presetAttributify(), // required if using attributify mode
    presetWind3(), // required
    presetTypography({
      selectorName: 'prose', // now use like `prose prose-slate`, `not-prose`
      // @see https://github.com/tailwindlabs/tailwindcss-typography
      // cssExtend is an object with CSS selector as key and
      // CSS declaration block as value like writing normal CSS.
      cssExtend: {
        'code': {
          color: 'var(--una-primary-hex)'
        },
        'a:hover': {
          color: 'var(--una-primary-hex)'
        },
        'a:visited': {
          color: 'var(--una-primary-gray)'
        }
      }
    }),
    presetWebFonts({
      provider: 'bunny',
      fonts: {
        // sans: 'Kanit',
        sans: 'Outfit',
        display: 'Alkatra',
        mono: 'Fira Code'
      }
    })
  ],

  safelist: [
    // Classes for styling toast notifications. Normally lazy loaded,
    // but these need to be available right away for the useAuthStatusToast composable
    'alert-border-primary',
    'alert-border-emerald',
    'alert-border-amber',
    'alert-border-red',
    'alert-border-indigo',
    'alert-border-error',
    '[alert~="border-primary"]',
    '[alert~="border-emerald"]',
    '[alert~="border-amber"]',
    '[alert~="border-red"]',
    '[alert~="border-indigo"]',
    '[alert~="border-error"]',
    // Badge colour variants bound dynamically (e.g. FLAG_META / ACTION_TYPE_META in
    // app/utils/inventory/actionLog.ts, ROOM_TYPE_BADGE_STYLES in app/utils/inventory/room.ts).
    // NBadge (@una-ui) applies the variant as a `badge="solid-<color>"` ATTRIBUTE, not a class,
    // so it is styled via attributify (`[badge~="solid-<color>"]`). Safelisting the class form
    // `badge-solid-<color>` generates `.badge-solid-<color>`, which never matches the element —
    // the attributify form below is required for colours that only appear in .ts maps.
    '[badge~="solid-emerald"]',
    '[badge~="solid-amber"]',
    '[badge~="solid-red"]',
    '[badge~="solid-indigo"]',
    '[badge~="solid-success"]',
    '[badge~="solid-error"]',
    '[badge~="solid-primary"]',
    '[badge~="solid-yellow"]',
    '[badge~="solid-gray"]',
    // Bound through STATUS_BADGE (InventoryContainerCapacityCard) and UserAdminExpandedPanel.
    '[badge~="soft-warning"]',
    '[badge~="soft-error"]',
    // Button variants bound dynamically (`:btn` in TaskChoice and TaskActivationCheckStep).
    '[btn~="solid-primary"]',
    '[btn~="solid-success"]',
    '[btn~="solid-yellow"]',
    '[btn~="soft-primary"]',
    '[btn~="outline-gray"]',
    'bg-base',
    'border-l-primary-700',
    // Toast icons - need to be available immediately for composables.
    // Keep dynamic i-lucide-* names from utility maps/functions in this safelist,
    // or UnoCSS may miss them during extraction.
    // Quicklink icons (quicklinkIconSchema in schemas/dashboard.ts)
    'i-lucide-link',
    'i-lucide-star',
    'i-lucide-search',
    'i-lucide-folder',
    'i-lucide-book-open',
    'i-lucide-file-text',
    'i-lucide-table',
    'i-lucide-calendar',
    'i-lucide-message-square',
    'i-lucide-flask-conical',
    'i-lucide-test-tubes',
    'i-lucide-dna',
    'i-lucide-microscope',
    'i-lucide-package',
    'i-lucide-refrigerator',
    'i-lucide-align-left',
    'i-lucide-thermometer-snowflake',
    'i-lucide-cog',
    'i-lucide-circuit-board',
    'i-lucide-hash',
    'i-lucide-tags',
    'i-lucide-layout-template',
    'i-lucide-thermometer',
    'i-lucide-scan-barcode',
    'i-lucide-calendar-plus',
    'i-lucide-calendar-check',
    'i-lucide-sticky-note',
    'i-lucide-arrow-down-to-line',
    'i-lucide-bed-single',
    'i-lucide-book-open',
    'i-lucide-box',
    'i-lucide-briefcase',
    'i-lucide-building-2',
    'i-lucide-ban',
    'i-lucide-clock-alert',
    'i-lucide-cloud-off',
    'i-lucide-calendar-off',
    'i-lucide-calendar-range',
    'i-lucide-calendar',
    'i-lucide-check-circle',
    'i-lucide-circle-check',
    'i-lucide-circle-x',
    'i-lucide-cpu',
    'i-lucide-cuboid',
    'i-lucide-dna',
    'i-lucide-door-open',
    'i-lucide-file-badge',
    'i-lucide-file-text',
    'i-lucide-flask-conical',
    'i-lucide-folder',
    'i-lucide-info',
    'i-lucide-key-round',
    'i-lucide-layers',
    'i-lucide-layout-grid',
    'i-lucide-life-buoy',
    'i-lucide-loader',
    'i-lucide-list-ordered',
    'i-lucide-list',
    'i-lucide-message-square',
    'i-lucide-microscope',
    'i-lucide-package-check',
    'i-lucide-package',
    'i-lucide-package-2',
    'i-lucide-paper-bag',
    'i-lucide-pen-tool',
    'i-lucide-pipette',
    'i-lucide-plus',
    'i-lucide-proportions',
    'i-lucide-search',
    'i-lucide-refrigerator',
    'i-lucide-shapes',
    'i-lucide-shelving-unit',
    'i-lucide-shopping-basket',
    'i-lucide-shopping-cart',
    'i-lucide-square-library',
    'i-lucide-table',
    'i-lucide-triangle-alert',
    'i-lucide-truck',
    'i-lucide-user',
    // Administrative task icons (ADMIN_TASKS in app/utils/dashboard/adminTasks.ts)
    'i-lucide-user-check',
    // Inventory action-log dynamic icons (ACTION_TYPE_META / FLAG_META in app/utils/inventory/actionLog.ts)
    'i-lucide-activity',
    'i-lucide-bookmark',
    'i-lucide-bookmark-x',
    'i-lucide-calendar-x',
    'i-lucide-circle-plus',
    'i-lucide-flag',
    'i-lucide-flag-off',
    'i-lucide-map-pin',
    'i-lucide-map-pin-off',
    'i-lucide-move',
    'i-lucide-package-open',
    'i-lucide-pencil',
    'i-lucide-search-x',
    'i-lucide-send',
    'i-lucide-trash-2',
    // Inventory item-type dynamic icons (ITEM_TYPE_ICONS in app/utils/inventory/item.ts)
    'i-lucide-align-justify',
    'i-lucide-cassette-tape',
    'i-lucide-cone',
    'i-lucide-cooking-pot',
    'i-lucide-disc',
    'i-lucide-filter',
    'i-lucide-flask-round',
    'i-lucide-grid-3x3',
    'i-lucide-milk',
    'i-lucide-pen-line',
    'i-lucide-rectangle-vertical',
    'i-lucide-scan-line',
    'i-lucide-test-tube',
    'i-lucide-test-tube-diagonal',
    'i-lucide-test-tubes',
    // Inventory container status icons (CONTAINER_STATUS_META in app/utils/inventory/container.ts)
    'i-lucide-circle-help',
    'i-lucide-play',
    // Entity kind icons (ENTITY_KIND_ICONS in app/utils/inventory/entity.ts)
    'i-lucide-clipboard-list',
    // Task and step state icons (app/utils/tasks/meta.ts)
    'i-lucide-circle-dot',
    'i-lucide-skip-forward',
    'i-lucide-lock',
    'i-lucide-circle-dashed',
    // Task panel and option icons (app/utils/tasks/panels.ts, options.ts)
    'i-lucide-flame',
    'i-lucide-calendar-clock',
    'i-lucide-inbox',
    'i-lucide-circle',
    'i-lucide-globe',
    'i-lucide-list-check',
    // NProgress colour variants bound dynamically in InventoryContainerCapacityBars.vue
    // (the `progress` prop maps to a `progress-<color>` shortcut UnoCSS can't extract from a binding)
    'progress-success',
    'progress-error',
    'progress-yellow',
    'progress-gray'
  ],

  /*
   * Una UI Shortcuts Customization
   *
   * Shortcuts allow you to create reusable utility combinations or override
   * the default Una UI components styling.
   *
   * Two types of shortcuts:
   * 1. Static: Simple string mappings (object format)
   * 2. Dynamic: RegExp patterns with functions that return styles
   *
   * @see https://github.com/una-ui/una-ui/tree/main/packages/preset/src/_shortcuts
   * @see https://unocss.dev/config/shortcuts
   */
  shortcuts: [
    /*
     * Static Shortcuts
     *
     * Use these to create new utility combinations or override existing ones.
     *
     * @example
     * 'btn-custom': 'py-2 px-4 bg-blue-500 text-white rounded hover:bg-blue-600',
     * 'card': 'p-4 border rounded-lg shadow bg-white dark:bg-gray-800'
     */
    {
      // NCard titles and descriptions in the size of CardHeading, which is used where a title has an icon
      'card-title': 'text-xl font-semibold leading-tight',
      'card-description': 'text-[15px] text-muted'
    }

    /*
     * Dynamic Shortcuts
     *
     * Create pattern-based utilities with variants using RegExp.
     *
     * @example
     * [/^gradient-(\w+)$/, ([, color]) => `bg-gradient-to-r from-${color}-500 to-${color}-700`],
     * [/^shadow-(\w+)$/, ([, size]) => size === 'sm' ? 'shadow-sm' : size === 'lg' ? 'shadow-lg' : 'shadow']
     */
  ]
})
