import type { FieldDef, Problem } from './masters'
import type { Row } from './types'

/** The pages inside a vendor. The server has the same fields and rules (backend/masters/vendor_details.py). */
export const PAGES = ['Vendor', 'Coordinator', 'Bank', 'Owner'] as const
type PageName = (typeof PAGES)[number]

type Entry = [key: string, short: string, more?: Partial<FieldDef>]
/** `prefix` stands before the name in Excel and in messages. On the page, the heading `part` says it. */
const fields = (page: PageName, part: string, prefix: string, entries: Entry[]): FieldDef[] =>
  entries.map(([key, short, more]) => ({ key, short, label: prefix + short, page, part, optional: true, ...more }))

const person = (n: number, [name, phone, role, dob, email]: string[], needed: boolean): FieldDef[] =>
  fields('Coordinator', `Coordinator ${n}${needed ? '' : ' (optional)'}`, `Coordinator ${n} `, [
    [name, 'Name', { optional: !needed }], [phone, 'Mobile', { check: 'mobile', optional: !needed }], [role, 'Designation', { suggest: true, optional: !needed }],
    [dob, 'Date of Birth', { kind: 'date' }], [email, 'Gmail', { check: 'mail' }],
  ])
const COORDINATORS = [
  ['c1Name', 'c1Phone', 'c1Role', 'c1Dob', 'c1Email'], ['c2Name', 'c2Phone', 'c2Role', 'c2Dob', 'c2Email'], ['c3Name', 'c3Phone', 'c3Role', 'c3Dob', 'c3Email'],
]

export const VENDOR_DETAILS: FieldDef[] = [
  ...fields('Vendor', 'Address', '', [
    ['address', 'Address'], ['city', 'City', { suggest: true }], ['state', 'State', { suggest: true }], ['pin', 'Pin Code', { check: 'pin' }],
  ]),
  ...COORDINATORS.flatMap((keys, i) => person(i + 1, keys, i === 0)),
  ...fields('Bank', 'Business', '', [
    ['firmType', 'Type of Firm', { kind: 'choice', choices: ['Proprietorship', 'Partnership', 'LLP', 'Private Limited', 'Public Limited', 'Other'] }],
    ['gstNo', 'GST No', { check: 'gst' }], ['panNo', 'PAN No', { check: 'pan' }], ['msmeNo', 'MSME (Udyam) No', { check: 'msme' }],
  ]),
  ...fields('Bank', 'Bank account', '', [
    ['accountName', 'Account Holder Name'], ['bankName', 'Bank Name', { suggest: true }], ['accountNo', 'Account No', { check: 'account' }],
    ['ifsc', 'IFSC Code', { check: 'ifsc' }], ['branch', 'Branch'], ['accountType', 'Account Type', { kind: 'choice', choices: ['Current', 'Savings'] }],
  ]),
  ...fields('Owner', 'Owner', '', [
    ['ownerName', 'Owner Name'], ['organisation', 'Organisation'], ['ownerPhone', 'Owner Mobile', { check: 'mobile' }], ['ownerEmail', 'Owner Gmail', { check: 'mail' }],
    ['ownerDob', 'Owner Date of Birth', { kind: 'date' }], ['ownerAddress', 'Owner Address'],
  ]),
]
/** The files of a vendor. The server has the same list (backend/masters/vendor_files.py). */
export const DOCUMENTS = [
  ['gstFile', 'GST Certificate'], ['msmeFile', 'MSME Certificate'], ['panFile', 'PAN Card'], ['photoFile', 'Photo'], ['bankFile', 'Bank Document (cancelled cheque or passbook)'],
] as const
export type DocumentKey = (typeof DOCUMENTS)[number][0]

const field = (key: string) => VENDOR_DETAILS.find(f => f.key === key)!

/** The rules between the fields. */
export const vendorProblems = (row: Record<string, string>): Problem[] => {
  const has = (key: string) => !!row[key]?.trim()
  const out: Problem[] = []
  const want = (...keys: string[]) => keys.filter(k => !has(k)).forEach(k => out.push({ page: field(k).page, key: k, text: `${field(k).label} is blank` }))
  for (const keys of COORDINATORS.slice(1)) if (keys.some(has)) want(keys[0], keys[1])
  if (has('accountNo') || has('ifsc')) want('accountName', 'accountNo', 'ifsc')
  const clean = (key: string) => (row[key] ?? '').replace(/\s/g, '').toUpperCase()
  if (has('gstNo') && has('panNo') && clean('gstNo').slice(2, 12) !== clean('panNo')) out.push({ page: field('panNo').page, key: 'panNo', text: 'PAN No and GST No do not fit' })
  if (VENDOR_DETAILS.some(f => f.page === 'Owner' && has(f.key))) want('ownerName')
  return out
}

/** The pages that still have to be filled. Older vendors have none of them. */
export const missingPages = (r: Record<string, string>): string[] =>
  [!r.c1Name && 'Coordinator', !(r.accountNo && (r.gstNo || r.panNo)) && 'Bank', !r.ownerName && 'Owner'].filter(x => x !== false)

export interface Person { key: string; who: string; name: string; phone: string; email: string }
/** Everybody of a vendor who can have a login. The same mobile number two times is one person. The server has the same list (`people` in backend/accounts/vendors.py). */
export const people = (r: Record<string, string> | Row): Person[] => {
  const digits = (phone = '') => phone.replace(/\D/g, '').slice(-10)
  const five = [
    { key: 'vendor', who: 'Vendor', name: r.name, phone: r.phone, email: r.email },
    ...COORDINATORS.map(([name, phone, , , email], i) => ({ key: `c${i + 1}`, who: `Coordinator ${i + 1}`, name: r[name], phone: r[phone], email: r[email] })),
    { key: 'owner', who: 'Owner', name: r.ownerName, phone: r.ownerPhone, email: r.ownerEmail },
  ]
  const found: Person[] = []
  for (const p of five) {
    const name = p.name?.trim() ?? '', phone = digits(p.phone), email = p.email?.trim() ?? ''
    if (!name || !phone) continue
    const same = found.find(x => x.phone === phone)
    if (same) { same.who += `, ${p.who}`; same.email ||= email } else found.push({ key: p.key, who: p.who, name, phone, email })
  }
  return found
}
/** Who has no password yet. */
export const withoutLogin = (r: Row): Person[] => people(r).filter(p => !(r.logins ?? '').split(',').includes(p.key))
