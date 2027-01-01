import { PopUp } from '../../components/kit'
import { TopicText } from './parts'
import { VENDOR } from './vendor'

/** Only what a vendor can do in the vendor login. Prices are only for vendors of raw material. */
export const VendorGuide = ({ raw, onClose }: { raw: boolean; onClose: () => void }) => (
  <PopUp title="Guide" wide onClose={onClose}>{VENDOR.filter(t => raw || !t.raw).map(t => <section key={t.id} className="guide-vendor"><h2>{t.name}</h2><TopicText t={t} /></section>)}</PopUp>
)
