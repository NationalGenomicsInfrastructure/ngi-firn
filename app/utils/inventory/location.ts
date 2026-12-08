import type { ContainerParentKindType } from '~~/schemas/inventory/container'
import type { SegmentedOption } from '~/components/form/FormFieldSegmentedControl.vue'
import type { TaskOption } from '~/utils/tasks/options'

/*
 * Choices of the bars above the add pages: where the new object goes. Option cards explain a choice;
 * the segmented options switch the way the item page asks.
 */
export type ItemLocationMode = 'find' | 'choose'

export const ITEM_LOCATION_MODE_OPTIONS: SegmentedOption<ItemLocationMode>[] = [
  { value: 'find', label: 'Find a place for me', icon: 'i-lucide-search' },
  { value: 'choose', label: 'I know the place', icon: 'i-lucide-map-pin' }
]

export const ITEM_PARENT_KIND_OPTIONS: SegmentedOption<'equipment' | 'container'>[] = [
  { value: 'equipment', label: 'storage equipment' },
  { value: 'container', label: 'a container' }
]

export const CONTAINER_PARENT_OPTIONS: TaskOption<ContainerParentKindType>[] = [
  { value: 'equipment', label: 'Storage equipment', description: 'Freezers, fridges and incubators that hold containers directly.', icon: 'i-lucide-refrigerator', tone: 'primary' },
  { value: 'container', label: 'Another container', description: 'Racks and boxes that hold containers in slots.', icon: 'i-lucide-package', tone: 'primary' }
]

export type RoomChoice = 'existing' | 'new'

export const ROOM_CHOICE_OPTIONS: TaskOption<RoomChoice>[] = [
  { value: 'existing', label: 'A room that exists', description: 'Add the equipment to a room that is already registered.', icon: 'i-lucide-building-2', tone: 'primary' },
  { value: 'new', label: 'A new room', description: 'Create the room first, then add the equipment to it.', icon: 'i-lucide-plus', tone: 'primary' }
]
