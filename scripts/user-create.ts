// Create an account from the command line (operators). This is how the first administrator is made on a server:
// there is no default account and no default password.
//   npm run user:create -- --username alice --name "Alice Tan" --role admin
//   npm run user:create -- --username acme1 --name "Acme sales" --role supplier --vendor 10000012
// The password is asked for without showing it (or read from standard input when piped).
// Add --generate to have a strong random password made and printed once.
import { randomBytes } from 'node:crypto'
import { parseArgs } from 'node:util'
import { createUser, passwordProblem, ROLES, type Role } from '../server/lib/auth.ts'
import { get } from '../server/lib/db.ts'

const { values } = parseArgs({
  options: {
    username: { type: 'string' }, name: { type: 'string' }, role: { type: 'string' },
    vendor: { type: 'string' }, email: { type: 'string' }, generate: { type: 'boolean' },
  },
})

function fail(msg: string): never {
  console.error(msg)
  process.exit(2)
}

async function askHidden(prompt: string): Promise<string> {
  const stdin = process.stdin
  if (!stdin.isTTY) {
    let data = ''
    for await (const chunk of stdin) data += chunk
    return data.split(/\r?\n/)[0] ?? ''
  }
  process.stdout.write(prompt)
  stdin.setRawMode(true)
  stdin.resume()
  stdin.setEncoding('utf8')
  return new Promise((resolve) => {
    let s = ''
    const onData = (ch: string) => {
      if (ch === '\r' || ch === '\n') {
        stdin.setRawMode(false)
        stdin.pause()
        stdin.off('data', onData)
        process.stdout.write('\n')
        resolve(s)
      }
      else if (ch === '\u0003') process.exit(130)
      else if (ch === '\u007f' || ch === '\b') s = s.slice(0, -1)
      else s += ch
    }
    stdin.on('data', onData)
  })
}

const username = values.username ?? fail('Give --username.')
const role = (values.role ?? fail(`Give --role (${ROLES.join(', ')}).`)) as Role
if (!ROLES.includes(role)) fail(`--role must be one of: ${ROLES.join(', ')}.`)
if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) fail('User name: 3 to 32 letters, digits, dots, dashes or underscores.')
if (role === 'supplier') {
  if (!values.vendor) fail('A supplier account needs --vendor <SAP vendor number>.')
  if (!get('SELECT 1 FROM vendors WHERE vendor_id = ?', values.vendor)) fail(`Vendor ${values.vendor} is not in the imported SAP data. Run the import first.`)
}
if (get('SELECT 1 FROM users WHERE username = ?', username)) fail(`User ${username} already exists.`)

let password: string
if (values.generate) {
  password = randomBytes(15).toString('base64url')
}
else {
  password = await askHidden('Password (at least 12 characters): ')
  const again = process.stdin.isTTY ? await askHidden('Again: ') : password
  if (again !== password) fail('The two passwords differ.')
}
const problem = passwordProblem(password, username)
if (problem) fail(problem)

const id = await createUser({ username, display_name: values.name ?? username, email: values.email ?? null, role, vendor_id: values.vendor ?? null, password },
  { id: null, username: 'user-create-script' })
console.log(`Created ${role} account "${username}" (id ${id}).`)
if (values.generate) console.log(`Password (shown once, give it to the user safely): ${password}`)
