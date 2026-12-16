<script setup lang="ts">
const data = {
  menuItems: [
    {
      title: 'Search',
      url: '#',
      icon: 'i-lucide-search',
      isActive: true,
      items: [
        {
          title: 'Inventory search',
          url: '/inventory/search'
        }
      ]
    },
    {
      title: 'Rooms',
      url: '#',
      icon: 'i-lucide-building-2',
      isActive: true,
      items: [
        {
          title: 'Overview',
          url: '/inventory/rooms'
        },
        {
          title: 'Add room',
          url: '/inventory/rooms/add',
          notPlannable: true
        }
      ]
    },
    {
      title: 'Equipment',
      url: '#',
      icon: 'i-lucide-refrigerator',
      isActive: true,
      items: [
        {
          title: 'Overview',
          url: '/inventory/equipment'
        },
        {
          title: 'Add equipment',
          url: '/inventory/equipment/add',
          notPlannable: true
        }
      ]
    },
    {
      title: 'Containers',
      url: '#',
      icon: 'i-lucide-box',
      items: [
        {
          title: 'Overview',
          url: '/inventory/containers'
        },
        {
          title: 'Add container',
          url: '/inventory/containers/add'
        }
      ]
    },
    {
      title: 'Items',
      url: '#',
      icon: 'i-lucide-test-tubes',
      items: [
        {
          title: 'Overview',
          url: '/inventory/items'
        },
        {
          title: 'Add item',
          url: '/inventory/items/add'
        },
        {
          title: 'Incoming items',
          url: '/inventory/items/incoming'
        },
        {
          title: 'Expired items',
          url: '/inventory/items/expired'
        },
        {
          title: 'Lost items',
          url: '/inventory/items/lost'
        }
      ]
    },
    {
      title: 'Barcodes',
      url: '#',
      icon: 'i-lucide-scan-barcode',
      items: [
        {
          title: 'Action cards',
          url: '/inventory/barcodes/actions'
        },
        {
          title: 'Open scanner',
          url: '/scan'
        },
        {
          title: 'Register items',
          url: '/register'
        }
      ]
    }
  ],
  worksets: [
    {
      name: 'P.Ositive_25_01',
      url: '#',
      icon: 'i-lucide-group'
    },
    {
      name: 'P.Ositive_24_01',
      url: '#',
      icon: 'i-lucide-group'
    },
    {
      name: 'N.Egative_25_01',
      url: '#',
      icon: 'i-lucide-group'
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
