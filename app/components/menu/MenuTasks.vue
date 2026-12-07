<script setup lang="ts">
const data = {
  menuItems: [
    {
      title: 'Lab tasks',
      url: '#',
      icon: 'i-lucide-clipboard-list',
      isActive: true,
      items: [
        {
          title: 'Archive',
          url: '/tasks/archive'
        },
        {
          title: 'Create',
          url: '/tasks/create'
        },
        {
          title: 'Unclaimed',
          url: '/tasks/unclaimed'
        },
        {
          title: 'Yours',
          url: '/tasks'
        }
      ]
    }
  ]
}
</script>

<template>
  <NavigationGroups
    title="Pages"
    :items="data.menuItems"
  />
</template>
