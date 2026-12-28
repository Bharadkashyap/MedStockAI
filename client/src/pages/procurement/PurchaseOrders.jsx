import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Ban, PackageCheck, Pencil, Plus, Send, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import DataTable from '../../components/DataTable';
import Modal, { ConfirmDialog } from '../../components/Modal';
import { Badge, Input, Note, PageHeader, SearchableSelect, Select, Spinner, Tabs, Textarea } from '../../components/ui';
import { fmtDate, money, toInputDate } from '../../utils/format';
import { handleDecimalKeyDown, handleNumericKeyDown } from '../../utils/validation';

const TONE = { draft: 'gray', ordered: 'blue', receiving: 'amber', received: 'green', cancelled: 'red' };
const blankItem = () => ({ medicine: '', quantity: '', unitPrice: '' });

export default function PurchaseOrders() {
  const loc = useLocation();
  const nav = useNavigate();
  const orders = useFetch('/purchase-orders');
  const suppliers = useFetch('/suppliers');
  const meds = useFetch('/medicines');
  const [tab, setTab] = useState('all');
  const [form, setForm] = useState(null); // { id?, supplier, expectedDate, notes, items[] }
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState(null);
  const [receive, setReceive] = useState(null);
  const [confirm, setConfirm] = useState(null); // { kind, po }

  // Arriving from Low Stock / AI Insights with suggested items
  useEffect(() => {
    const pre = loc.state?.prefill;
    if (pre && meds.data) {
      setErrors({});
      setForm({ supplier: loc.state.supplier || '', expectedDate: '', notes: 'Created from reorder suggestions', items: pre.map((p) => ({ medicine: p.medicine, quantity: p.quantity, unitPrice: p.unitPrice ?? Math.round((meds.data.find((m) => m._id === p.medicine)?.mrp || 0) * 0.75 * 100) / 100 })) });
      nav('/purchase-orders', { replace: true, state: null });
    }
  }, [loc.state, meds.data]); // eslint-disable-line

  const rows = (orders.data || []).filter((o) => tab === 'all' || o.status === tab);
  const count = (s) => (orders.data || []).filter((o) => o.status === s).length;
  const total = form ? form.items.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unitPrice) || 0), 0) : 0;

  const openNew = () => { setErrors({}); setForm({ supplier: '', expectedDate: '', notes: '', items: [blankItem()] }); };
  const openEdit = (po) => {
    setView(null); setErrors({});
    setForm({ id: po._id, supplier: po.supplier._id, expectedDate: po.expectedDate ? toInputDate(po.expectedDate) : '', notes: po.notes || '', items: po.items.map((i) => ({ medicine: i.medicine._id, quantity: i.quantity, unitPrice: i.unitPrice })) });
  };
  const setItem = (idx, k, v) => setForm({ ...form, items: form.items.map((it, i) => (i === idx ? { ...it, [k]: v, ...(k === 'medicine' && !it.unitPrice ? { unitPrice: Math.round((meds.data.find((m) => m._id === v)?.mrp || 0) * 0.75 * 100) / 100 } : {}) } : it)) });

  const save = async (status) => {
    const er = {};
    if (!form.supplier) er.supplier = 'Choose a supplier';
    const ids = form.items.map((i) => i.medicine);
    if (form.items.some((i) => !i.medicine || !(Number(i.quantity) >= 1) || !Number.isInteger(Number(i.quantity)) || Number(i.unitPrice) < 0 || i.unitPrice === '')) er.items = 'Every line needs a medicine, a whole quantity of 1 or more, and a price';
    else if (new Set(ids).size !== ids.length) er.items = 'The same medicine appears twice. Combine the quantities.';
    setErrors(er);
    if (Object.keys(er).length) return;
    setSaving(true);
    try {
      const body = { supplier: form.supplier, expectedDate: form.expectedDate || undefined, notes: form.notes, items: form.items.map((i) => ({ medicine: i.medicine, quantity: Number(i.quantity), unitPrice: Number(i.unitPrice) })), status };
      const r = form.id ? await api.put(`/purchase-orders/${form.id}`, body) : await api.post('/purchase-orders', body);
      if (form.id && status === 'ordered') await api.patch(`/purchase-orders/${form.id}/status`, { status: 'ordered' });
      toast.success(form.id ? 'Purchase order updated' : r.data.message);
      setForm(null); orders.reload();
    } catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };

  const openView = async (o) => { try { setView((await api.get(`/purchase-orders/${o._id}`)).data.data); } catch (e) { toast.error(errMsg(e)); } };
  const doConfirm = async () => {
    const { kind, po } = confirm;
    try {
      if (kind === 'delete') await api.delete(`/purchase-orders/${po._id}`);
      else await api.patch(`/purchase-orders/${po._id}/status`, { status: kind });
      toast.success(kind === 'ordered' ? 'Order placed with supplier' : kind === 'cancelled' ? 'Order cancelled' : 'Draft deleted');
      setView(null); orders.reload();
    } catch (e) { toast.error(errMsg(e)); }
    setConfirm(null);
  };

  const openReceive = (po) => {
    setView(null);
    setReceive({
      po,
      lines: po.items.map((i) => {
        const allowLooseSale = Boolean(i.medicine.allowLooseSale);
        const unitsPerStrip = Number(i.medicine.unitsPerStrip) || 1;
        const stripMrp = Number(i.medicine.stripSellingPrice ?? i.medicine.mrp) || 0;
        const unitMrp = allowLooseSale
          ? Number(i.medicine.tabletSellingPrice ?? (stripMrp / unitsPerStrip).toFixed(2))
          : Number(i.medicine.mrp) || 0;
        return {
          itemId: i._id,
          name: i.medicine.name,
          allowLooseSale,
          baseUnit: i.medicine.baseUnit || 'Tablet',
          unitsPerStrip,
          stripMrp,
          unitMrp,
          entryUnit: 'unit',
          ordered: i.quantity,
          receivedQuantity: i.quantity,
          batchNumber: '',
          expiryDate: '',
          mrp: unitMrp,
        };
      }),
      busy: false,
    });
  };
  const submitReceive = async () => {
    for (const l of receive.lines) {
      if (Number(l.receivedQuantity) === 0) continue;
      if (!l.batchNumber.trim() || !l.expiryDate) return toast.error(`Enter batch number and expiry for ${l.name}`);
      if (l.expiryDate <= toInputDate(new Date())) return toast.error(`${l.name}: expiry date must be in the future`);
    }
    setReceive({ ...receive, busy: true });
    try {
      const r = await api.post(`/purchase-orders/${receive.po._id}/receive`, {
        items: receive.lines.map((l) => ({
          itemId: l.itemId,
          receivedQuantity: Number(l.receivedQuantity),
          entryUnit: l.allowLooseSale ? l.entryUnit : 'unit',
          batchNumber: l.batchNumber,
          expiryDate: l.expiryDate,
          mrp: l.mrp,
        })),
      });
      toast.success(r.data.message);
      setReceive(null); orders.reload();
    } catch (e) { toast.error(errMsg(e)); setReceive((x) => ({ ...x, busy: false })); }
  };
  const setLine = (i, k, v) =>
    setReceive({
      ...receive,
      lines: receive.lines.map((l, x) => {
        if (x !== i) return l;
        if (k === 'entryUnit' && l.allowLooseSale) {
          return { ...l, entryUnit: v, mrp: v === 'strip' ? l.stripMrp : l.unitMrp };
        }
        return { ...l, [k]: v };
      }),
    });

  const columns = [
    { key: 'poNumber', header: 'PO number', cell: (o) => <span className="font-mono text-[13px] font-semibold">{o.poNumber}</span> },
    { key: 'supplier', header: 'Supplier', accessor: (o) => o.supplier?.name },
    { key: 'createdAt', header: 'Created', accessor: (o) => o.createdAt, cell: (o) => fmtDate(o.createdAt) },
    { key: 'items', header: 'Lines', align: 'right', accessor: (o) => o.items.length },
    { key: 'totalAmount', header: 'Amount', align: 'right', cell: (o) => <b>{money(o.totalAmount)}</b> },
    { key: 'status', header: 'Status', cell: (o) => <Badge tone={TONE[o.status]} className="capitalize">{o.status}</Badge> },
  ];

  return (
    <>
      <PageHeader title="Purchase orders" subtitle="Order from suppliers and receive deliveries. Receiving an order creates batches and updates stock automatically." actions={<button className="btn btn-primary" onClick={openNew}><Plus className="h-4 w-4" /> New order</button>} />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ value: 'all', label: 'All', count: orders.data?.length }, { value: 'draft', label: 'Draft', count: count('draft') }, { value: 'ordered', label: 'Ordered', count: count('ordered') }, { value: 'received', label: 'Received', count: count('received') }, { value: 'cancelled', label: 'Cancelled', count: count('cancelled') }]} /></div>
      <DataTable columns={columns} rows={rows} loading={orders.loading} exportName="purchase-orders" onRowClick={openView} emptyTitle="No purchase orders" emptyText="Create an order, or start from the AI reorder suggestions." emptyAction={<button className="btn btn-primary btn-sm" onClick={openNew}>New order</button>} />

      {/* create / edit */}
      <Modal open={!!form} onClose={() => setForm(null)} size="xl" title={form?.id ? 'Edit draft order' : 'New purchase order'}
        footer={<><button className="btn btn-outline" onClick={() => setForm(null)}>Cancel</button><button className="btn btn-outline" disabled={saving} onClick={() => save('draft')}>Save as draft</button><button className="btn btn-primary" disabled={saving} onClick={() => save('ordered')}>{saving ? <Spinner className="h-4 w-4 text-white" /> : <Send className="h-4 w-4" />}Place order</button></>}>
        {form && (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <SearchableSelect
                label="Supplier *"
                value={form.supplier}
                error={errors.supplier}
                options={(suppliers.data || [])
                  .filter((s) => s.isActive)
                  .map((s) => ({ value: s._id, label: `${s.name} (${s.leadTimeDays}d lead)` }))}
                onChange={(val) => {
                  setForm({ ...form, supplier: val });
                  if (errors.supplier) setErrors((prev) => ({ ...prev, supplier: '' }));
                }}
                placeholder="Search or select supplier..."
              />
              <Input label="Expected delivery" type="date" min={toInputDate(new Date())} value={form.expectedDate} onChange={(e) => setForm({ ...form, expectedDate: e.target.value })} />
              <Textarea label="Notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
            <div>
              <p className="label">Medicines *</p>
              <div className="space-y-2">
                {form.items.map((it, i) => (
                  <div key={i} className="flex flex-col gap-2 rounded-xl border border-ink-100 bg-ink-50/50 p-2.5 sm:grid sm:grid-cols-[1fr_110px_130px_90px_32px] sm:items-center sm:gap-2 sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0">
                    <SearchableSelect
                      value={it.medicine}
                      options={(meds.data || []).map((m) => ({ value: m._id, label: `${m.name}${m.strength ? ' ' + m.strength : ''}` }))}
                      onChange={(val) => setItem(i, 'medicine', val)}
                      placeholder="Select medicine…"
                      className="min-w-0"
                    />
                    <div className="grid grid-cols-2 gap-2 sm:contents">
                      <input
                        className="input"
                        placeholder="Qty"
                        value={it.quantity}
                        onKeyDown={handleNumericKeyDown}
                        onChange={(e) => setItem(i, 'quantity', e.target.value)}
                        aria-label="Quantity"
                      />
                      <input
                        className="input"
                        placeholder="Unit cost ₹"
                        value={it.unitPrice}
                        onKeyDown={handleDecimalKeyDown}
                        onChange={(e) => setItem(i, 'unitPrice', e.target.value)}
                        aria-label="Unit cost"
                      />
                    </div>
                    <div className="flex items-center justify-between sm:contents">
                      <p className="text-sm font-semibold text-ink-700 sm:text-right">{money((Number(it.quantity) || 0) * (Number(it.unitPrice) || 0))}</p>
                      <button className="btn btn-ghost !p-1.5 text-red-600 sm:text-ink-600" disabled={form.items.length === 1} onClick={() => setForm({ ...form, items: form.items.filter((_, x) => x !== i) })} aria-label="Remove line"><X className="h-4 w-4" /></button>
                    </div>
                  </div>
                ))}
              </div>
              {errors.items && <p className="mt-2 text-xs font-medium text-red-600">{errors.items}</p>}
              <div className="mt-3 flex items-center justify-between">
                <button className="btn btn-outline btn-sm" onClick={() => setForm({ ...form, items: [...form.items, blankItem()] })}><Plus className="h-4 w-4" /> Add line</button>
                <p className="text-lg font-extrabold">Total {money(total)}</p>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* details */}
      <Modal open={!!view} onClose={() => setView(null)} size="lg" title={view?.poNumber} subtitle={view && `${view.supplier?.name} · created ${fmtDate(view.createdAt)} by ${view.createdBy?.name || '-'}`}
        footer={view && <>
          {view.status === 'draft' && <><button className="btn btn-outline text-red-600" onClick={() => setConfirm({ kind: 'delete', po: view })}><Trash2 className="h-4 w-4" />Delete</button><button className="btn btn-outline" onClick={() => openEdit(view)}><Pencil className="h-4 w-4" />Edit</button><button className="btn btn-primary" onClick={() => setConfirm({ kind: 'ordered', po: view })}><Send className="h-4 w-4" />Place order</button></>}
          {view.status === 'ordered' && <><button className="btn btn-outline text-red-600" onClick={() => setConfirm({ kind: 'cancelled', po: view })}><Ban className="h-4 w-4" />Cancel order</button><button className="btn btn-teal" onClick={() => openReceive(view)}><PackageCheck className="h-4 w-4" />Receive delivery</button></>}
        </>}>
        {view && <>
          <div className="mb-4 flex flex-wrap gap-3 text-sm"><Badge tone={TONE[view.status]} className="capitalize">{view.status}</Badge>{view.expectedDate && <span className="text-ink-500">Expected {fmtDate(view.expectedDate)}</span>}{view.receivedAt && <span className="text-ink-500">Received {fmtDate(view.receivedAt)}</span>}</div>
          <table className="w-full text-sm"><thead><tr><th className="th">Medicine</th><th className="th text-right">Ordered</th><th className="th text-right">Unit cost</th><th className="th text-right">Line total</th><th className="th">Received batch</th></tr></thead>
            <tbody>{view.items.map((i) => <tr key={i._id}><td className="td font-semibold">{i.medicine?.name} {i.medicine?.strength}</td><td className="td text-right">{i.quantity}</td><td className="td text-right">{money(i.unitPrice)}</td><td className="td text-right">{money(i.quantity * i.unitPrice)}</td><td className="td text-xs">{i.batchNumber ? `${i.batchNumber} · ${i.receivedQuantity} received · exp ${fmtDate(i.expiryDate)}` : '-'}</td></tr>)}</tbody></table>
          <p className="mt-4 text-right text-lg font-extrabold">Total {money(view.totalAmount)}</p>
          {view.notes && <p className="mt-2 text-sm text-ink-500">Notes: {view.notes}</p>}
        </>}
      </Modal>

      {/* receive */}
      <Modal open={!!receive} onClose={() => !receive.busy && setReceive(null)} size="xl" title={`Receive ${receive?.po.poNumber}`} subtitle="Enter the batch number and expiry printed on each pack. Set a quantity to 0 to skip a line."
        footer={<><button className="btn btn-outline" onClick={() => setReceive(null)} disabled={receive?.busy}>Cancel</button><button className="btn btn-teal" onClick={submitReceive} disabled={receive?.busy}>{receive?.busy ? <Spinner className="h-4 w-4 text-white" /> : <PackageCheck className="h-4 w-4" />}Confirm and add to stock</button></>}>
        {receive && <>
          <div className="mb-4"><Note tone="teal">Stock is updated once, when you confirm. The order cannot be received a second time.</Note></div>
          <div className="space-y-3">
            {receive.lines.map((l, i) => (
              <div key={l.itemId} className="rounded-lg border border-ink-100 p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-bold">
                    {l.name} <span className="font-normal text-ink-500">· ordered {l.ordered}</span>
                  </p>
                  {l.allowLooseSale && (
                    <div className="flex items-center gap-2 text-xs">
                      <label className="font-medium text-ink-600">Receive as:</label>
                      <select
                        className="input !h-8 !py-1 !text-xs !w-auto"
                        value={l.entryUnit}
                        onChange={(e) => setLine(i, 'entryUnit', e.target.value)}
                      >
                        <option value="unit">{l.baseUnit}s (base unit)</option>
                        <option value="strip">Strips ({l.unitsPerStrip} {l.baseUnit.toLowerCase()}s/strip)</option>
                      </select>
                    </div>
                  )}
                </div>
                <div className="grid gap-2 sm:grid-cols-4">
                  <Input
                    label={l.allowLooseSale && l.entryUnit === 'strip' ? `Received strips` : 'Received qty'}
                    type="number"
                    min="0"
                    value={l.receivedQuantity}
                    onChange={(e) => setLine(i, 'receivedQuantity', e.target.value)}
                  />
                  <Input label="Batch number" value={l.batchNumber} onChange={(e) => setLine(i, 'batchNumber', e.target.value)} />
                  <Input label="Expiry date" type="date" min={toInputDate(Date.now() + 86400000)} value={l.expiryDate} onChange={(e) => setLine(i, 'expiryDate', e.target.value)} />
                  <Input
                    label={l.allowLooseSale && l.entryUnit === 'strip' ? 'Strip MRP (₹)' : 'MRP (₹)'}
                    type="number"
                    min="0"
                    step="0.01"
                    value={l.mrp}
                    onChange={(e) => setLine(i, 'mrp', e.target.value)}
                  />
                </div>
                {l.allowLooseSale && l.entryUnit === 'strip' && Number(l.receivedQuantity) > 0 && (
                  <p className="mt-1.5 text-xs text-brand-700">
                    Converts to <b>{Number(l.receivedQuantity) * l.unitsPerStrip}</b> {l.baseUnit.toLowerCase()}s in batch inventory.
                  </p>
                )}
              </div>
            ))}
          </div>
        </>}
      </Modal>

      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} onConfirm={doConfirm} danger={confirm?.kind !== 'ordered'} confirmText={{ ordered: 'Place order', cancelled: 'Cancel order', delete: 'Delete draft' }[confirm?.kind]}
        title={{ ordered: 'Place this order?', cancelled: 'Cancel this order?', delete: 'Delete this draft?' }[confirm?.kind]}
        message={{ ordered: 'The order will be marked as sent to the supplier and counted as “on order” in AI reorder suggestions.', cancelled: 'The order will be cancelled. This cannot be undone.', delete: 'This draft will be permanently deleted.' }[confirm?.kind]} />
    </>
  );
}
