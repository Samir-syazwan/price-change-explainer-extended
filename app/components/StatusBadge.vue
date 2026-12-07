<script setup lang="ts">
defineProps<{ status: string }>()
</script>

<template>
  <span class="badge" :class="status">{{ STATUS_LABEL[status] ?? status }}</span>
</template>
