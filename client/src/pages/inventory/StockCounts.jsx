import { useState } from 'react';
import { ClipboardCheck, Plus, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import DataTable from '../../components/DataTable';
import Modal from '../../components/Modal';
import { Badge, Note, PageHeader, PageLoader, Spinner, Textarea } from '../../components/ui';
import { fmtDate, fmtDateTime } from '../../utils/format';

const label = (s) => String(s || '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

function MedicineCount({ onDone, onClose }) {
  const { data, loading } = useFetch('/counts/sheet');
  const [counted, setCounted] = useState({});
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [q, setQ] = useState('');
  if (loading) return <PageLoader />;
  const rows = data.filter((r) => `${r.medicine} ${r.batchNumber}`.toLowerCase().includes(q.toLowerCase()));
  const filled = data.filter((r) => counted[r.batchId] !== undefined && counted[r.batchId] !== '');
  const submit = async () => {
    if (!filled.length) return toast.error('Enter the counted quantity for at least one batch');
    setSaving(true);
    try { await api.post('/counts', { kind: 'medicine', note, lines: filled.map((r) => ({ batchId: r.batchId, countedQty: Number(counted[r.batchId]) })) }); toast.success('Count submitted for review'); onDone(); }
    catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };
  return (
    <Modal open onClose={onClose} size="xl" title="New physical count" subtitle="Count what is on the shelf and type it in. Only rows you fill are submitted."
      footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={submit} disabled={saving}>{saving && <Spinner className="h-4 w-4 text-white" />}Submit {filled.length} line(s)</button></>}>
      <input className="input mb-3" placeholder="Filter by medicine or batch…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="card max-h-[50vh] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-white shadow-sm z-10">
            <tr>
              <th className="th">Medicine</th>
              <th className="th">Rack</th>
              <th className="th">Batch</th>
              <th className="th">Expiry</th>
              <th className="th text-right">Total Qty</th>
              <th className="th text-right">Reserved</th>
              <th className="th text-right">Available</th>
              <th className="th text-right">Counted</th>
              <th className="th text-right">Variance</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const v = counted[r.batchId];
              const has = v !== undefined && v !== '';
              const diff = has ? Number(v) - r.systemQty : null;
              const res = r.reservedQty || 0;
              const avail = r.availableQty !== undefined ? r.availableQty : Math.max(0, r.systemQty - res);
              return (
                <tr key={r.batchId}>
                  <td className="td font-semibold">
                    {r.medicine} {r.strength}
                  </td>
                  <td className="td">{r.rack || '-'}</td>
                  <td className="td font-mono">{r.batchNumber}</td>
                  <td className="td">{fmtDate(r.expiryDate)}</td>
                  <td className="td text-right font-medium text-ink-700">{r.systemQty}</td>
                  <td className="td text-right">
                    {res > 0 ? (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                        {res}
                      </span>
                    ) : (
                      <span className="text-xs text-ink-400">0</span>
                    )}
                  </td>
                  <td className="td text-right">
                    <span className={`font-bold ${avail > 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {avail}
                    </span>
                  </td>
                  <td className="td text-right">
                    <input
                      type="number"
                      min="0"
                      className="input !w-24 text-right"
                      value={v ?? ''}
                      onChange={(e) => setCounted({ ...counted, [r.batchId]: e.target.value })}
                      aria-label={`Counted ${r.medicine} ${r.batchNumber}`}
                    />
                  </td>
                  <td
                    className={`td text-right font-bold ${
                      diff < 0 ? 'text-red-600' : diff > 0 ? 'text-amber-600' : 'text-emerald-600'
                    }`}
                  >
                    {has ? (diff > 0 ? '+' : '') + diff : ''}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Textarea className="mt-3" label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
    </Modal>
  );
}

function BloodCount({ onDone, onClose }) {
  const [units, setUnits] = useState([]);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);
  const add = () => {
    const found = text.split(/[\n,;\s]+/).map((u) => u.trim().toUpperCase()).filter(Boolean);
    if (found.length) setUnits([...new Set([...units, ...found])]);
    setText('');
  };
  const submit = async () => {
    const all = [...new Set([...units, ...text.split(/[\n,;\s]+/).map((u) => u.trim().toUpperCase()).filter(Boolean)])];
    if (!all.length) return toast.error('Scan or enter at least one unit number');
    setSaving(true);
    try { const r = await api.post('/counts', { kind: 'blood', unitNumbers: all, note }); setResult(r.data.data); toast.success('Count submitted for review'); }
    catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };
  if (result) {
    const b = result.blood;
    return (
      <Modal open onClose={onDone} size="md" title="Count submitted" footer={<button className="btn btn-primary" onClick={onDone}>Done</button>}>
        <p className="mb-3 text-sm text-ink-600">Expected {b.expected} unit(s), found {b.found}.</p>
        <h4 className="mb-1 font-bold">Missing units ({b.missing.length})</h4>
        {b.missing.length ? <div className="mb-4 flex flex-wrap gap-2">{b.missing.map((u) => <Badge key={u.unitNumber} tone="red">{u.unitNumber} · {u.bloodGroup} {u.component}</Badge>)}</div> : <p className="mb-4 text-sm text-emerald-700">None, every unit was found.</p>}
        <h4 className="mb-1 font-bold">Unknown codes ({b.unknown.length})</h4>
        {b.unknown.length ? <div className="flex flex-wrap gap-2">{b.unknown.map((u) => <Badge key={u} tone="amber">{u}</Badge>)}</div> : <p className="text-sm text-emerald-700">None.</p>}
      </Modal>
    );
  }
  return (
    <Modal open onClose={onClose} size="md" title="New blood stock count" subtitle="Scan or type the unit number of every unit you physically find."
      footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={submit} disabled={saving}>{saving && <Spinner className="h-4 w-4 text-white" />}Submit {units.length} unit(s)</button></>}>
      <textarea className="input" rows={3} autoFocus placeholder="Unit number, then press Enter (a scanner works too). Paste several at once if you like." value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); add(); } }} />
      <button className="btn btn-outline btn-sm mt-2" onClick={add}><Plus className="h-4 w-4" /> Add</button>
      <div className="mt-3 flex max-h-40 flex-wrap gap-1.5 overflow-auto">{units.map((u) => <span key={u} className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700">{u}<button onClick={() => setUnits(units.filter((x) => x !== u))} aria-label={`Remove ${u}`}><X className="h-3 w-3" /></button></span>)}</div>
      <Textarea className="mt-3" label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
    </Modal>
  );
}

export default function StockCounts() {
  const { isPharmacist } = useAuth();
  const { data, loading, reload } = useFetch('/counts');
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(null);
  const done = () => { setOpen(false); reload(); };
  return (
    <>
      <PageHeader title="Physical stock count" subtitle="Count the shelves and compare with the system. The Hospital Admin reviews every variance."
        actions={<button className="btn btn-primary" onClick={() => setOpen(true)}><ClipboardCheck className="h-4 w-4" /> New count</button>} />
      <div className="mb-4"><Note tone="blue">A count never changes stock by itself. It records the difference so the Hospital Admin can review it and decide on corrections.</Note></div>
      <DataTable rows={data || []} loading={loading} exportName="my-stock-counts" emptyTitle="No counts yet" onRowClick={setView} columns={[
        { key: 'createdAt', header: 'Submitted', accessor: (c) => c.createdAt, cell: (c) => fmtDateTime(c.createdAt) },
        { key: 'sys', header: 'Expected', align: 'right', accessor: (c) => c.totals?.systemQty },
        { key: 'cnt', header: 'Counted', align: 'right', accessor: (c) => c.totals?.countedQty },
        { key: 'var', header: 'Variance', align: 'right', accessor: (c) => c.totals?.linesWithVariance, cell: (c) => (c.totals?.linesWithVariance ? <Badge tone="amber">{c.totals.linesWithVariance} item(s)</Badge> : <Badge tone="green">None</Badge>) },
        { key: 'note', header: 'Note', accessor: (c) => c.note || '' },
        { key: 'status', header: 'Status', cell: (c) => <Badge tone={c.status === 'reviewed' ? 'green' : 'amber'}>{label(c.status)}</Badge> },
      ]} />
      {open && (isPharmacist ? <MedicineCount onDone={done} onClose={() => setOpen(false)} /> : <BloodCount onDone={done} onClose={() => setOpen(false)} />)}
      <Modal open={!!view} onClose={() => setView(null)} size="lg" title="Count details" subtitle={view && `${fmtDateTime(view.createdAt)} · ${label(view.status)}${view.reviewNote ? ' · Admin: ' + view.reviewNote : ''}`} footer={<button className="btn btn-outline" onClick={() => setView(null)}>Close</button>}>
        {view?.kind === 'medicine' ? (
          <div className="card overflow-x-auto"><table className="w-full"><thead><tr><th className="th">Medicine</th><th className="th">Batch</th><th className="th text-right">Expected</th><th className="th text-right">Counted</th><th className="th text-right">Variance</th></tr></thead>
            <tbody>{view.lines.map((l, i) => <tr key={i}><td className="td font-semibold">{l.medicineName}</td><td className="td">{l.batchNumber}</td><td className="td text-right">{l.systemQty}</td><td className="td text-right">{l.countedQty}</td><td className={`td text-right font-bold ${l.variance < 0 ? 'text-red-600' : l.variance > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>{l.variance}</td></tr>)}</tbody></table></div>
        ) : view && (
          <div className="space-y-3 text-sm"><p>Expected {view.blood?.expected}, found {view.blood?.found}.</p>
            <div><b>Missing:</b> {view.blood?.missing?.length ? view.blood.missing.map((u) => u.unitNumber).join(', ') : 'none'}</div>
            <div><b>Unknown codes:</b> {view.blood?.unknown?.length ? view.blood.unknown.join(', ') : 'none'}</div></div>
        )}
      </Modal>
    </>
  );
}
