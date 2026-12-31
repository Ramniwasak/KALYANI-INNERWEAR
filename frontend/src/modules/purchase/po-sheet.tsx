import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Btn, Check, showDate, showNum } from '../../components/kit'
import { qtyByUnit, showMoney, type Po } from '../../domain/po'
import logo from '../../login/logo.png'

/** The PO as it is printed. */
export const PoSheet = ({ o }: { o: Po }) => {
  const some = (key: 'colour' | 'technicalName' | 'category' | 'gsm' | 'width' | 'article' | 'remarks') => o.lines.some(l => l[key])
  const details = ([['colour', 'Colour'], ['technicalName', 'Technical Name'], ['category', 'Category'], ['gsm', 'Gsm'], ['width', 'Width'], ['article', 'For Article']] as const).filter(([k]) => some(k))
  return (
    <article className="po-sheet">
      <header>
        <img src={logo} width="442" height="198" alt="Kalyani" />
        <div><h2>Purchase Order</h2>{o.status !== 'Approved' && o.status !== 'Sent' && <b className="po-mark">{o.status === 'Destroyed' ? 'DESTROYED' : 'NOT APPROVED YET'}</b>}</div>
        <dl><dt>Order No</dt><dd>{o.id}</dd><dt>Order Date</dt><dd>{showDate(o.date)}</dd>{o.delivery && <><dt>Delivery Date</dt><dd>{showDate(o.delivery)}</dd></>}</dl>
      </header>
      <p>Party Name: <b>{o.vendorName}</b></p>
      {o.remarks && <p>Po Remarks: {o.remarks}</p>}
      <div className="po-scroll"><table>
        <thead><tr><th>No</th><th>Item Code</th><th>Item Name</th>{details.map(([k, name]) => <th key={k}>{name}</th>)}<th className="num">Qty</th><th>Unit</th><th className="num">Rate</th><th className="num">Gst(%)</th><th className="num">Amount</th>{some('remarks') && <th>Item Remarks</th>}</tr></thead>
        <tbody>{o.lines.map((l, i) => <tr key={i}>
          <td>{i + 1}</td><td className="po-fix">{l.item}</td><td>{l.itemName}</td>{details.map(([k]) => <td key={k}>{l[k]}</td>)}
          <td className="num">{Number(l.qty).toLocaleString('en-IN', { maximumFractionDigits: 3 })}</td><td className="po-fix">{l.unit}</td><td className="num">{Number(l.rate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}</td><td className="num">{showNum(Number(l.gst))}</td><td className="num">{showMoney(l.amount)}</td>{some('remarks') && <td>{l.remarks}</td>}
        </tr>)}</tbody>
      </table></div>
      <footer>
        <div>{o.terms && <><b>Terms Conditions</b><p className="po-terms">{o.terms}</p></>}</div>
        <dl>
          <dt>Total Qty</dt><dd>{qtyByUnit(o.lines)}</dd><dt>Sub Total</dt><dd>{showMoney(o.subTotal)}</dd><dt>GST Amt</dt><dd>{showMoney(o.gstAmt)}</dd><dt>Freight</dt><dd>{showMoney(o.freight)}</dd>
          <dt className="po-net">Net Total</dt><dd className="po-net">₹ {showMoney(o.netTotal)}</dd>
        </dl>
      </footer>
      <p className="po-sign"><span>Made by: {o.madeBy}</span>{(o.status === 'Approved' || o.status === 'Sent') && <span>Approved by: {o.approvedBy}</span>}<span>Signature</span></p>
    </article>
  )
}

/** Prints only the PO, on a full A4 page or on half of it (A5). */
export const PrintPo = ({ o }: { o: Po }) => {
  const [half, setHalf] = useState(false)
  useEffect(() => {
    const style = document.createElement('style')
    style.textContent = `@page { size: ${half ? 'A5 landscape' : 'A4 portrait'}; margin: ${half ? 7 : 12}mm }`
    document.head.append(style)
    document.body.classList.add('print-po')
    return () => { style.remove(); document.body.classList.remove('print-po') }
  }, [half])
  return <>
    <Check checked={half} onChange={setHalf}>Half Page</Check>
    <Btn onClick={() => window.print()}>Print</Btn>
    {createPortal(<div className={half ? 'print-sheet half' : 'print-sheet'} aria-hidden="true"><PoSheet o={o} /></div>, document.body)}
  </>
}
