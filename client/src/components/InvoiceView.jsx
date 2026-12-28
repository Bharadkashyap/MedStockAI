import { Printer } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { fmtDate, fmtDateTime, money } from '../utils/format';
import { formatInvoiceLineDisplay } from '../utils/billingPricing';

export default function InvoiceView({ sale }) {
  const { settings } = useAuth();
  return (
    <div>
      <div id="invoice-print" className="rounded-xl border border-ink-200 bg-white p-6 text-sm">
        {sale.status === 'cancelled' && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-center">
            <p className="font-bold text-red-700">THIS INVOICE HAS BEEN CANCELLED</p>
            <p className="text-xs text-red-600">
              Stock was restored to batches on {fmtDateTime(sale.cancelledAt)}{sale.cancelReason ? ` · Reason: ${sale.cancelReason}` : ''}
            </p>
          </div>
        )}
        <div className="mb-4 flex justify-between gap-4 border-b border-dashed border-ink-200 pb-4">
          <div>
            <p className="text-lg font-extrabold text-ink-900">{settings?.pharmacyName}</p>
            <p className="text-xs text-ink-500">{settings?.address}</p>
            <p className="text-xs text-ink-500">{settings?.phone && `Ph: ${settings.phone}`} {settings?.gstin && `· GSTIN: ${settings.gstin}`}</p>
          </div>
          <div className="text-right"><p className="font-bold">{sale.invoiceNumber}</p><p className="text-xs text-ink-500">{fmtDateTime(sale.createdAt)}</p><p className="text-xs text-ink-500">{sale.paymentMethod.toUpperCase()}</p></div>
        </div>
        <p className="mb-3 text-xs text-ink-600">Customer: <b>{sale.customerName}</b> {sale.customerPhone && `· ${sale.customerPhone}`}</p>
        <table className="w-full text-xs tabular-nums">
          <thead><tr className="border-b border-ink-200 text-left text-[11px] uppercase tracking-wider text-ink-500"><th className="py-2">Medicine / Pack</th><th>Batch</th><th>Exp</th><th className="text-right">Unit &amp; Qty</th><th className="text-right">Rate</th><th className="text-right">Amount</th></tr></thead>
          <tbody>{sale.items.map((l, i) => {
            const fmt = formatInvoiceLineDisplay(l);
            return (
              <tr key={i} className="border-b border-ink-100">
                <td className="py-2 font-medium text-ink-900">
                  <span>{l.medicineName}</span>
                  {fmt.packLabel && (
                    <span className="block text-[10px] font-normal text-ink-400">
                      {fmt.packLabel}
                    </span>
                  )}
                </td>
                <td className="font-mono text-[11px]">{l.batchNumber}</td>
                <td>{fmtDate(l.expiryDate)}</td>
                <td className="text-right">{fmt.displayQty}</td>
                <td className="text-right">{money(fmt.rate)}</td>
                <td className="text-right font-medium text-ink-900">{money(fmt.lineTotal)}</td>
              </tr>
            );
          })}</tbody>
        </table>
        <div className="mt-4 ml-auto w-60 space-y-1.5 text-xs tabular-nums">
          <div className="flex justify-between text-ink-600"><span>Subtotal</span><span>{money(sale.subtotal)}</span></div>
          {sale.discount > 0 && <div className="flex justify-between text-ink-600"><span>Discount</span><span>−{money(sale.discount)}</span></div>}
          <div className="flex justify-between text-ink-500"><span>GST included</span><span>{money(sale.gstAmount)}</span></div>
          <div className="flex justify-between border-t border-ink-200 pt-2 text-base font-bold text-ink-900"><span>Total</span><span>{money(sale.total)}</span></div>
        </div>
        <p className="mt-5 text-center text-[11px] text-ink-400">Prices are inclusive of GST. Medicines once sold are not returnable unless damaged. Thank you!</p>
      </div>
      <button className="btn btn-outline mt-4" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print bill</button>
    </div>
  );
}
