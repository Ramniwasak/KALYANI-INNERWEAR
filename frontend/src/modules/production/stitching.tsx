import { Page } from '../../components/kit'
import { OrderTable } from '../purchase/order-list'

export const Stitching = () => (
  <Page about="LOTs with the stitching vendors. A new order starts from Material order.">
    <OrderTable type="stitch" empty="No LOT is sent to a vendor yet. Start from Material order." />
  </Page>
)
