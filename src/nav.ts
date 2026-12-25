import { openLines } from './domain/sources'
import type { InwardStage, State } from './domain/types'

export interface Step {
  path: string
  name: string
  /** Work waiting at this step. */
  count?: (s: State) => number
  /** Reports that belong to this step, as in the workflow diagram. */
  reports?: string[]
}
export interface Section { name: string; colour: string; steps: Step[] }

const inward = (stage: InwardStage) => (s: State) => s.inwards.filter(i => i.stage === stage && !(stage === 'reject' && i.type !== 'raw')).length
const lots = (loc: string) => (s: State) => s.lots.filter(l => l.loc === loc).length
const packs = (loc: string) => (s: State) => s.packs.filter(p => p.loc === loc).length
const waitingDispatch = (s: State) => s.orders.reduce((n, o) => n + o.dispatches.filter(d => !d.entered).length, 0)

export const SECTIONS: Section[] = [
  { name: 'Purchase', colour: 'blue', steps: [
    { path: '/po', name: 'Purchase order', count: s => s.orders.filter(o => o.type === 'raw' && (o.status === 'draft' || o.status === 'approved')).length, reports: ['po-pending'] },
    { path: '/fg-purchase', name: 'FG purchase' },
  ] },
  { name: 'Receiving', colour: 'teal', steps: [
    { path: '/gate', name: 'Gate entry', count: waitingDispatch },
    { path: '/mr', name: 'MR', count: inward('mr'), reports: ['step-pending'] },
    { path: '/qc', name: 'QC check', count: inward('qc'), reports: ['step-pending'] },
    { path: '/approval', name: 'QC approval', count: inward('approval'), reports: ['step-pending'] },
    { path: '/rejected', name: 'QC rejected', count: inward('reject'), reports: ['qc-reject'] },
    { path: '/stock-in', name: 'Stock in', count: inward('stock'), reports: ['step-pending', 'stock-in'] },
  ] },
  { name: 'Job work', colour: 'pink', steps: [{ path: '/job-work', name: 'Subcontracting order', reports: ['job-pending', 'vendor-material'] }] },
  { name: 'Fabric issue', colour: 'purple', steps: [
    { path: '/challan', name: 'Fabric challan', reports: ['stock', 'stock-item'] },
    { path: '/scan-cutting', name: 'Scan to cutting', count: s => s.challans.filter(c => !c.issuedOn).length, reports: ['article-fabric-issue'] },
  ] },
  { name: 'Cutting', colour: 'amber', steps: [
    { path: '/cut-plan', name: 'Cut plan', count: s => s.challans.filter(c => c.issuedOn && !c.plannedOn).length, reports: ['article-fabric-issue', 'cut-inline'] },
    { path: '/lots', name: 'Make lots', count: s => openLines(s).filter(x => x.p.type === 'MAIN').length, reports: ['cut-plan', 'cut-inline'] },
    { path: '/cutted-1', name: 'Cutted 1', count: lots('ready'), reports: ['ready-lot', 'cutted-1', 'cut-inline'] },
    { path: '/cutted-2', name: 'Cutted 2', count: lots('cutted1'), reports: ['cutted-2'] },
  ] },
  { name: 'Stitching vendor', colour: 'coral', steps: [
    { path: '/material-order', name: 'Material order', count: lots('cutted2'), reports: ['stock'] },
    { path: '/manual-issue', name: 'Manual issue', reports: ['stock', 'vendor-material'] },
    { path: '/stitching', name: 'Stitching orders', reports: ['stitching-pending', 'vendor-material'] },
  ] },
  { name: 'Packing', colour: 'green', steps: [
    { path: '/unpack', name: 'Unpack store', count: packs('unpack') },
    { path: '/branding', name: 'Branding', count: packs('branding') },
    { path: '/wip', name: 'WIP packing', count: packs('wip') },
    { path: '/scan-out', name: 'Scan out', count: packs('packed'), reports: ['wip-godown', 'all-godown'] },
  ] },
]

export const stepAt = (path: string): { step: Step; section: Section } | undefined => {
  for (const section of SECTIONS) {
    const step = section.steps.find(x => x.path === path)
    if (step) return { step, section }
  }
}
