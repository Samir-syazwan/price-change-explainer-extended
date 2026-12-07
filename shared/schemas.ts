// Input rules, shared by the page (checks as you type) and the server (checks again, PR-10).
// The server never trusts the page: every route parses its input with these schemas.
import { z } from 'zod'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export const isoDate = z.string().regex(ISO_DATE, 'Use a date like 2027-01-01.').refine((s) => {
  const d = new Date(`${s}T00:00:00Z`)
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}, 'This date does not exist.')

export const decimalPrice = z.string().trim()
  .regex(/^\d{1,7}(\.\d{1,6})?$/, 'Use a number like 12.34 (up to 6 decimals, no commas).')
  .refine(s => Number(s) > 0, 'The price must be more than 0.')

export const PER_VALUES = [1, 100, 1000] as const

export const submissionInput = z.object({
  item_id: z.string().regex(/^\d{1,18}$/, 'Choose an item.'),
  price: decimalPrice,
  currency: z.string().regex(/^[A-Z]{3}$/, 'Choose a currency.'),
  per: z.union([z.literal(1), z.literal(100), z.literal(1000)], { error: 'Price per must be 1, 100 or 1000 units.' }),
  effective_date: isoDate,
  reason: z.string().trim().min(10, 'Give the reason in at least 10 characters (for example "aluminium ingot price up 8%").')
    .max(500, 'Keep the reason under 500 characters.'),
})
export type SubmissionInput = z.infer<typeof submissionInput>

export const decisionInput = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('approve'), note: z.string().trim().max(500).optional() }),
  z.object({ decision: z.literal('reject'), note: z.string({ error: 'Say why the price is rejected.' }).trim().min(5, 'Say why the price is rejected (at least 5 characters).').max(500) }),
])

export const loginInput = z.object({
  username: z.string().trim().min(1, 'Enter your user name.').max(64),
  password: z.string().min(1, 'Enter your password.').max(128),
})

export const ROLE_VALUES = ['supplier', 'item_manager', 'procurement', 'admin'] as const

export const userInput = z.object({
  username: z.string().trim().regex(/^[a-zA-Z0-9._-]{3,32}$/, 'User name: 3 to 32 letters, digits, dots, dashes or underscores.'),
  display_name: z.string().trim().min(2, 'Enter a name.').max(80),
  email: z.union([z.literal(''), z.email('Enter a valid work email, or leave it empty.').max(120)]).optional(),
  role: z.enum(ROLE_VALUES, { error: 'Choose a role.' }),
  vendor_id: z.string().regex(/^\d{1,10}$/).optional().or(z.literal('')),
  password: z.string().min(12, 'Use at least 12 characters.').max(128),
}).refine(u => u.role !== 'supplier' || !!u.vendor_id, { message: 'A supplier account needs its SAP supplier.', path: ['vendor_id'] })

export const userUpdate = z.object({
  disabled: z.boolean().optional(),
  unlock: z.boolean().optional(),
  password: z.string().min(12, 'Use at least 12 characters.').max(128).optional(),
})

export const folderInput = z.object({ path: z.string().trim().min(1).max(500) })
