import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import DataTable from '../../components/DataTable';
import Modal from '../../components/Modal';
import { Badge, Input, Note, PageHeader, SearchableSelect, Select, Spinner, Textarea } from '../../components/ui';
import { fmtDate, fmtDateTime, money } from '../../utils/format';
import { handleNumericKeyDown } from '../../utils/validation';

const label = (s) => String(s || '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const EMPTY = { batchId: '', quantity: '', reason: 'damaged', note: '' };

export default function Disposals() {
  const { isPharmacist } = useAuth();
  const { data, loading, reload } = useFetch('/disposals');
  const batches = useFetch('/stock/batches', {}, isPharmacist);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const batch = (batches.data || []).find((b) => b._id === f.batchId);
  const totalQty = batch ? Number(batch.quantity) || 0 : 0;
  const reservedQty = batch ? Number(batch.reservedQuantity) || 0 : 0;
  const availQty = batch
    ? batch.availableQuantity !== undefined
      ? Number(batch.availableQuantity)
      : Math.max(0, totalQty - reservedQty)
    : 0;

  const removalQty = Number(f.quantity);
  const hasValidRemoval = Number.isInteger(removalQty) && removalQty > 0;
  const remainingQty = hasValidRemoval ? availQty - removalQty : availQty;

  const submit = async () => {
    const er = {};
    if (!f.batchId) er.batchId = 'Choose a batch';
    const q = Number(f.quantity);
    if (!Number.isInteger(q) || q < 1) {
      er.quantity = 'Enter a whole number above 0';
    } else if (batch && availQty <= 0) {
      er.quantity = 'No available units in this batch to report for disposal';
    } else if (batch && q > availQty) {
      er.quantity = `Cannot report ${q} units. Only ${availQty} available (${reservedQty} reserved)`;
    }
    setErrors(er);
    if (Object.keys(er).length) return;
    setSaving(true);
    try {
      await api.post('/disposals', { ...f, quantity: q });
      toast.success('Reported. Waiting for the Hospital Admin.');
      setOpen(false);
      setF(EMPTY);
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const tone = { pending: 'amber', approved: 'green', rejected: 'red' };
  const columns = [
    { key: 'item', header: 'Item', accessor: (d) => (d.kind === 'medicine' ? d.medicineName : d.unitNumber), cell: (d) => d.kind === 'medicine'
      ? <div><p className="font-semibold">{d.medicineName}</p><p className="text-xs text-ink-500">Batch {d.batchNumber} · {d.quantity} unit(s) · {money(d.valueAtCost)}</p></div>
      : <div><p className="font-semibold">Unit {d.unitNumber}</p><p className="text-xs text-ink-500">{d.bloodGroup} {d.component}</p></div> },
    { key: 'reason', header: 'Reason', cell: (d) => <div><Badge tone="amber">{label(d.reason)}</Badge>{d.note && <p className="mt-1 text-xs text-ink-500">{d.note}</p>}</div> },
    { key: 'createdAt', header: 'Reported', accessor: (d) => d.createdAt, cell: (d) => fmtDateTime(d.createdAt) },
    { key: 'status', header: 'Status', cell: (d) => <Badge tone={tone[d.status]}>{label(d.status)}</Badge> },
    { key: 'decision', header: 'Decision', sortable: false, accessor: (d) => d.decidedBy?.name || '', cell: (d) => (d.decidedBy ? <div className="text-xs"><p className="font-semibold">{d.decidedBy.name}</p>{d.decisionNote && <p className="text-ink-500">{d.decisionNote}</p>}</div> : <span className="text-xs text-ink-400">Awaiting</span>) },
  ];

  return (
    <>
      <PageHeader title={isPharmacist ? 'Report damaged / expired stock' : 'Quarantine & disposal'}
        subtitle="You report the problem; the Hospital Admin must approve before any stock is removed."
        actions={isPharmacist && <button className="btn btn-primary" onClick={() => { setOpen(true); setErrors({}); setF(EMPTY); }}><Plus className="h-4 w-4" /> Report stock</button>} />
      <div className="mb-4">
        {isPharmacist
          ? <Note tone="amber">Reported stock stays in your inventory (and is still counted) until the Hospital Admin approves the disposal. Expired batches are already blocked from sale.</Note>
          : <Note tone="teal">Blood units are sent to quarantine from <Link to="/blood" className="font-semibold underline">Blood Inventory</Link>. Quarantined units cannot be issued; the Hospital Admin finalises disposal here.</Note>}
      </div>
      <DataTable columns={columns} rows={data || []} loading={loading} exportName="disposal-reports" emptyTitle="No reports yet" emptyText="Reports you submit will be listed here with the admin's decision." />
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="md"
        title="Report stock for disposal"
        subtitle="Submit damaged, expired, or compromised stock for Hospital Admin approval."
        footer={
          <>
            <button className="btn btn-outline" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              onClick={submit}
              disabled={saving || !batch || availQty <= 0 || !hasValidRemoval || removalQty > availQty}
            >
              {saving && <Spinner className="h-4 w-4 text-white" />}
              Send for approval ({hasValidRemoval ? `${removalQty} units` : '0 units'})
            </button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <SearchableSelect
            className="sm:col-span-2"
            label="Batch *"
            value={f.batchId}
            error={errors.batchId}
            options={(batches.data || []).map((b) => {
              const bTot = Number(b.quantity) || 0;
              const bRes = Number(b.reservedQuantity) || 0;
              const bAvail = b.availableQuantity !== undefined ? b.availableQuantity : Math.max(0, bTot - bRes);
              return {
                value: b._id,
                label: `${b.medicine?.name || ''} ${b.medicine?.strength || ''} — Batch: ${b.batchNumber} | Available: ${bAvail} (Total: ${bTot}${bRes > 0 ? `, ${bRes} reserved` : ''}, exp ${fmtDate(b.expiryDate)})`,
              };
            })}
            onChange={(val) => {
              setF({ ...f, batchId: val, quantity: '' });
              setErrors((prev) => {
                const cp = { ...prev };
                delete cp.batchId;
                delete cp.quantity;
                return cp;
              });
            }}
            placeholder="Search or select batch…"
          />

          {batch && (
            <div className="sm:col-span-2 rounded-xl border border-ink-200 bg-ink-50/70 p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-ink-200/80 pb-2.5">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-ink-500">Selected Medicine</span>
                  <h4 className="text-sm font-bold text-ink-900">
                    {batch.medicine?.name}{' '}
                    <span className="font-normal text-ink-600">{batch.medicine?.strength}</span>
                  </h4>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-ink-500">Batch</span>
                  <p className="font-mono text-xs font-bold text-brand-700 bg-brand-50 px-1.5 py-0.5 rounded border border-brand-200">
                    {batch.batchNumber}
                  </p>
                </div>
              </div>

              <div className="mt-2.5 grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded bg-white p-2 border border-ink-100 shadow-sm">
                  <span className="block text-[10px] text-ink-500 uppercase">Total</span>
                  <span className="font-bold text-ink-800">{totalQty}</span>
                </div>
                <div className="rounded bg-white p-2 border border-ink-100 shadow-sm">
                  <span className="block text-[10px] text-ink-500 uppercase">Reserved</span>
                  <span className={`font-bold ${reservedQty > 0 ? 'text-amber-600' : 'text-ink-400'}`}>
                    {reservedQty}
                  </span>
                </div>
                <div className={`rounded p-2 border shadow-sm ${availQty > 0 ? 'bg-emerald-50 border-emerald-200 text-emerald-900 font-bold' : 'bg-rose-50 border-rose-200 text-rose-900 font-bold'}`}>
                  <span className="block text-[10px] uppercase">Available</span>
                  <span className="text-sm">{availQty}</span>
                </div>
              </div>

              {availQty <= 0 && (
                <p className="mt-2 text-xs text-rose-600 font-medium">
                  Zero available units in this batch. Cannot report for disposal.
                </p>
              )}
            </div>
          )}

          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <label className="font-semibold text-ink-700">Quantity to Dispose *</label>
              {batch && (
                <span className="text-ink-500 font-medium">
                  Max: <b className="text-ink-800">{availQty}</b> units
                </span>
              )}
            </div>
            <Input
              value={f.quantity}
              error={errors.quantity}
              disabled={!batch || availQty <= 0}
              onKeyDown={handleNumericKeyDown}
              onChange={(e) => {
                const val = e.target.value;
                setF({ ...f, quantity: val });
                if (batch && Number(val) > availQty) {
                  setErrors((prev) => ({ ...prev, quantity: `Max available is ${availQty}` }));
                } else {
                  setErrors((prev) => {
                    const cp = { ...prev };
                    delete cp.quantity;
                    return cp;
                  });
                }
              }}
              placeholder={batch ? `1 to ${availQty}` : 'Select a batch'}
            />
          </div>

          <Select label="Reason *" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}>
            <option value="damaged">Damaged</option>
            <option value="expired">Expired</option>
            <option value="other">Other</option>
          </Select>

          {/* Dynamic Remaining Quantity */}
          {batch && availQty > 0 && (
            <div className="sm:col-span-2 rounded-lg border border-ink-200 bg-surface-50 p-2.5 text-xs flex justify-between items-center">
              <span className="text-ink-600">
                Available: <b>{availQty}</b> | Reporting: <b>{hasValidRemoval ? removalQty : 0}</b>
              </span>
              <span className={`font-bold ${remainingQty < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                Remaining: {remainingQty < 0 ? 'Exceeds stock' : `${remainingQty} units`}
              </span>
            </div>
          )}

          <Textarea className="sm:col-span-2" label="Note" value={f.note} placeholder="Incident description or reason..." onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={500} />
        </div>
      </Modal>
    </>
  );
}
