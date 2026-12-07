<script setup lang="ts">
useHead({ title: 'Product costs · Supplier prices' })
interface Row { product_id: string, description: string, last_year: string | null, today: string, on_date: string, change: string, change_pct: string | null, changed_items: number, pending: number }
const route = useRoute()
const date = ref(typeof route.query.date === 'string' ? route.query.date : '')
const { data, error } = await useFetch<{ date: string, default_date: string, products: Row[] }>('/api/products', { query: computed(() => (date.value ? { date: date.value } : {})) })
watch(date, d => navigateTo({ query: d ? { date: d } : {} }, { replace: true }))
</script>

<template>
  <div>
    <h1>Product costs</h1>
    <div class="card row">
      <label for="date" style="margin: 0">Cost on</label>
      <input id="date" v-model="date" type="date" style="width: auto" :placeholder="data?.default_date">
      <button v-if="date" type="button" @click="date = ''">Back to SAP's costing date</button>
      <span class="hint">“Today” is SAP's costed BOM ({{ day(data?.default_date) }}). Approved supplier prices that apply by the chosen date are added.</span>
    </div>
    <div v-if="error" class="notice bad" role="alert">{{ problemOf(error).message }}</div>
    <div v-if="data" class="table-wrap">
      <table>
        <caption class="sr-only">Material cost per product: last year, today and on {{ day(data.date) }}</caption>
        <thead>
          <tr><th>Product</th><th class="num">Last year</th><th class="num">Today (SAP)</th><th class="num">On {{ day(data.date) }}</th><th class="num">Change</th><th>Notes</th></tr>
        </thead>
        <tbody>
          <tr v-for="p in data.products" :key="p.product_id">
            <td><NuxtLink :to="{ path: `/procurement/${p.product_id}`, query: date ? { date } : {} }">{{ p.description }}</NuxtLink> <span class="hint">{{ p.product_id }}</span></td>
            <td class="num">{{ money(p.last_year) }}</td>
            <td class="num">{{ money(p.today) }}</td>
            <td class="num">{{ money(p.on_date) }}</td>
            <td class="num">{{ p.change === '0.0000' ? '—' : `${money(p.change)} (${pct(p.change_pct, 2)})` }}</td>
            <td>
              <span v-if="p.changed_items">{{ p.changed_items }} item(s) changed</span>
              <span v-if="p.pending" class="badge pending" style="margin-left: .3rem">{{ p.pending }} waiting</span>
            </td>
          </tr>
        </tbody>
      </table>
      <p class="hint">All amounts in MYR per product.</p>
    </div>
  </div>
</template>
