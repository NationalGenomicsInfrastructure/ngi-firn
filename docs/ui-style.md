# UI style guide

The visual language of Firn, first applied to the inventory search, the project list and the room list. New and reworked pages should follow it; older pages are migrated gradually (see [Migration](#migration)).

For general UI mechanics (slots, Una pitfalls) see [ui.md](ui.md).

## Principles

1. **One blue, used sparingly.** `primary-700` (`primary-500` in dark mode) marks *structure and state*: the left edge of a card, active filter chips, the main action, project numbers, links to entities. Everything else is white, slate gray and `bg-muted/40`.
2. **Alkatra is the playful accent, not the body.** The display font (`font-display`) is for page titles (`PageTitle`) and section headings (`PageSectionHeading`, variants `section` and `anchor`). Names, labels, data and buttons use the regular font. Project and entity names are regular weight 600 in blue, never display font.
3. **Quiet by default.** No heavy filled cards. Surfaces are white with a hairline border (`border-base`) and a small shadow; secondary information is muted (`text-muted`), small and uppercase only when it is a *caption*.
4. **The left edge is the signature.** Anything that represents a result or a filter area carries the accent edge (same cue as the expanded rows of the project table).
5. **Colour must not be the only signal.** Open/closed, active/inactive always come with text or an icon. Open is blue, closed is gray; do not introduce further hues for state.
6. **Layout stability.** Controls that appear and disappear (e.g. "Clear filters") are rendered in place and hidden with `invisible`, never added to or removed from the flow, so the surrounding bar does not jump.

## Building blocks

| Need | Use | Where |
| --- | --- | --- |
| Search or filter area above a list | `<FilterBar>` | `app/components/filter/FilterBar.vue` |
| Caption for a filter group or a form field | `<FilterLabel>` or `UI_LABEL_STYLE` | `app/components/filter/FilterLabel.vue`, `app/utils/ui.ts` |
| Introduce a list/table ("Results") | `<PageSectionHeading title="…" meta="12 matches">` | `app/components/page/PageSectionHeading.vue` |
| Separate categories on a calm page ("Inventory pages") | `<PageSectionHeading variant="section">`, optional `icon` and `#badge` | same |
| Head a block on a busy page ("Items in this container") | `<PageSectionHeading variant="anchor" icon="…" :count>` | same |
| Title of a card or filter surface | `<CardHeading title icon description>` | `app/components/card/CardHeading.vue` |
| Header of a drawer | `<DrawerHeading title icon description>`; controls that belong to the header go in its default slot | `app/components/drawer/DrawerHeading.vue` |
| Header of a dialog | `<DialogHeading title icon description>` in `NDialog`'s `#header` slot, not the `title`/`description` props | `app/components/dialog/DialogHeading.vue` |
| Group of fields inside a form or drawer | `<FormSectionHeading title icon separator>` (small `CardHeading`), never a hand-built icon + `h4` row | `app/components/form/FormSectionHeading.vue` |
| Card title without an icon | plain `NCard title description`; `uno.config.ts` gives both the `CardHeading` sizes | `uno.config.ts` shortcuts |
| Header and frame of any table | `UI_TABLE_HEAD`, `UI_TABLE_FRAME` | `app/utils/ui.ts` |
| Something waiting for an administrator, shown on the landing page | a `defineAdminTask` entry in `ADMIN_TASKS` (no actions on the landing page) | `app/utils/dashboard/adminTasks.ts` |
| Cards of differing heights in two columns (landing page) | `<DashboardMasonry>` + `<DashboardMasonryItem>` | `app/components/dashboard/` |
| Titled, framed dashboard widget | `<DashboardWidgetFrame title icon count>` | `app/components/dashboard/DashboardWidgetFrame.vue` |
| Frame of an expanded table row, captioned fact columns | `<TableExpandedPanel>`, `<TableFactGroups>` + `UI_TABLE_EXPANDABLE_BODY` | `app/components/table/` |
| Expanded row of the item table (panel follows what is filled in) | `<InventoryItemExpandedPanel>` | `app/components/inventory/InventoryItemExpandedPanel.vue` |
| Expanded row of the container table (occupancy first) | `<InventoryContainerExpandedPanel>` | `app/components/inventory/InventoryContainerExpandedPanel.vue` |
| One line of secondary facts; linked projects | `<TableFactLine>`, `<ProjectLinkChips>` | `app/components/table/`, `app/components/project/` |
| Expanded row of the equipment table (bars per category, hardware) | `<InventoryEquipmentExpandedPanel>` | `app/components/inventory/InventoryEquipmentExpandedPanel.vue` |
| Action log of a container or item | `<TableActionLog kind>` with `InventoryActionLogPanel` | `app/components/table/TableActionLog.vue` |
| Expanded row of the sample table (QC tiles, timeline) | `<ProjectSampleExpandedPanel>` | `app/components/project/ProjectSampleExpandedPanel.vue` |
| Expanded row of the user tables (facts in a line, actions beside) | `<UserAdminExpandedPanel>` | `app/components/user/UserAdminExpandedPanel.vue` |
| Expanded row of the project table | `<ProjectExpandedPanel>` | `app/components/project/ProjectExpandedPanel.vue` |
| Surface of a detail page (head with icon, title, badges; facts in columns). First panel `edge="primary"`, every further one `edge="gray"` | `<CardPanel>` | `app/components/card/CardPanel.vue`, see `ProjectOverview` |
| Top panel of an inventory details page (head, sections of fields at reading size, description) and the gray project panel below it | `<InventoryDetailPanel :sections>` with `DetailSection`, `<InventoryDetailProjects>`; one value with icon and caption: `<CardField>` | `app/components/inventory/`, `app/utils/inventory/detailFields.ts`, `app/components/card/CardField.vue`, see `items/[slug]/details.vue` |
| Dated points on a vertical rail (key dates, timeline) | `<TimelineVertical :points>` with `TimelinePoint` | `app/components/timeline/`, `app/utils/timeline.ts` |
| Card without header that carries the accent edge | `<CardAccent>` (`edge="sm"` for small cards in a grid) | `app/components/card/CardAccent.vue` |
| Project numbers (`P.Name_45_11` → 45, 11) | `<ProjectNumberCircles :project-name>` | `app/components/project/ProjectNumberCircles.vue` |
| Single clickable result | follow `InventorySearchHitCard` | `app/components/inventory/search/SearchHitCard.vue` |
| Actions on what a detail page shows | `<PageToolbar label="…">` under the page title and above the tabs: likely next step in `#lead` (solid), everyday actions in the default slot, closing or removing ones in `#end` (`soft-error`) | `app/components/page/PageToolbar.vue`, see `TaskToolbar`, `InventoryItemToolbar`, `InventoryContainerToolbar`, `InventoryEquipmentToolbar` |
| Confirm before a consequential action | `<DialogConfirmAction :action>` | `app/components/dialog/DialogConfirmAction.vue` |
| Step content of a form stepper (constant width across steps) | `<div :class="UI_STEPPER_CONTENT">` inside `#content` | `app/utils/ui.ts`, see `StepperTaskCreate` |
| Raw class strings | `UI_LABEL_STYLE`, `UI_ACCENT_EDGE`, `UI_NEUTRAL_EDGE`, `UI_ACCENT_TOP`, `UI_HEAD_WASH`, `UI_ACCENT_EDGE_SM`, `UI_STEPPER_CONTENT`, `UI_TABLE_HEAD`, `UI_TABLE_FRAME` | `app/utils/ui.ts` (auto-imported) |

### FilterBar

One raised surface with the accent edge and a focus ring around the whole surface. Two flavours:

```vue
<!-- Search-first: big borderless input on top, chips in the tinted strip -->
<FilterBar label="Search filters">
  <template #primary>
    <NInput input="~" size="lg" leading="i-lucide-search" … />
  </template>
  <!-- chips, selects … -->
</FilterBar>

<!-- Form-style: header from `CardHeading`, fields in the tinted strip -->
<FilterBar title="Filter rooms" :description="`Showing ${n} of ${total} rooms`" icon="i-lucide-filter">
  <template #actions><NButton btn="link-primary" size="xs" label="Clear filters" /></template>
  <!-- NFormField + NSelect … -->
</FilterBar>
```

- Form-style with a main choice: `#body` is a white area between the header and the tinted strip. Use it for the choice that shapes the rest of the form, and put the fields that follow in the strip. Without default-slot content the strip is left out.
  - Option cards (`FormFieldOptionCards`) in `#body` for a choice that needs explaining, e.g. the container and equipment add pages (`CONTAINER_PARENT_OPTIONS`, `ROOM_CHOICE_OPTIONS` in `app/utils/inventory/location.ts`).
  - A sentence of inline pills in `#body` for criteria the user knows before the place, e.g. `FormInventoryItemLocationBar` ("I want to store [3] of type [Plate] at [−80 °C]"). The pill classes are a constant inside that component; a mode switch goes in `#actions` as a `FormFieldSegmentedControl`.
- Toggle chips: `size="xs"`, `class="rounded-full"`, `btn="solid-primary"` when active and `btn="outline-gray"` otherwise, plus `:aria-pressed`.
- Form fields: `NFormField` with `:una="{ formLabel: UI_LABEL_STYLE }"`.
- The submit button of a form is `btn="solid-primary"`; "clear" actions are `btn="link-primary"`.

### Result cards

- Whole card is one `NuxtLink` (one interactive target, no extra "Open" button).
- Icon tile (`bg-primary-50 text-primary-700`) + muted uppercase caption (kind · subtype) + headline + badges + a quiet `<dl>` for identifiers, barcode and location.
- Group cards (`SearchProjectGroupCard`) use `CardAccent`; the hits inside are plain bordered cards.

## Do and don't

```vue
<!-- Do: label via the shared constant -->
<NFormField :una="{ formLabel: UI_LABEL_STYLE }" />

<!-- Don't: re-typing the class string, or the old low-contrast variant -->
<NFormField :una="{ formLabel: 'text-xs uppercase tracking-wide text-primary-400 dark:text-primary-600 font-medium' }" />
```

- **Do** use `CardAccent` for a card without header. **Don't** put `border-l-8` on a bare `NCard`: Una removes the content's top padding when it expects a header, so the content sticks to the top edge.
- **Do** write the classes of a new look inside a `.vue` file (template or `<script setup>`). UnoCSS scans `.vue` files and `app/utils/ui.ts` (through its `@unocss-include` comment): classes that exist only in another `.ts` file are never generated unless they are in the `safelist`, and the control silently renders unstyled.
- **Don't** compute Una variants (`avatar`, `badge`, `btn`) in script only: they are attributes that UnoCSS generates from literal uses, so a computed-only value renders unstyled.
- **Do** keep dynamic colour classes out of the markup. Variants built from variables (`bg-${color}-100`) are not found by UnoCSS; use fixed classes or add them to the `safelist` in `uno.config.ts`.
- **Don't** wrap the filter bar in another card or give it its own background.
- **Don't** use `NSeparator` with a label for headings; use `PageSectionHeading`. It is the only heading component and has no margins of its own: pass `class="mt-8 mb-4"`, adjusted only where the surrounding layout already spaces it.

## Migration

Gradual, in reviewable batches:

1. Replace the old caption/label class string (`text-xs uppercase tracking-wide text-primary-400 …`, about 46 files, many as a local `FORM_LABEL_STYLE` constant) with `UI_LABEL_STYLE`. Where the background is gray the old guidance was `text-primary-700`; the new muted style works on both.
2. Pages and cards that use `soft-gray`/`soft-primary` `NCard`s: switch to `FilterBar` (if they hold filters) or `CardAccent`/plain `outline-gray`.
3. Remaining list and detail pages: `PageSectionHeading`, `ProjectNumberCircles` where project names appear.
4. Check dark mode and phone width for each migrated page.

Already migrated: the project detail page (`/projects/details/[projectid]`), `/inventory/search`, `/projects`, `/inventory/rooms` (filter bars), `CardRoom`, the search result components.
