<script setup lang="ts">
import type { OrderDetails } from '~~/types/projects'
import { formatDate } from '~/utils/dates/formatting'

const props = defineProps<{
  orderDetails?: OrderDetails
}>()

const orderFields = computed(() => {
  if (!props.orderDetails?.fields) return []
  return Object.entries(props.orderDetails.fields)
    .filter(([_, value]) => value != null && String(value).trim() !== '')
    .map(([key, value]) => ({
      label: key.replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase()),
      value: String(value)
    }))
})

const groups = computed(() => [
  {
    title: 'Owner',
    facts: [
      { label: 'Name', value: props.orderDetails?.owner?.name },
      { label: 'Email', value: props.orderDetails?.owner?.email },
      { label: 'Affiliation', value: props.orderDetails?.owner?.affiliation }
    ]
  },
  {
    title: 'Dates',
    facts: [
      { label: 'Created', value: formatDate(props.orderDetails?.created) },
      { label: 'Modified', value: formatDate(props.orderDetails?.modified) }
    ]
  }
])
</script>

<template>
  <NAlert
    v-if="!orderDetails"
    alert="border-gray"
    title="No order details"
    description="Order details are not available for this project."
    icon="i-lucide-info"
  />
  <div v-else>
    <CardPanel
      :title="orderDetails.title ?? 'Order'"
      :subtitle="orderDetails.site"
    >
      <template #icon>
        <span
          class="flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-primary-50 text-primary-700 dark:bg-primary-900 dark:text-primary-200"
          aria-hidden="true"
        >
          <NIcon
            name="i-lucide-shopping-cart"
            class="text-2xl"
          />
        </span>
      </template>
      <template
        v-if="orderDetails.identifier"
        #aside
      >
        <NBadge
          badge="outline"
          :label="orderDetails.identifier"
        />
      </template>

      <TableFactGroups :groups="groups" />
    </CardPanel>

    <template v-if="orderFields.length">
      <PageSectionHeading
        title="Order fields"
        :meta="`${orderFields.length} fields`"
        class="mb-3 mt-8"
      />
      <CardPanel edge="gray">
        <dl class="grid grid-cols-1 gap-x-10 lg:grid-cols-2">
          <div
            v-for="field in orderFields"
            :key="field.label"
            class="flex justify-between gap-3 border-b border-gray-100 py-2 dark:border-gray-800"
          >
            <dt class="text-muted">
              {{ field.label }}
            </dt>
            <dd class="text-right font-medium">
              {{ field.value }}
            </dd>
          </div>
        </dl>
      </CardPanel>
    </template>
  </div>
</template>
