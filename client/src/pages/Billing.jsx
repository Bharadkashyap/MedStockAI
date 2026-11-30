import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Minus, Plus, ReceiptText, ScanSearch, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useFetch } from '../api/hooks';
import { useAuth } from '../context/AuthContext';
import InvoiceView from '../components/InvoiceView';
import Modal from '../components/Modal';
import { Badge, EmptyState, Input, Note, PageHeader, PageLoader, Spinner } from '../components/ui';
import { expiryText, fmtDate, money, newKey } from '../utils/format';

// Mirrors the server's FEFO allocation so the cashier sees exactly which batches will be used
function allocate(batches, qty) {
  let remaining = qty;
  const out = [];
  for (const b of batches) {
    if (remaining <= 0) break;
    const take = Math.min(b.quantity, remaining);
    out.push({ batch: b, qty: take });
    remaining -= take;
  }
  return { lines: out, short: remaining };
}

export default function Billing() {
  const { can } = useAuth();
  const meds = useFetch('/medicines', { sellable: 'true' });
  const [q, setQ] = useState('');
  const [cart, setCart] = useState([]); // [{ med, qty, batches }]
  const [customer, setCustomer] = useState({ name: '', phone: '' });
  const [discount, setDiscount] = useState('');
  const [payment, setPayment] = useState('cash');
  const [busy, setBusy] = useState(false);
  const [invoice, setInvoice] = useState(null);
  const key = useRef(newKey());
  const searchRef = useRef(null);

  useEffect(() => { searchRef.current?.focus(); }, []);

  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    return (meds.data || []).filter((m) => `${m.name} ${m.genericName || ''} ${m.barcode || ''} ${m.strength || ''}`.toLowerCase().includes(t)).slice(0, 8);
  }, [q, meds.data]);

  const add = async (m) => {
    setQ('');
    searchRef.current?.focus();
    const existing = cart.find((c) => c.med._id === m._id);
    if (existing) return setCart(cart.map((c) => (c.med._id === m._id ? { ...c, qty: c.qty + 1 } : c)));
    try {
      const batches = (await api.get(`/stock/fefo/${m._id}`)).data.data;
      setCart((c) => [...c, { med: m, qty: 1, batches }]);
    } catch (e) { toast.error(errMsg(e)); }
  };
  const setQty = (id, qty) => setCart(cart.map((c) => (c.med._id === id ? { ...c, qty: Math.max(1, Math.floor(qty) || 1) } : c)));
  const remove = (id) => setCart(cart.filter((c) => c.med._id !== id));

  const priced = cart.map((c) => {
    const { lines, short } = allocate(c.batches, c.qty);
    return { ...c, lines, short, total: lines.reduce((s, l) => s + l.qty * (l.batch.mrp || c.med.mrp), 0) };
  });
  const subtotal = priced.reduce((s, c) => s + c.total, 0);
  const disc = Math.min(Math.max(Number(discount) || 0, 0), subtotal);
  const total = subtotal - disc;
  const hasShort = priced.some((c) => c.short > 0);

  const submit = async () => {
    if (!cart.length) return toast.error('Add at least one medicine');
    if (hasShort) return toast.error('Reduce quantities that are above available stock');
    if (customer.phone && !/^[0-9+() -]{7,15}$/.test(customer.phone.trim())) return toast.error('Enter a valid customer phone number');
    setBusy(true);
    try {
      const r = await api.post('/sales', {
        items: cart.map((c) => ({ medicineId: c.med._id, quantity: c.qty })), customerName: customer.name, customerPhone: customer.phone,
        discount: disc, paymentMethod: payment, idempotencyKey: key.current,
      });
      setInvoice(r.data.data);
      toast.success(r.data.message);
      key.current = newKey(); // a new bill needs a new key
      setCart([]); setCustomer({ name: '', phone: '' }); setDiscount('');
      meds.reload();
    } catch (e) {
      toast.error(errMsg(e));
      meds.reload();
      // refresh batch info for the cart in case stock changed
      cart.forEach(async (c) => { try { const b = (await api.get(`/stock/fefo/${c.med._id}`)).data.data; setCart((cur) => cur.map((x) => (x.med._id === c.med._id ? { ...x, batches: b } : x))); } catch { /* ignore */ } });
    } finally { setBusy(false); }
  };

  if (!can('billing')) return <Note tone="amber">Your account is not allowed to create bills. Ask the pharmacy owner to enable billing.</Note>;
  if (meds.loading) return <PageLoader />;

  return (
    <>
      <PageHeader title="New bill" subtitle="Search or scan a medicine. Batches are picked automatically, earliest expiry first, and expired stock can never be sold." />
      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <div className="card relative p-4">
            <div className="relative">
              <ScanSearch className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-400" />
              <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && results[0] && add(results[0])}
                className="input !py-3 pl-10 text-base" placeholder="Type a medicine name or scan a barcode, then press Enter…" aria-label="Search medicine to add" />
            </div>
            {q.trim() && (
              <div className="mt-3 max-h-80 divide-y divide-ink-100 overflow-y-auto rounded-lg border border-ink-100">
                {results.length === 0 && <p className="p-4 text-sm text-ink-500">No sellable medicine matches “{q}”. It may be out of stock or expired.</p>}
                {results.map((m) => (
                  <button key={m._id} onClick={() => add(m)} className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-brand-50">
                    <div><p className="text-sm font-semibold text-ink-900">{m.name} <span className="font-normal text-ink-500">{m.strength}</span></p><p className="text-xs text-ink-500">{m.genericName} · next expiry {fmtDate(m.stock.nextExpiry)}</p></div>
                    <div className="text-right"><p className="text-sm font-bold">{money(m.mrp)}</p><p className="text-xs text-ink-500">{m.stock.sellable} {m.unit}(s)</p></div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="card overflow-hidden">
            {priced.length === 0 ? <EmptyState icon={ReceiptText} title="The bill is empty" text="Search for a medicine above to add it." /> : (
              <ul className="divide-y divide-ink-100">
                {priced.map((c) => (
                  <li key={c.med._id} className="p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-[180px] flex-1">
                        <p className="font-semibold text-ink-900">{c.med.name} <span className="font-normal text-ink-500">{c.med.strength}</span></p>
                        <p className="text-xs text-ink-500">{money(c.med.mrp)} per {c.med.unit} · {c.med.stock.sellable} available</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button className="btn btn-outline btn-sm !px-2" onClick={() => setQty(c.med._id, c.qty - 1)} aria-label="Decrease"><Minus className="h-4 w-4" /></button>
                        <input type="number" min="1" value={c.qty} onChange={(e) => setQty(c.med._id, Number(e.target.value))} className="input !w-16 text-center" aria-label="Quantity" />
                        <button className="btn btn-outline btn-sm !px-2" onClick={() => setQty(c.med._id, c.qty + 1)} aria-label="Increase"><Plus className="h-4 w-4" /></button>
                      </div>
                      <p className="w-24 text-right font-bold">{money(c.total)}</p>
                      <button className="btn btn-ghost btn-sm text-red-600" onClick={() => remove(c.med._id)} aria-label="Remove"><Trash2 className="h-4 w-4" /></button>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                      {c.lines.map((l, i) => (
                        <span key={l.batch._id} className="inline-flex items-center gap-1 rounded-md bg-teal-50 px-2 py-1 font-medium text-teal-800">
                          {i === 0 && <Badge tone="teal" className="!py-0">FEFO</Badge>} {l.qty} from batch {l.batch.batchNumber} · {expiryText(l.batch.daysLeft, l.batch.status)}
                        </span>
                      ))}
                      {c.short > 0 && <span className="rounded-md bg-red-50 px-2 py-1 font-semibold text-red-700">Only {c.med.stock.sellable} available: reduce by {c.short}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="card h-fit space-y-4 p-5 xl:sticky xl:top-24">
          <h3 className="font-bold text-ink-800">Bill summary</h3>
          <Input label="Customer name" placeholder="Walk-in customer" value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} />
          <Input label="Phone" value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} />
          <div>
            <p className="label">Payment method</p>
            <div className="grid grid-cols-3 gap-2">
              {['cash', 'upi', 'card'].map((p) => <button key={p} onClick={() => setPayment(p)} className={`rounded-lg border px-3 py-2 text-sm font-semibold capitalize ${payment === p ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-ink-200 text-ink-600 hover:bg-ink-50'}`}>{p}</button>)}
            </div>
          </div>
          <Input label="Discount (₹)" type="number" min="0" value={discount} onChange={(e) => setDiscount(e.target.value)} />
          <div className="space-y-1.5 border-t border-dashed border-ink-200 pt-4 text-sm">
            <div className="flex justify-between text-ink-600"><span>Subtotal</span><span>{money(subtotal)}</span></div>
            {disc > 0 && <div className="flex justify-between text-ink-600"><span>Discount</span><span>−{money(disc)}</span></div>}
            <div className="flex justify-between text-lg font-extrabold"><span>Total</span><span>{money(total)}</span></div>
            <p className="text-xs text-ink-500">GST is already included in MRP.</p>
          </div>
          <button className="btn btn-teal w-full py-3 text-base" onClick={submit} disabled={busy || !cart.length || hasShort}>{busy ? <Spinner className="h-5 w-5 text-white" /> : <CheckCircle2 className="h-5 w-5" />} Complete sale</button>
        </div>
      </div>

      <Modal open={!!invoice} onClose={() => setInvoice(null)} size="md" title="Sale completed" subtitle="Stock has been deducted from the batches shown below."
        footer={<button className="btn btn-primary" onClick={() => { setInvoice(null); searchRef.current?.focus(); }}>Start next bill</button>}>
        {invoice && <InvoiceView sale={invoice} />}
      </Modal>
    </>
  );
}
