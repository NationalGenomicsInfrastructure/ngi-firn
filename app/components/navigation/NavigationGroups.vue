<script setup lang="ts">
defineProps<{
  title: string
  items: {
    title: string
    url: string
    icon?: string
    isActive?: boolean
    items?: {
      title: string
      url: string
      badge?: 'new' | 'hot' | 'beta' | 'deprecated'
      /* Leads to a page whose action cannot be part of a task. */
      notPlannable?: boolean
    }[]
  }[]
}>()
</script>

<template>
  <NSidebarGroup>
    <NSidebarGroupLabel><span class="text-primary-700 dark:text-primary-400 font-semibold">{{ title }}</span></NSidebarGroupLabel>
    <NSidebarMenu>
      <NCollapsible
        v-for="item in items"
        :key="item.title"
        as-child
        :default-open="item.isActive"
        class="group/collapsible"
      >
        <NSidebarMenuItem>
          <NCollapsibleTrigger as-child>
            <NSidebarMenuButton
              :tooltip="item.title"
              btn="hover:outline-primary"
            >
              <NIcon
                v-if="item.icon"
                :name="item.icon"
              />
              <span>{{ item.title }}</span>
              <NIcon
                name="i-lucide-chevron-right"
                class="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90"
              />
            </NSidebarMenuButton>
          </NCollapsibleTrigger>
          <NCollapsibleContent>
            <NSidebarMenuSub>
              <NSidebarMenuSubItem
                v-for="subItem in item.items"
                :key="subItem.title"
              >
                <TaskPlanningLock
                  v-slot="{ locked }"
                  :when="subItem.notPlannable ?? false"
                  fill
                >
                  <NSidebarMenuSubButton as-child>
                    <NLink
                      :to="subItem.url"
                      :class="{ 'pointer-events-none opacity-50': locked }"
                      :tabindex="locked ? -1 : undefined"
                      :aria-disabled="locked || undefined"
                    >
                      <span>{{ subItem.title }}</span>
                      <NBadge
                        v-if="subItem.badge"
                        size="10px"
                        :badge="subItem.badge === 'new' ? 'solid-lime' : subItem.badge === 'hot' ? 'solid-orange' : subItem.badge === 'beta' ? 'solid-blue' : 'solid-red'"
                        class="ml-auto capitalize"
                      >
                        {{ subItem.badge }}
                      </NBadge>
                    </NLink>
                  </NSidebarMenuSubButton>
                </TaskPlanningLock>
              </NSidebarMenuSubItem>
            </NSidebarMenuSub>
          </NCollapsibleContent>
        </NSidebarMenuItem>
      </NCollapsible>
    </NSidebarMenu>
  </NSidebarGroup>
</template>
