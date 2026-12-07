<script setup lang="ts">
useHead({ title: 'Export for SAP · Supplier prices' })
interface Exp { id: number, created_at: string, created_by: string, file_name: string, rows: number, in_sap: number }
const { data, refresh } = await useFetch<{ waiting: number, exports: Exp[] }>('/api/exports')
const message = ref<{ kind: 'ok' | 'bad', text: string } | null>(null)

async function create() {
  message.value = null
  try {
    const r = await $fetch<{ id: number, file_name: string, rows: number }>('/api/exports', { method: 'POST' })
    message.value = { kind: 'ok', text: `Created ${r.file_name} with ${r.rows} prices. Download it and enter the prices in SAP.` }
    await refresh()
  }
  catch (e) {
    message.value = { kind: 'bad', text: problemOf(e).message }
  }
}
</script>

<template>
  <div>
    <h1>Export approved prices for SAP</h1>
    <div class="card">
      <p>This system never writes to SAP. Approved prices are collected in a CSV file; enter them in SAP (ME12, or the info record upload). After the next SAP export is imported, each price is marked “in SAP”.</p>
      <div v-if="message" class="notice" :class="message.kind" role="status" aria-live="polite">{{ message.text }}</div>
      <div class="row">
        <button type="button" class="primary" :disabled="!data?.waiting" @click="create">Create export file</button>
        <span class="muted">{{ data?.waiting ?? 0 }} approved price(s) waiting.</span>
      </div>
    </div>
    <h2>Earlier exports</h2>
    <p v-if="!data?.exports.length" class="muted">None yet.</p>
    <div v-else class="table-wrap">
      <table>
        <thead><tr><th>File</th><th>Created</th><th class="num">Prices</th><th class="num">Seen in SAP</th></tr></thead>
        <tbody>
          <tr v-for="e in data.exports" :key="e.id">
            <td><a :href="`/api/exports/${e.id}`" download>{{ e.file_name }}</a></td>
            <td>{{ dayTime(e.created_at) }} by {{ e.created_by }}</td>
            <td class="num">{{ e.rows }}</td>
            <td class="num">{{ e.in_sap }} / {{ e.rows }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
