import { beforeAll, describe, expect, it } from 'vitest'
import { freshDbPath, TEST_PASSWORD } from '../helpers.ts'

beforeAll(() => { process.env.DATABASE_PATH = freshDbPath() })

describe('accounts and sign-in', async () => {
  const auth = await import('../../server/lib/auth.ts')
  const { get } = await import('../../server/lib/db.ts')
  const { resetLimits } = await import('../../server/lib/ratelimit.ts')

  it('has no accounts and no default password after install', () => {
    expect(get<{ n: number }>('SELECT COUNT(*) AS n FROM users')!.n).toBe(0)
  })

  it('stores only a bcrypt hash', async () => {
    const id = await auth.createUser({ username: 'alice', display_name: 'Alice', role: 'admin', password: TEST_PASSWORD }, { id: null, username: 'test' })
    const row = get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', id)!
    expect(row.password_hash).toMatch(/^\$2[aby]\$12\$/)
    expect(row.password_hash).not.toContain(TEST_PASSWORD)
  })

  it('explains weak passwords in plain words', () => {
    expect(auth.passwordProblem('short')).toMatch(/12 characters/)
    expect(auth.passwordProblem('aaaaaaaaaaaaaaa')).toMatch(/easy/)
    expect(auth.passwordProblem('alice-is-my-password', 'alice')).toMatch(/user name/)
    expect(auth.passwordProblem(TEST_PASSWORD)).toBeNull()
  })

  it('signs in, and gives the same message for a wrong user and a wrong password', async () => {
    const ok = await auth.login('alice', TEST_PASSWORD, '10.0.0.1')
    expect(ok.ok).toBe(true)
    const noUser = await auth.login('nobody', TEST_PASSWORD, '10.0.0.1')
    const badPw = await auth.login('alice', 'wrong-password-1', '10.0.0.1')
    expect(noUser.ok || badPw.ok).toBe(false)
    if (!noUser.ok && !badPw.ok) expect(noUser.message).toBe(badPw.message)
  })

  it('locks the account after 5 wrong passwords', async () => {
    resetLimits()
    for (let i = 0; i < auth.MAX_FAILED; i++) await auth.login('alice', `wrong-password-${i}`, '10.0.0.2')
    const r = await auth.login('alice', TEST_PASSWORD, '10.0.0.2')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.status).toBe(423)
  })

  it('limits sign-in attempts per computer', async () => {
    resetLimits()
    process.env.LOGIN_LIMIT_PER_IP = '3'
    for (let i = 0; i < 3; i++) await auth.login('nobody', 'x-password-long', '10.0.0.3')
    const r = await auth.login('nobody', 'x-password-long', '10.0.0.3')
    expect(!r.ok && r.status).toBe(429)
    delete process.env.LOGIN_LIMIT_PER_IP
  })

  it('sessions: only a hash is stored, they expire, and disabled users lose them', async () => {
    const id = await auth.createUser({ username: 'bob', display_name: 'Bob', role: 'procurement', password: TEST_PASSWORD }, { id: null, username: 'test' })
    const { token } = auth.createSession(id)
    expect(get('SELECT 1 FROM sessions WHERE id_hash = ?', token)).toBeUndefined()
    expect(auth.userForSession(token)?.username).toBe('bob')
    const { run } = await import('../../server/lib/db.ts')
    run('UPDATE users SET disabled = 1 WHERE id = ?', id)
    expect(auth.userForSession(token)).toBeNull()
    run('UPDATE users SET disabled = 0 WHERE id = ?', id)
    run('UPDATE sessions SET expires_at = \'2000-01-01T00:00:00.000Z\'')
    expect(auth.userForSession(token)).toBeNull()
  })

  it('a supplier account must have a supplier, and only suppliers have one', async () => {
    await expect(auth.createUser({ username: 'sup', display_name: 'S', role: 'supplier', password: TEST_PASSWORD }, { id: null, username: 'test' })).rejects.toThrow()
  })
})
