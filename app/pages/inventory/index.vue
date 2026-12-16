<script setup lang="ts">
definePageMeta({
  layout: 'private'
})
</script>

<template>
  <main class="mx-auto max-w-6xl px-4 py-8 lg:px-8 sm:px-6">
    <PageTitle
      title="Storage Inventory"
      description="Manage rooms and storage equipment."
    />

    <CardInventorySummary />

    <div class="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
      <PageSectionHeading
        title="Inventory pages"
        variant="section"
        class="my-6 col-span-1 sm:col-span-2"
      />

      <NCard card="outline-gray">
        <template #header>
          <CardHeading
            title="Manage Rooms"
            icon="i-lucide-building-2"
            description="Rooms are the top-level physical storage locations. Each storage equipment must be assigned to a room."
            as="h3"
          />
        </template>
        <div class="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2">
          <NButton
            label="List rooms"
            btn="soft-primary hover:outline-primary"
            leading="i-lucide-building-2"
            to="/inventory/rooms"
          />
          <TaskPlanningLock
            v-slot="{ locked }"
            fill
          >
            <NButton
              label="Register room"
              btn="soft-primary hover:outline-primary"
              leading="i-lucide-house-plus"
              :to="locked ? undefined : '/inventory/rooms/add'"
              :disabled="locked"
            />
          </TaskPlanningLock>
        </div>
      </NCard>

      <NCard card="outline-gray">
        <template #header>
          <CardHeading
            title="Handle equipment"
            icon="i-lucide-shelving-unit"
            description="Fridges, freezers, cabinets and such are storage equipment. Storage equipment can hold both, containers and items."
            as="h3"
          />
        </template>
        <div class="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2">
          <NButton
            label="Open equipment"
            btn="soft-primary hover:outline-primary"
            leading="i-lucide-shelving-unit"
            to="/inventory/equipment"
          />
          <TaskPlanningLock
            v-slot="{ locked }"
            fill
          >
            <NButton
              label="Create equipment"
              btn="soft-primary hover:outline-primary"
              leading="i-lucide-between-horizontal-end"
              :to="locked ? undefined : '/inventory/equipment/add'"
              :disabled="locked"
            />
          </TaskPlanningLock>
        </div>
      </NCard>

      <NCard card="outline-gray">
        <template #header>
          <CardHeading
            title="Track containers"
            icon="i-lucide-package"
            description="See a list of all registered containers. Containers are physical storage units that can hold items or other containers, while giving structure to our storage equipment and helping to organize the inventory."
            as="h3"
          />
        </template>
        <div class="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2">
          <NButton
            label="Browse containers"
            btn="soft-primary hover:outline-primary"
            leading="i-lucide-package-search"
            to="/inventory/containers"
          />
          <NButton
            label="Create container"
            btn="soft-primary hover:outline-primary"
            leading="i-lucide-package-plus"
            to="/inventory/containers/add"
          />
        </div>
      </NCard>

      <NCard card="outline-gray">
        <template #header>
          <CardHeading
            title="Trace items"
            icon="i-lucide-test-tube"
            description="An item is the atomic unit of our inventory. It comprises objects such as single tubes, vials or plates. Within reason, an item cannot be physically divided into smaller units."
            as="h3"
          />
        </template>
        <div class="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2">
          <NButton
            label="Locate items"
            btn="soft-primary hover:outline-primary"
            leading="i-lucide-test-tubes"
            to="/inventory/items"
          />
          <NButton
            label="Initialize item"
            btn="soft-primary hover:outline-primary"
            leading="i-lucide-picture-in-picture"
            to="/inventory/items/add"
          />
        </div>
      </NCard>

      <PageSectionHeading
        title="Barcode handling"
        variant="section"
        class="my-6 col-span-1 sm:col-span-2"
      />

      <NCard card="outline-gray">
        <template #header>
          <CardHeading
            title="Print action barcodes"
            icon="i-lucide-scan-barcode"
            description="Action codes let you control the actions applied to scanned entities — dispose, reserve, locate and more."
            as="h3"
          />
        </template>
        <div class="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2">
          <NButton
            label="Action barcodes"
            btn="soft-primary hover:outline-primary"
            leading="i-lucide-scan-barcode"
            to="/inventory/barcodes/actions"
          />
        </div>
      </NCard>

      <NCard card="outline-gray">
        <template #header>
          <CardHeading
            title="Barcode scanner"
            icon="i-lucide-scan-line"
            description="Scan their barcodes to quickly access information about inventory items and perform actions in the lab."
            as="h3"
          />
        </template>
        <div class="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2">
          <NButton
            label="Open scanner"
            btn="soft-primary hover:outline-primary"
            leading="i-lucide-scan-barcode"
            to="/scan"
          />
          <NButton
            label="Register items"
            btn="soft-primary hover:outline-primary"
            leading="i-lucide-copy-check"
            to="/register"
          />
        </div>
      </NCard>
    </div>
  </main>
</template>
