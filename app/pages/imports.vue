<script setup lang="ts">
useHead({ title: 'Import · Supplier prices' })
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any
const { data, refresh } = await useFetch<Any>('/api/import')
const busy = ref(false)
const message = ref<{ kind: 'ok' | 'warn' | 'bad', text: string } | null>(null)
async function run() {
  busy.value = true
  message.value = null
  try {
    const r = await $fetch<Any>('/api/import', { method: 'POST' })
    message.value = { kind: r.ok ? (r.counts.warning ? 'warn' : 'ok') : 'bad', text: `${r.summary.message} ${r.counts.error} errors, ${r.counts.warning} warnings, ${r.counts.info} notes.` }
    await refresh()
  }
  catch (e) {
    message.value = { kind: 'bad', text: problemOf(e).message }
  }
  finally {
    busy.value = false
  }
}
const check = computed(() => data.value?.last?.summary?.recosting_check)
</script>

<template>
  <div>
    <h1>Import from SAP and the price lists</h1>
    <div class="card">
      <p>The import reads the files exported from SAP and the company's price lists and old product BOM sheets. It only reads them: SAP and the files are never changed. Run it after each new SAP export.</p>
      <dl class="grid" style="margin: 0 0 1rem">
        <div><dt class="hint">SAP export folder</dt><dd style="margin: 0; word-break: break-all">{{ data?.folders.sap_export_dir ?? 'not set' }}</dd></div>
        <div><dt class="hint">Price lists and old BOM folder</dt><dd style="margin: 0; word-break: break-all">{{ data?.folders.company_files_dir ?? 'not set' }}</dd></div>
      </dl>
      <div v-if="message" class="notice" :class="message.kind" role="status" aria-live="polite">{{ message.text }}</div>
      <button type="button" class="primary" :disabled="busy" @click="run">{{ busy ? 'Importing…' : 'Run the import now' }}</button>
    </div>
    <template v-if="data?.last">
      <h2>Last import</h2>
      <div class="card">
        <p>
          <span class="badge" :class="data.last.ok ? 'approved' : 'rejected'">{{ data.last.ok ? 'Completed' : 'Completed with errors' }}</span>
          {{ dayTime(data.last.finished_at) }} by {{ data.last.started_by }}. SAP costing date {{ day(data.last.summary?.costing_date) }}.
        </p>
        <p v-if="check">
          Check: the costs re-built from SAP's prices match SAP's costed BOM for <strong>{{ check.products_exact }} of {{ check.products }}</strong> products
          and <strong>{{ check.lines_exact }} of {{ check.lines }}</strong> BOM lines.
        </p>
      </div>
      <h2>Problems found in the files ({{ data.issues.length }})</h2>
      <p v-if="!data.issues.length" class="muted">None.</p>
      <div v-else class="table-wrap">
        <table>
          <thead><tr><th>Level</th><th>File</th><th>Where</th><th>Problem</th></tr></thead>
          <tbody>
            <tr v-for="(i, n) in data.issues" :key="n">
              <td><span class="badge" :class="i.severity === 'error' ? 'rejected' : i.severity === 'warning' ? 'pending' : 'withdrawn'">{{ i.severity }}</span></td>
              <td style="word-break: break-all">{{ i.file }}</td>
              <td>{{ i.sheet ? `sheet ${i.sheet}` : '' }}{{ i.row ? ` row ${i.row}` : '' }}</td>
              <td>{{ i.message }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>
