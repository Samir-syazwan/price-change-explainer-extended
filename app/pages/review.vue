<script setup lang="ts">
useHead({ title: 'Review · Supplier prices' })
interface Submission { id: number, vendor_id: string, vendor_name: string, item_id: string, item_description: string, price: string, currency: string, per: number, effective_date: string, reason: string, previous_price: string | null, change_pct: string | null, flagged: number, flag_note: string | null, status: string, submitted_at: string, submitted_by: string, decided_at: string | null, decided_by: string | null, decision_reason: string | null }

const status = ref<'pending' | ''>('pending')
const { data, refresh } = await useFetch<{ submissions: Submission[] }>('/api/submissions', { query: computed(() => (status.value ? { status: status.value } : {})) })
const rejecting = ref<number | null>(null)
const note = ref('')
const message = ref<{ kind: 'ok' | 'bad', text: string } | null>(null)
const busy = ref(false)

async function decide(s: Submission, decision: 'approve' | 'reject') {
  busy.value = true
  message.value = null
  try {
    await $fetch(`/api/submissions/${s.id}/decision`, { method: 'POST', body: { decision, note: note.value || undefined } })
    message.value = { kind: 'ok', text: `${decision === 'approve' ? 'Approved' : 'Rejected'}: ${s.vendor_name}, ${s.item_description}.` }
    rejecting.value = null
    note.value = ''
    await refresh()
  }
  catch (e) {
    const p = problemOf(e)
    message.value = { kind: 'bad', text: p.fields.note ?? p.message }
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div>
    <h1>Review submitted prices</h1>
    <div class="row" role="group" aria-label="Show">
      <button type="button" :class="{ primary: status === 'pending' }" :aria-pressed="status === 'pending'" @click="status = 'pending'">Waiting for review</button>
      <button type="button" :class="{ primary: status === '' }" :aria-pressed="status === ''" @click="status = ''">All</button>
    </div>
    <div v-if="message" class="notice" :class="message.kind" role="status" aria-live="polite" style="margin-top: 1rem">{{ message.text }}</div>
    <p v-if="!data?.submissions.length" class="muted" style="margin-top: 1rem">Nothing here.</p>
    <div v-else class="table-wrap" style="margin-top: 1rem">
      <table>
        <caption class="sr-only">Submitted prices</caption>
        <thead>
          <tr><th>Supplier / item</th><th class="num">Was (per unit)</th><th class="num">New</th><th class="num">Change</th><th>From</th><th>Reason</th><th>Status</th></tr>
        </thead>
        <tbody>
          <tr v-for="s in data.submissions" :key="s.id">
            <td><strong>{{ s.vendor_name }}</strong><br>{{ s.item_description }} <span class="hint">({{ s.item_id }})</span><br><span class="hint">#{{ s.id }} by {{ s.submitted_by }}, {{ dayTime(s.submitted_at) }}</span></td>
            <td class="num">{{ money(s.previous_price, 5) }}</td>
            <td class="num">{{ money(s.price, 2) }} {{ s.currency }}<br><span class="hint">per {{ s.per }}</span></td>
            <td class="num">{{ pct(s.change_pct) }}</td>
            <td>{{ day(s.effective_date) }}</td>
            <td style="max-width: 280px">
              {{ s.reason }}
              <div v-if="s.flagged" class="notice warn" style="margin: .4rem 0 0; padding: .3rem .5rem"><strong>Check:</strong> {{ s.flag_note }}</div>
            </td>
            <td>
              <StatusBadge :status="s.status" />
              <div v-if="s.decided_by" class="hint">{{ s.decided_by }}, {{ dayTime(s.decided_at) }}</div>
              <div v-if="s.decision_reason" class="hint">“{{ s.decision_reason }}”</div>
              <div v-if="s.status === 'pending'" style="margin-top: .4rem">
                <template v-if="rejecting === s.id">
                  <label :for="`note-${s.id}`" class="sr-only">Reason for rejecting</label>
                  <textarea :id="`note-${s.id}`" v-model="note" rows="2" placeholder="Why is it rejected? The supplier sees this." />
                  <div class="row" style="margin-top: .3rem">
                    <button type="button" class="danger" :disabled="busy" @click="decide(s, 'reject')">Reject</button>
                    <button type="button" @click="rejecting = null; note = ''">Cancel</button>
                  </div>
                </template>
                <div v-else class="row">
                  <button type="button" class="primary" :disabled="busy" @click="decide(s, 'approve')">Approve</button>
                  <button type="button" :disabled="busy" @click="rejecting = s.id; note = ''">Reject…</button>
                </div>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
