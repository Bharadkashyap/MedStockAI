import { useState } from 'react';
import { IndianRupee, ReceiptText, ShoppingBag } from 'lucide-react';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import DataTable from '../../components/DataTable';
import InvoiceView from '../../components/InvoiceView';
import Modal from '../../components/Modal';
import { Badge, PageHeader, StatCard } from '../../components/ui';
import { daysAgoInput, fmtDateTime, money, toInputDate } from '../../utils/format';
import toast from 'react-hot-toast';

export default function Sales() {
  const { isAdmin } = useAuth();
  const [from, setFrom] = useState(daysAgoInput(7));
  const [to, setTo] = useState(toInputDate(new Date()));
  const [pay, setPay] = useState('');
  const { data, loading, reload } = useFetch('/sales', { from, to, paymentMethod: pay, limit: 1000 });
  const [open, setOpen] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  const view = async (s) => { try { setOpen((await api.get(`/sales/${s._id}`)).data.data); } catch (e) { toast.error(errMsg(e)); } };
  const rows = data || [];
  const activeRows = rows.filter((r) => r.status !== 'cancelled');
  const revenue = activeRows.reduce((s, r) => s + r.total, 0);
  const units = activeRows.reduce((s, r) => s + r.items.reduce((a, i) => a + i.quantity, 0), 0);

  const handleCancelSale = async () => {
    if (!open) return;
    const reason = window.prompt('Reason for cancelling this bill (stock will be restored to original batches):', 'Patient return / billing error');
    if (reason === null) return;
    setCancelling(true);
    try {
      const res = await api.post(`/sales/${open._id}/cancel`, { reason });
      toast.success(res.data.message || 'Bill cancelled and stock restored');
      setOpen(res.data.data);
      reload?.();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setCancelling(false);
    }
  };

  const formatSaleUnits = (items = []) => {
    const baseTotal = items.reduce((a, i) => a + i.quantity, 0);
    const hasMixedOrLoose = items.some((i) => i.billingUnit === 'tablet' || (i.billingUnit === 'strip' && i.unitsPerStrip > 1));
    if (!hasMixedOrLoose) return baseTotal;
    const strips = items.filter((i) => i.billingUnit === 'strip').reduce((a, i) => a + (i.billedQuantity ?? 0), 0);
    const tabs = items.filter((i) => i.billingUnit === 'tablet').reduce((a, i) => a + (i.billedQuantity ?? i.quantity), 0);
    const parts = [];
    if (strips > 0) parts.push(`${strips} strip${strips === 1 ? '' : 's'}`);
    if (tabs > 0) parts.push(`${tabs} tab${tabs === 1 ? '' : 's'}`);
    return (
      <span>
        <span className="font-medium text-ink-800">{parts.join(' + ') || baseTotal}</span>
        {strips > 0 && <span className="block text-[11px] text-ink-400">({baseTotal} base)</span>}
      </span>
    );
  };

  const columns = [
    { key: 'invoiceNumber', header: 'Invoice', cell: (s) => <span className="font-mono text-[13px] font-semibold">{s.invoiceNumber}</span> },
    { key: 'createdAt', header: 'Date', accessor: (s) => s.createdAt, cell: (s) => fmtDateTime(s.createdAt) },
    { key: 'customerName', header: 'Customer' },
    { key: 'items', header: 'Items Sold', align: 'right', accessor: (s) => s.items.reduce((a, i) => a + i.quantity, 0), cell: (s) => formatSaleUnits(s.items) },
    { key: 'paymentMethod', header: 'Payment', cell: (s) => <Badge tone={s.paymentMethod === 'cash' ? 'gray' : 'blue'}>{s.paymentMethod.toUpperCase()}</Badge> },
    { key: 'status', header: 'Status', cell: (s) => <Badge tone={s.status === 'cancelled' ? 'red' : 'green'}>{(s.status || 'completed').toUpperCase()}</Badge> },
    ...(isAdmin ? [{ key: 'soldBy', header: 'Sold by', accessor: (s) => s.soldBy?.name }] : []),
    { key: 'total', header: 'Total', align: 'right', cell: (s) => <b className={s.status === 'cancelled' ? 'line-through text-ink-400' : ''}>{money(s.total)}</b> },
  ];

  return (
    <>
      <PageHeader title="Sales history" subtitle={isAdmin ? 'All bills created in your pharmacy.' : 'Bills you created.'} />
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <StatCard icon={IndianRupee} label="Revenue in range" value={money(revenue)} />
        <StatCard icon={ReceiptText} tone="teal" label="Active Bills" value={activeRows.length} />
        <StatCard icon={ShoppingBag} tone="purple" label="Units sold" value={units} />
      </div>
      <DataTable columns={columns} rows={rows} loading={loading} exportName="sales" onRowClick={view} searchPlaceholder="Search invoice or customer…" emptyTitle="No bills in this range" emptyText="Try a wider date range."
        toolbar={<>
          <input type="date" className="input !w-auto" value={from} max={to} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
          <span className="text-sm text-ink-400">to</span>
          <input type="date" className="input !w-auto" value={to} min={from} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
          <select className="input !w-auto" value={pay} onChange={(e) => setPay(e.target.value)} aria-label="Payment filter"><option value="">All payments</option><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option></select>
        </>} />
      <Modal open={!!open} onClose={() => setOpen(null)} title="Invoice" size="md">
        {open && (
          <div>
            <InvoiceView sale={open} />
            {open.status !== 'cancelled' && (
              <div className="mt-4 flex justify-end border-t border-ink-100 pt-3">
                <button
                  type="button"
                  className="btn btn-sm btn-outline text-red-600 hover:bg-red-50 hover:border-red-300"
                  disabled={cancelling}
                  onClick={handleCancelSale}
                >
                  {cancelling ? 'Cancelling…' : 'Cancel Bill & Restore Stock'}
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
