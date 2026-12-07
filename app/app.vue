<script setup lang="ts">
const { user, logout } = useSession()
const links = computed(() => {
  switch (user.value?.role) {
    case 'supplier': return [{ to: '/supplier', label: 'My prices' }]
    case 'item_manager': return [{ to: '/review', label: 'Review' }, { to: '/exports', label: 'Export for SAP' }, { to: '/procurement', label: 'Product costs' }, { to: '/imports', label: 'Import' }]
    case 'procurement': return [{ to: '/procurement', label: 'Product costs' }]
    case 'admin': return [{ to: '/admin', label: 'Accounts' }, { to: '/admin/audit', label: 'Audit trail' }, { to: '/imports', label: 'Import' }]
    default: return []
  }
})
const initials = computed(() => (user.value?.display_name ?? '')
  .replace(/^Demo (user, )?/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join(''))
</script>

<template>
  <div>
    <a class="skip" href="#main">Skip to content</a>
    <header class="top">
      <div class="bar">
        <span class="brand">
          <BrandMark />
          <span>Supplier prices<small>Price change explainer</small></span>
        </span>
        <nav v-if="user" aria-label="Main">
          <NuxtLink v-for="l in links" :key="l.to" :to="l.to">{{ l.label }}</NuxtLink>
        </nav>
        <div v-if="user" class="user-chip">
          <span class="avatar" aria-hidden="true">{{ initials }}</span>
          <span class="user-meta">
            <strong>{{ user.display_name }}</strong>
            <span>{{ ROLE_LABEL[user.role] }}<template v-if="user.vendor_name"> · {{ user.vendor_name }}</template></span>
          </span>
          <button type="button" @click="logout">Sign out</button>
        </div>
      </div>
    </header>
    <main id="main" tabindex="-1">
      <NuxtPage />
    </main>
  </div>
</template>
