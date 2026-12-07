<script setup lang="ts">
import { loginInput } from '~~/shared/schemas'

useHead({ title: 'Sign in · Supplier prices' })
const route = useRoute()
const { user } = useSession()
const form = reactive({ username: '', password: '' })
const fields = ref<Record<string, string>>({})
const message = ref('')
const busy = ref(false)

const { data: setup } = await useFetch('/api/setup')
if (setup.value?.needed) await navigateTo('/setup')

async function submit() {
  message.value = ''
  const parsed = loginInput.safeParse(form)
  fields.value = {}
  if (!parsed.success) {
    for (const i of parsed.error.issues) fields.value[String(i.path[0])] ??= i.message
    return
  }
  busy.value = true
  try {
    const r = await $fetch<{ user: SessionUser }>('/api/auth/login', { method: 'POST', body: parsed.data })
    user.value = r.user
    const next = typeof route.query.next === 'string' && route.query.next.startsWith('/') && !route.query.next.startsWith('//') ? route.query.next : HOME[r.user.role]
    await navigateTo(next)
  }
  catch (e) {
    const p = problemOf(e)
    message.value = p.message
    fields.value = p.fields
    form.password = ''
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="narrow">
    <div class="auth-brand">
      <BrandMark />
      <h1>Sign in</h1>
      <p>Supplier prices and why they change</p>
    </div>
    <form class="card" novalidate @submit.prevent="submit">
      <div v-if="message" class="notice bad" role="alert">{{ message }}</div>
      <div class="field">
        <label for="username">User name</label>
        <input id="username" v-model="form.username" autocomplete="username" autocapitalize="none" :aria-invalid="!!fields.username" aria-describedby="username-err">
        <p v-if="fields.username" id="username-err" class="error-text">{{ fields.username }}</p>
      </div>
      <div class="field">
        <label for="password">Password</label>
        <input id="password" v-model="form.password" type="password" autocomplete="current-password" :aria-invalid="!!fields.password" aria-describedby="password-err">
        <p v-if="fields.password" id="password-err" class="error-text">{{ fields.password }}</p>
      </div>
      <button class="primary" type="submit" :disabled="busy">{{ busy ? 'Signing in…' : 'Sign in' }}</button>
    </form>
    <p class="muted">No account? Ask your administrator. Suppliers get their account from the purchasing team.</p>
  </div>
</template>
