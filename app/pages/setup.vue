<script setup lang="ts">
// First run (installed program): create the first administrator, and give the AI key and the two data folders.
useHead({ title: 'First-time setup · Supplier prices' })
const { user } = useSession()
// Asked from the browser, not while the server draws the page: setup is allowed only for a request that really comes
// from this computer (127.0.0.1), and the server's own internal fetch has no address to check.
const { data: setup, status } = await useFetch('/api/setup', { server: false })
watch(setup, (s) => {
  if (s && !s.needed) navigateTo('/login')
  if (s?.needed) {
    form.model = s.model ?? form.model
    form.sap_export_dir ||= s.sap_export_dir ?? ''
    form.company_files_dir ||= s.company_files_dir ?? ''
  }
})
watch(status, (s) => {
  if (s === 'error') navigateTo('/login')
})

const form = reactive({
  display_name: '', username: '', password: '', confirm: '',
  ai_key: '', model: 'gpt-6-luna', sap_export_dir: '', company_files_dir: '',
  use_sample: false,
})
const fields = ref<Record<string, string>>({})
const message = ref('')
const busy = ref(false)

// The key must pass "Test key" before Save (SUBMISSION.md 3.3); a key already saved counts as tested.
const keySaved = computed(() => !!setup.value?.ai_key && setup.value.ai_key !== '(not set)')
const keyTest = ref<{ ok: boolean, message: string } | null>(null)
const testing = ref(false)
const showKey = ref(false)
watch(() => [form.ai_key, form.model], () => { keyTest.value = null })
const keyOk = computed(() => keyTest.value?.ok || (keySaved.value && !form.ai_key))
const canSave = computed(() => !busy.value && (!setup.value?.installed || keyOk.value))

// "Browse…" opens the Windows folder picker (installed program); typing a path and leaving the box checks it.
const folderNote = reactive<Record<'exports' | 'company', { ok: boolean, message: string } | null>>({ exports: null, company: null })
async function folder(kind: 'exports' | 'company', typed = false) {
  const key = kind === 'exports' ? 'sap_export_dir' : 'company_files_dir'
  if (typed && !form[key]) {
    folderNote[kind] = null
    return
  }
  try {
    const r = await $fetch<{ path: string, ok: boolean, message: string }>('/api/setup/pick-folder', { method: 'POST', body: { kind, path: typed ? form[key] : undefined } })
    if (!r.path) return
    form[key] = r.path
    folderNote[kind] = { ok: r.ok, message: r.message }
  }
  catch (e) {
    folderNote[kind] = { ok: false, message: problemOf(e).message }
  }
}

async function testKey() {
  testing.value = true
  keyTest.value = null
  try {
    keyTest.value = await $fetch<{ ok: boolean, message: string }>('/api/setup/test-key', { method: 'POST', body: { ai_key: form.ai_key, model: form.model } })
  }
  catch (e) {
    keyTest.value = { ok: false, message: problemOf(e).message }
  }
  finally {
    testing.value = false
  }
}

