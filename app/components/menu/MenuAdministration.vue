<script setup lang="ts">
const data = {
  menuItems: [
    {
      title: 'Users',
      url: '#',
      icon: 'i-lucide-users',
      items: [
        {
          title: 'User overview',
          url: '/administration/users'
        },
        {
          title: 'Add User',
          url: '/administration/users/add'
        }
      ]
    },
    {
      title: 'Search',
      url: '#',
      icon: 'i-lucide-search',
      items: [
        {
          title: 'Search maintenance',
          url: '/administration/search'
        }
      ]
    }
  ]
}
</script>

<template>
  <NavigationGroups
    title="Manage Firn"
    :items="data.menuItems"
  />
</template>
