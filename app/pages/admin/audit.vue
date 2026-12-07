<script setup lang="ts">
useHead({ title: 'Audit trail · Supplier prices' })
interface Row { id: number, at: string, actor: string, action: string, entity: string | null, entity_id: string | null, old_value: string | null, new_value: string | null, reason: string | null, request_id: string | null }
const q = ref('')
const action = ref('')
const page = ref(1)
const query = computed(() => ({ q: q.value || undefined, action: action.value || undefined, page: page.value }))
const { data } = await useFetch<{ total: number, page: number, size: number, rows: Row[], actions: string[] }>('/api/admin/audit', { query })
watch([q, action], () => { page.value = 1 })
const pages = computed(() => Math.max(1, Math.ceil((data.value?.total ?? 0) / (data.value?.size ?? 50))))
const short = (v: string | null) => (v && v.length > 160 ? `${v.slice(0, 160)}…` : v)
</script>

<template>
  <div>
    <h1>Audit trail</h1>
    <p class="muted">Every sign-in, price submission, decision, export, import and account change. Records cannot be changed or deleted, not even by this program.</p>
    <div class="card row">
      <label for="q" class="sr-only">Search</label>
      <input id="q" v-model.lazy="q" type="search" placeholder="Search user, record or reason" style="max-width: 320px">
      <label for="action" class="sr-only">Action</label>
      <select id="action" v-model="action" style="max-width: 240px">
        <option value="">All actions</option>
        <option v-for="a in data?.actions" :key="a" :value="a">{{ a }}</option>
      </select>
      <span class="muted">{{ data?.total ?? 0 }} records</span>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>When</th><th>Who</th><th>What</th><th>Record</th><th>Old → new</th><th>Reason</th></tr></thead>
        <tbody>
          <tr v-for="r in data?.rows" :key="r.id">
            <td style="white-space: nowrap">{{ dayTime(r.at) }}</td>
            <td>{{ r.actor }}</td>
            <td>{{ r.action }}</td>
            <td>{{ r.entity }} {{ r.entity_id }}</td>
            <td style="font-family: ui-monospace, monospace; font-size: .8rem; max-width: 380px; word-break: break-word"><span v-if="r.old_value">{{ short(r.old_value) }} → </span>{{ short(r.new_value) }}</td>
            <td>{{ r.reason }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="row" style="margin-top: 1rem">
      <button type="button" :disabled="page <= 1" @click="page--">Newer</button>
      <span>Page {{ page }} of {{ pages }}</span>
      <button type="button" :disabled="page >= pages" @click="page++">Older</button>
    </div>
  </div>
</template>
