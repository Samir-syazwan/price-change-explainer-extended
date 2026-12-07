<script setup lang="ts">
import { submissionInput } from '~~/shared/schemas'

useHead({ title: 'My prices · Supplier prices' })
interface Item { item_id: string, description: string, uom: string, current: { price: string, currency: string, per: number, effective_date: string, source: string } | null }
interface Submission { id: number, item_id: string, item_description: string, price: string, currency: string, per: number, effective_date: string, reason: string, status: string, submitted_at: string, decision_reason: string | null, change_pct: string | null, in_sap_at: string | null }

const { data: itemsData } = await useFetch<{ items: Item[], currencies: string[] }>('/api/supplier/items')
const { data: subs, refresh } = await useFetch<{ submissions: Submission[] }>('/api/submissions')

const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10)
const form = reactive({ item_id: '', price: '', currency: 'MYR', per: 1 as 1 | 100 | 1000, effective_date: tomorrow, reason: '' })
const fields = ref<Record<string, string>>({})
const message = ref<{ kind: 'ok' | 'warn' | 'bad', text: string } | null>(null)
const busy = ref(false)

const selected = computed(() => itemsData.value?.items.find(i => i.item_id === form.item_id))
watch(selected, (i) => {
  if (i?.current) {
    form.currency = i.current.currency
    form.per = i.current.per as 1 | 100 | 1000
  }
})

async function submit() {
  message.value = null
  fields.value = {}
  const parsed = submissionInput.safeParse(form)
  if (!parsed.success) {
    for (const i of parsed.error.issues) fields.value[String(i.path[0])] ??= i.message
    message.value = { kind: 'bad', text: 'Please check the highlighted fields.' }
    return
  }
  busy.value = true
  try {
    const r = await $fetch<{ id: number, flagged: boolean, flags: string[] }>('/api/submissions', { method: 'POST', body: parsed.data })
    message.value = r.flagged
      ? { kind: 'warn', text: `Price sent (number ${r.id}). The item manager will look at it closely: ${r.flags.join('; ')}.` }
      : { kind: 'ok', text: `Price sent (number ${r.id}). You will see the decision below.` }
    form.price = ''
    form.reason = ''
    await refresh()
  }
  catch (e) {
    const p = problemOf(e)
    message.value = { kind: 'bad', text: p.message }
    fields.value = p.fields
  }
  finally {
    busy.value = false
  }
}

async function withdrawOne(s: Submission) {
  if (!confirm(`Withdraw your price for ${s.item_description} from ${day(s.effective_date)}?`)) return
  try {
    await $fetch(`/api/submissions/${s.id}/withdraw`, { method: 'POST' })
    await refresh()
  }
  catch (e) {
    message.value = { kind: 'bad', text: problemOf(e).message }
  }
}
</script>

<template>
  <div>
    <h1>My prices</h1>
    <div class="two">
      <form class="card" novalidate aria-labelledby="new-price" @submit.prevent="submit">
        <h2 id="new-price" style="margin-top: 0">Submit a new price</h2>
        <div v-if="message" class="notice" :class="message.kind" role="status" aria-live="polite">{{ message.text }}</div>
        <div class="field">
          <label for="item">Item</label>
          <select id="item" v-model="form.item_id" :aria-invalid="!!fields.item_id" aria-describedby="item-help">
            <option value="" disabled>Choose an item you supply</option>
            <option v-for="i in itemsData?.items" :key="i.item_id" :value="i.item_id">{{ i.description }} ({{ i.item_id }})</option>
          </select>
          <p v-if="fields.item_id" class="error-text">{{ fields.item_id }}</p>
          <p id="item-help" class="hint">
            <template v-if="selected?.current">Current price: {{ money(selected.current.price, 2) }} {{ selected.current.currency }} per {{ selected.current.per }} {{ selected.uom }}, since {{ day(selected.current.effective_date) }}.</template>
            <template v-else-if="selected">No current price on record.</template>
            <template v-else>Only the items SAP lists for your company appear here.</template>
          </p>
        </div>
        <div class="row" style="align-items: flex-start">
          <div class="field" style="flex: 2 1 140px">
            <label for="price">New price</label>
            <input id="price" v-model="form.price" inputmode="decimal" placeholder="12.34" :aria-invalid="!!fields.price">
            <p v-if="fields.price" class="error-text">{{ fields.price }}</p>
          </div>
          <div class="field" style="flex: 1 1 90px">
            <label for="currency">Currency</label>
            <select id="currency" v-model="form.currency" :aria-invalid="!!fields.currency">
              <option v-for="c in itemsData?.currencies" :key="c" :value="c">{{ c }}</option>
            </select>
          </div>
          <div class="field" style="flex: 1 1 90px">
            <label for="per">Per</label>
            <select id="per" v-model.number="form.per" :aria-invalid="!!fields.per">
              <option :value="1">1</option><option :value="100">100</option><option :value="1000">1000</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label for="eff">Effective from</label>
          <input id="eff" v-model="form.effective_date" type="date" :min="tomorrow" :aria-invalid="!!fields.effective_date">
          <p v-if="fields.effective_date" class="error-text">{{ fields.effective_date }}</p>
        </div>
        <div class="field">
          <label for="reason">Reason for the change <span class="hint">say what caused it, e.g. "aluminium ingot price up 8% (LME, Oct)"</span></label>
          <textarea id="reason" v-model="form.reason" rows="3" maxlength="500" :aria-invalid="!!fields.reason" />
          <p v-if="fields.reason" class="error-text">{{ fields.reason }}</p>
        </div>
        <button class="primary" type="submit" :disabled="busy">{{ busy ? 'Sending…' : 'Send for approval' }}</button>
      </form>

      <section class="card" aria-labelledby="history">
        <h2 id="history" style="margin-top: 0">My submissions</h2>
        <p v-if="!subs?.submissions.length" class="muted">Nothing submitted yet.</p>
        <div v-else class="table-wrap">
          <table>
            <caption class="sr-only">Your submitted prices and their status</caption>
            <thead><tr><th>Item</th><th class="num">Price</th><th>From</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr></thead>
            <tbody>
              <tr v-for="s in subs.submissions" :key="s.id">
                <td>{{ s.item_description }}<br><span class="hint">sent {{ dayTime(s.submitted_at) }}</span></td>
                <td class="num">{{ money(s.price, 2) }} {{ s.currency }}<br><span class="hint">per {{ s.per }} · {{ pct(s.change_pct) }}</span></td>
                <td>{{ day(s.effective_date) }}</td>
                <td>
                  <StatusBadge :status="s.status" />
                  <div v-if="s.decision_reason" class="hint">“{{ s.decision_reason }}”</div>
                  <div v-if="s.in_sap_at" class="hint">In SAP since {{ day(s.in_sap_at) }}</div>
                </td>
                <td><button v-if="s.status === 'pending'" type="button" @click="withdrawOne(s)">Withdraw</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  </div>
</template>