async function submit() {
  fields.value = {}
  message.value = ''
  if (form.password !== form.confirm) {
    fields.value.confirm = 'The two passwords differ.'
    return
  }
  busy.value = true
  try {
    const { confirm: _c, ...payload } = form
    const r = await $fetch<{ user: SessionUser }>('/api/setup', { method: 'POST', body: payload })
    user.value = r.user
    await navigateTo('/imports')
  }
  catch (e) {
    const p = problemOf(e)
    message.value = p.message
    fields.value = p.fields
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="narrow" style="max-width: 560px">
    <div class="auth-brand">
      <BrandMark />
      <h1>First-time setup</h1>
    </div>
    <p>Create the administrator account. There is no default password: choose your own, at least 12 characters.<template v-if="setup?.installed"> Then add your AI key and choose the data folders, or the sample data.</template></p>
    <p v-if="!setup?.needed" class="muted" role="status">Checking…</p>
    <form v-else class="card" novalidate @submit.prevent="submit">
      <div v-if="message" class="notice bad" role="alert">{{ message }}</div>
      <div class="field">
        <label for="display_name">Your name</label>
        <input id="display_name" v-model="form.display_name" autocomplete="name" :aria-invalid="!!fields.display_name">
        <p v-if="fields.display_name" class="error-text">{{ fields.display_name }}</p>
      </div>
      <div class="field">
        <label for="username">User name</label>
        <input id="username" v-model="form.username" autocomplete="username" autocapitalize="none" :aria-invalid="!!fields.username">
        <p v-if="fields.username" class="error-text">{{ fields.username }}</p>
      </div>
      <div class="field">
        <label for="password">Password <span class="hint">at least 12 characters</span></label>
        <input id="password" v-model="form.password" type="password" autocomplete="new-password" :aria-invalid="!!fields.password">
        <p v-if="fields.password" class="error-text">{{ fields.password }}</p>
      </div>
      <div class="field">
        <label for="confirm">Password again</label>
        <input id="confirm" v-model="form.confirm" type="password" autocomplete="new-password" :aria-invalid="!!fields.confirm">
        <p v-if="fields.confirm" class="error-text">{{ fields.confirm }}</p>
      </div>
      <template v-if="setup?.installed">
        <h2>AI key and data folders</h2>
        <div class="field">
          <label for="ai_key">AI service key (OpenAI) <span class="hint">required; now: {{ setup.ai_key }}</span></label>
          <div class="row" style="flex-wrap: nowrap">
            <input id="ai_key" v-model="form.ai_key" :type="showKey ? 'text' : 'password'" autocomplete="off" spellcheck="false" :aria-invalid="!!fields.ai_key" aria-describedby="key-help key-status">
            <button type="button" :aria-pressed="showKey" @click="showKey = !showKey">{{ showKey ? 'Hide' : 'Show' }}</button>
            <button type="button" :disabled="testing || form.ai_key.trim().length < 10" @click="testKey">{{ testing ? 'Testing…' : 'Test key' }}</button>
          </div>
          <p id="key-help" class="hint">Get a key at <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer">platform.openai.com/api-keys</a>. The AI service charges your own account for each answer. The key stays on this computer.</p>
          <p v-if="keyTest" id="key-status" :class="keyTest.ok ? 'hint' : 'error-text'" role="status">{{ keyTest.ok ? '✓ ' : '' }}{{ keyTest.message }}</p>
          <p v-if="fields.ai_key" class="error-text">{{ fields.ai_key }}</p>
          <details style="margin-top: .4rem">
            <summary>Advanced</summary>
            <label for="model">Model</label>
            <input id="model" v-model="form.model" spellcheck="false">
          </details>
        </div>
        <div v-if="setup.sample_available" class="notice info">
          <label style="display: flex; gap: .5rem; align-items: center; margin: 0">
            <input v-model="form.use_sample" type="checkbox" style="width: auto">
            <strong>Use sample data</strong>
          </label>
          <span class="hint">Try the program with a small fictional sample (3 products) instead of your own folders.</span>
        </div>
        <template v-if="!form.use_sample">
          <div class="field">
            <label for="sap">Folder with the SAP export files</label>
            <div class="row" style="flex-wrap: nowrap">
              <input id="sap" v-model="form.sap_export_dir" placeholder="for example C:\SAP\exports" :aria-invalid="!!fields.sap_export_dir" @change="folder('exports', true)">
              <button type="button" @click="folder('exports')">Browse…</button>
            </div>
            <p v-if="folderNote.exports" :class="folderNote.exports.ok ? 'hint' : 'error-text'" role="status">{{ folderNote.exports.ok ? '✓ ' : '' }}{{ folderNote.exports.message }}</p>
            <p v-if="fields.sap_export_dir" class="error-text">{{ fields.sap_export_dir }}</p>
          </div>
          <div class="field">
            <label for="company">Folder with the price lists and old product BOM sheets</label>
            <div class="row" style="flex-wrap: nowrap">
              <input id="company" v-model="form.company_files_dir" placeholder="for example C:\Company\company_files" :aria-invalid="!!fields.company_files_dir" @change="folder('company', true)">
              <button type="button" @click="folder('company')">Browse…</button>
            </div>
            <p v-if="folderNote.company" :class="folderNote.company.ok ? 'hint' : 'error-text'" role="status">{{ folderNote.company.ok ? '✓ ' : '' }}{{ folderNote.company.message }}</p>
            <p v-if="fields.company_files_dir" class="error-text">{{ fields.company_files_dir }}</p>
          </div>
        </template>
        <p v-else-if="fields.sap_export_dir" class="error-text">{{ fields.sap_export_dir }}</p>
      </template>
      <button class="primary" type="submit" :disabled="!canSave">{{ busy ? 'Saving…' : setup?.installed ? 'Save and start' : 'Create administrator' }}</button>
      <p v-if="setup?.installed && !keyOk" class="hint">Press <strong>Test key</strong> first: Save and start stays off until the key works.</p>
    </form>
  </div>
</template>
