<script setup lang="ts">
import { userInput } from '~~/shared/schemas'

useHead({ title: 'Accounts · Supplier prices' })
interface U { id: number, username: string, display_name: string, email: string | null, role: SessionUser['role'], vendor_id: string | null, vendor_name: string | null, disabled: number, locked_until: string | null, created_at: string, last_login_at: string | null }
const { user: me } = useSession()
const { data, refresh } = await useFetch<{ users: U[], vendors: { vendor_id: string, name: string }[] }>('/api/admin/users')

const blank = () => ({ username: '', display_name: '', email: '', role: 'supplier' as SessionUser['role'], vendor_id: '', password: '' })
const form = reactive(blank())
const fields = ref<Record<string, string>>({})
const message = ref<{ kind: 'ok' | 'bad', text: string } | null>(null)
const busy = ref(false)

async function create() {
  fields.value = {}
  message.value = null
  const parsed = userInput.safeParse(form)
  if (!parsed.success) {
    for (const i of parsed.error.issues) fields.value[String(i.path[0])] ??= i.message
    return
  }
  busy.value = true
  try {
    await $fetch('/api/admin/users', { method: 'POST', body: parsed.data })
    message.value = { kind: 'ok', text: `Account “${form.username}” created. Give the password to the person safely (not by the same email as the user name).` }
    Object.assign(form, blank())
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

async function update(u: U, change: { disabled?: boolean, unlock?: boolean, password?: string }, done: string) {
  message.value = null
  try {
    await $fetch(`/api/admin/users/${u.id}`, { method: 'PATCH', body: change })
    message.value = { kind: 'ok', text: done }
    await refresh()
  }
  catch (e) {
    message.value = { kind: 'bad', text: problemOf(e).message }
  }
}

function resetPassword(u: U) {
  const pw = prompt(`New password for ${u.username} (at least 12 characters). Their open sessions will end.`)
  if (pw) update(u, { password: pw }, `Password for ${u.username} changed.`)
}
const locked = (u: U) => !!u.locked_until && new Date(u.locked_until) > new Date()
</script>

<template>
  <div>
    <h1>Accounts</h1>
    <div v-if="message" class="notice" :class="message.kind" role="status" aria-live="polite">{{ message.text }}</div>
    <div class="two">
      <form class="card" novalidate aria-labelledby="new-account" @submit.prevent="create">
        <h2 id="new-account" style="margin-top: 0">New account</h2>
        <div class="field">
          <label for="role">Role</label>
          <select id="role" v-model="form.role">
            <option value="supplier">Supplier</option><option value="item_manager">Item manager</option>
            <option value="procurement">Procurement</option><option value="admin">Administrator</option>
          </select>
        </div>
        <div v-if="form.role === 'supplier'" class="field">
          <label for="vendor">SAP supplier</label>
          <select id="vendor" v-model="form.vendor_id" :aria-invalid="!!fields.vendor_id">
            <option value="" disabled>Choose</option>
            <option v-for="v in data?.vendors" :key="v.vendor_id" :value="v.vendor_id">{{ v.name }} ({{ v.vendor_id }})</option>
          </select>
          <p v-if="fields.vendor_id" class="error-text">{{ fields.vendor_id }}</p>
        </div>
        <div class="field">
          <label for="dname">Name</label>
          <input id="dname" v-model="form.display_name" :aria-invalid="!!fields.display_name">
          <p v-if="fields.display_name" class="error-text">{{ fields.display_name }}</p>
        </div>
        <div class="field">
          <label for="uname">User name</label>
          <input id="uname" v-model="form.username" autocapitalize="none" autocomplete="off" :aria-invalid="!!fields.username">
          <p v-if="fields.username" class="error-text">{{ fields.username }}</p>
        </div>
        <div class="field">
          <label for="email">Work email <span class="hint">optional</span></label>
          <input id="email" v-model="form.email" type="email" :aria-invalid="!!fields.email">
          <p v-if="fields.email" class="error-text">{{ fields.email }}</p>
        </div>
        <div class="field">
          <label for="pw">First password <span class="hint">at least 12 characters</span></label>
          <input id="pw" v-model="form.password" type="password" autocomplete="new-password" :aria-invalid="!!fields.password">
          <p v-if="fields.password" class="error-text">{{ fields.password }}</p>
        </div>
        <button class="primary" type="submit" :disabled="busy">Create account</button>
      </form>
      <section class="card table-wrap" aria-labelledby="all-accounts">
        <h2 id="all-accounts" style="margin-top: 0">All accounts</h2>
        <table>
          <thead><tr><th>Name</th><th>Role</th><th>Last sign-in</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr></thead>
          <tbody>
            <tr v-for="u in data?.users" :key="u.id">
              <td>{{ u.display_name }}<br><span class="hint">{{ u.username }}</span></td>
              <td>{{ ROLE_LABEL[u.role] }}<div v-if="u.vendor_name" class="hint">{{ u.vendor_name }}</div></td>
              <td>{{ dayTime(u.last_login_at) }}</td>
              <td>
                <span v-if="u.disabled" class="badge withdrawn">Disabled</span>
                <span v-else-if="locked(u)" class="badge rejected">Locked</span>
                <span v-else class="badge approved">Active</span>
              </td>
              <td>
                <div class="row">
                  <button v-if="locked(u)" type="button" @click="update(u, { unlock: true }, `${u.username} unlocked.`)">Unlock</button>
                  <button type="button" @click="resetPassword(u)">New password</button>
                  <button v-if="!u.disabled && u.id !== me?.id" type="button" class="danger" @click="update(u, { disabled: true }, `${u.username} disabled.`)">Disable</button>
                  <button v-if="u.disabled" type="button" @click="update(u, { disabled: false }, `${u.username} enabled.`)">Enable</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  </div>
</template>
