<script setup lang="ts">
const route = useRoute()
const id = String(route.params.id)
const date = ref(typeof route.query.date === 'string' ? route.query.date : '')
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any
const { data: c, error } = await useFetch<Any>(`/api/products/${id}`, { query: computed(() => (date.value ? { date: date.value } : {})) })
useHead({ title: () => `${c.value?.description ?? id} · Product costs` })
watch(date, (d) => {
  navigateTo({ query: d ? { date: d } : {} }, { replace: true })
  answer.value = null
})

const answer = ref<Any>(null)
const asking = ref(false)
const askError = ref('')
async function ask() {
  asking.value = true
  askError.value = ''
  try {
    const r = await $fetch<Any>(`/api/products/${id}/explain`, { method: 'POST', body: date.value ? { date: date.value } : {} })
    answer.value = r.answer
  }
  catch (e) {
    askError.value = problemOf(e).message
  }
  finally {
    asking.value = false
  }
}
const EFFECTS: [string, string][] = [['supplier_price', 'Supplier prices'], ['exchange_rate', 'Exchange rates'], ['supplier_mix', 'Supplier mix (SAP)'], ['rounding', 'Rounding']]
</script>

<template>
  <div>
    <p><NuxtLink :to="{ path: '/procurement', query: date ? { date } : {} }">← All products</NuxtLink></p>
    <div v-if="error" class="notice bad" role="alert">{{ problemOf(error).message }}</div>
    <template v-if="c">
      <h1>{{ c.description }} <span class="hint">{{ c.product_id }}</span></h1>
      <div class="card row">
        <label for="date" style="margin: 0">Cost on</label>
        <input id="date" v-model="date" type="date" style="width: auto">
        <span class="hint">Default: SAP's costing date {{ day(c.today.costing_date) }}.</span>
      </div>

      <div class="grid">
        <div class="card"><div class="hint">Last year</div><div style="font-size: 1.4rem">MYR {{ money(c.last_year.material_cost) }}</div><div class="hint">{{ c.last_year.source }}, {{ day(c.last_year.costing_date) }}</div></div>
        <div class="card"><div class="hint">Today (SAP costed BOM)</div><div style="font-size: 1.4rem">MYR {{ money(c.today.material_cost) }}</div><div class="hint">{{ day(c.today.costing_date) }}</div></div>
        <div class="card"><div class="hint">On {{ day(c.date) }}</div><div style="font-size: 1.4rem">MYR {{ money(c.on_date.material_cost) }}</div>
          <div :class="c.change === '0.0000' ? 'hint' : ''"><strong>{{ c.change === '0.0000' ? 'no change from today' : `${money(c.change)} (${pct(c.change_pct, 2)}) from today` }}</strong></div></div>
      </div>

      <div v-for="f in c.flags" :key="f" class="notice warn">{{ f }}</div>
      <div v-if="c.pending.length" class="notice info">
        <strong>{{ c.pending.length }} submitted price(s) are waiting for a decision</strong> and are not counted:
        <ul style="margin: .3rem 0 0"><li v-for="p in c.pending" :key="p.id">#{{ p.id }} {{ p.vendor_name }}, item {{ p.item_id }}: {{ money(p.price, 2) }} {{ p.currency }} per {{ p.per }} from {{ day(p.effective_date) }}</li></ul>
      </div>

      <h2>Why it changes: in numbers</h2>
      <div class="table-wrap" style="max-width: 560px">
        <table>
          <caption class="sr-only">Change split into effects</caption>
          <thead><tr><th>Effect</th><th class="num">MYR</th></tr></thead>
          <tbody>
            <tr v-for="[k, label] in EFFECTS" :key="k"><td>{{ label }}</td><td class="num">{{ money(c.effects[k]) }}</td></tr>
            <tr><th>Total change</th><th class="num">{{ money(c.change) }}</th></tr>
          </tbody>
        </table>
      </div>

      <h2>Items</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Unit last year</th><th class="num">Unit today</th><th class="num">Unit on date</th><th class="num">Change</th><th>Suppliers whose price changed</th></tr></thead>
          <tbody>
            <tr v-for="i in c.items" :key="i.item_no">
              <td>{{ i.description }} <span class="hint">{{ i.item_id }}</span></td>
              <td class="num">{{ i.qty }}</td>
              <td class="num">{{ money(i.unit_last_year, 5) }}</td>
              <td class="num">{{ money(i.unit_today, 5) }}</td>
              <td class="num">{{ money(i.unit_on_date, 5) }}</td>
              <td class="num">{{ i.delta === '0.0000' ? '—' : money(i.delta) }}</td>
              <td>
                <div v-for="s in i.suppliers.filter((x: Any) => x.event_id || x.flags.length)" :key="s.vendor_id">
                  {{ s.vendor_name }}<template v-if="s.today && s.on_date">: {{ money(s.today.price, 2) }} → {{ money(s.on_date.price, 2) }} {{ s.on_date.currency }}/{{ s.on_date.per }}</template>
                  <span v-if="s.event_id" class="hint">({{ s.event_id }})</span>
                  <div v-for="f in s.flags" :key="f" class="hint">⚠ {{ f }}</div>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2>Why it changes: the suppliers' reasons</h2>
      <div class="card">
        <p class="hint">The AI only groups the reasons suppliers typed when they submitted their prices. It never makes up a reason; each one below shows who sent it and when. Numbers come from the calculation above.</p>
        <button type="button" class="primary" :disabled="asking" @click="ask">{{ asking ? 'Working… (up to 30 seconds)' : 'Explain this change' }}</button>
        <div v-if="askError" class="notice bad" role="alert" style="margin-top: 1rem">{{ askError }}</div>
        <div v-if="answer" aria-live="polite" style="margin-top: 1rem">
          <div v-if="answer.meta.mode === 'fallback'" class="notice warn">No AI answer: {{ answer.meta.fallback_reason }}. Below, the reasons are grouped by keywords.</div>
          <p style="font-size: 1.1rem"><strong>{{ answer.headline }}</strong></p>
          <section v-for="t in answer.themes" :key="t.theme" class="card">
            <h3 style="margin: 0 0 .3rem; font-size: 1rem">{{ t.theme }} <span class="hint">MYR {{ money(t.myr) }}</span></h3>
            <p v-if="t.explanation" style="margin: 0 0 .5rem">{{ t.explanation }}</p>
            <ul style="margin: 0">
              <li v-for="r in t.reasons" :key="r.id">
                <strong>{{ r.id }}</strong> {{ r.supplier }}, {{ r.item }}: {{ pct(r.change_pct) }} from {{ day(r.effective_date) }} (MYR {{ money(r.myr_effect) }})<br>
                “{{ r.reason }}” <span class="hint">sent {{ dayTime(r.submitted_at) }}, approved {{ dayTime(r.approved_at) }} · {{ r.source }}</span>
                <span v-if="r.flags.length" class="hint"> ⚠ {{ r.flags.join('; ') }}</span>
              </li>
            </ul>
          </section>
          <p v-if="answer.exchange_rate.note"><strong>Exchange rates (MYR {{ money(answer.exchange_rate.myr) }}):</strong> {{ answer.exchange_rate.note }}</p>
          <section v-if="answer.unexplained.length" class="card">
            <h3 style="margin: 0 0 .3rem; font-size: 1rem">Not explained by any reason</h3>
            <ul style="margin: 0">
              <li v-for="(u, n) in answer.unexplained" :key="n"><template v-for="r in u.reasons" :key="r.id"><strong>{{ r.id }}</strong> {{ r.supplier }}, {{ r.item }} (MYR {{ money(r.myr_effect) }}) · {{ r.source }}. </template>{{ u.note }}</li>
            </ul>
          </section>
          <div v-if="answer.ai_data_warnings.length || answer.checked_warnings.length" class="notice warn">
            <strong>Check before relying on this:</strong>
            <ul style="margin: .3rem 0 0"><li v-for="w in [...answer.ai_data_warnings, ...answer.checked_warnings]" :key="w">{{ w }}</li></ul>
          </div>
          <p v-if="answer.pending_note" class="muted">{{ answer.pending_note }}</p>
          <p class="hint">
            {{ answer.meta.mode === 'ai' ? `AI: ${answer.meta.model}` : 'No AI' }}, prompt {{ answer.meta.prompt_version }}, {{ answer.meta.seconds }} s.
            <template v-if="answer.meta.validation_problems.length">The AI reply was checked and corrected: {{ answer.meta.validation_problems.join('; ') }}</template>
            <template v-else-if="answer.meta.mode === 'ai'">All checks on the AI reply passed.</template>
          </p>
        </div>
      </div>
    </template>
  </div>
</template>
