import { useEffect, useState } from 'react';
import { MinusCircle, PackagePlus } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import DataTable from '../../components/DataTable';
import { Badge, Input, Note, PageHeader, SearchableSelect, Select, Spinner, Tabs, Textarea } from '../../components/ui';
import { OUT_REASONS } from './Inventory';
import { expiryText, fmtDate, fmtDateTime, MOVEMENT_LABELS, toInputDate } from '../../utils/format';
import { handleDecimalKeyDown, handleNumericKeyDown, validatePrice, validateQuantity, validateDate } from '../../utils/validation';

const EMPTY_IN = { medicineId: '', batchNumber: '', expiryDate: '', manufactureDate: '', quantity: '', purchasePrice: '', mrp: '', supplierId: '', note: '', entryUnit: 'unit' };

function StockIn({ meds, suppliers, onDone }) {
  const [f, setF] = useState(EMPTY_IN);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const med = meds.find((m) => m._id === f.medicineId);
  const isLoose = Boolean(med?.allowLooseSale && Number(med?.unitsPerStrip) >= 1);
  const ups = isLoose ? Number(med.unitsPerStrip) : 1;
  const set = (k) => (e) => { setErrors({ ...errors, [k]: undefined }); setF({ ...f, [k]: e.target.value }); };
  const today = toInputDate(new Date());

  useEffect(() => {
    if (!med) return;
    if (med.allowLooseSale) {
      setF((x) => ({
        ...x,
        entryUnit: 'strip',
        mrp: med.stripSellingPrice ?? med.mrp,
      }));
    } else if (!f.mrp) {
      setF((x) => ({ ...x, entryUnit: 'unit', mrp: med.mrp }));
    }
  }, [f.medicineId]); // eslint-disable-line

  const submit = async (e) => {
    e.preventDefault();
    const er = {};
    if (!f.medicineId) er.medicineId = 'Choose a medicine';
    if (!f.batchNumber.trim()) er.batchNumber = 'Batch number is required';
    if (!f.expiryDate) er.expiryDate = 'Expiry date is required';
    else if (f.expiryDate <= today) er.expiryDate = 'Expiry date must be in the future';
    if (f.manufactureDate && f.expiryDate && f.manufactureDate >= f.expiryDate) er.manufactureDate = 'Must be before expiry date';
    if (!Number.isInteger(Number(f.quantity)) || Number(f.quantity) < 1) er.quantity = 'Enter a whole number, 1 or more';
    if (f.purchasePrice === '' || Number(f.purchasePrice) < 0) er.purchasePrice = 'Enter the purchase price';
    if (f.mrp !== '' && Number(f.mrp) < Number(f.purchasePrice)) er.mrp = 'MRP should not be less than purchase price';
    setErrors(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      const r = await api.post('/stock/in', {
        ...f,
        entryUnit: isLoose ? f.entryUnit : 'unit',
        quantity: Number(f.quantity),
        purchasePrice: Number(f.purchasePrice),
        mrp: Number(f.mrp) || undefined,
        supplierId: f.supplierId || undefined,
      });
      toast.success(r.data.message);
      setF(EMPTY_IN);
      onDone();
    } catch (e2) { toast.error(errMsg(e2)); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="card p-6" noValidate>
      <h3 className="mb-1 font-bold text-ink-800">Receive stock</h3>
      <p className="mb-5 text-sm text-ink-500">Use this for deliveries that did not come through a purchase order. If the batch number already exists with the same expiry date, the quantity is added to it.</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <SearchableSelect
          className="lg:col-span-2"
          label="Medicine *"
          value={f.medicineId}
          error={errors.medicineId}
          options={meds.map((m) => ({ value: m._id, label: `${m.name} ${m.strength || ''} - ${m.manufacturer || m.dosageForm || ''}` }))}
          onChange={(val) => {
            setErrors({ ...errors, medicineId: undefined });
            setF({ ...f, medicineId: val, mrp: '' });
          }}
          placeholder="Search or select medicine…"
        />
        <Input label="Batch number *" value={f.batchNumber} error={errors.batchNumber} onChange={set('batchNumber')} placeholder="e.g. PCM-C310" maxLength={50} />
        {isLoose && (
          <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50/50 p-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-teal-950">Receive Stock As:</span>
              <button
                type="button"
                onClick={() => setF((x) => ({ ...x, entryUnit: 'strip', mrp: med.stripSellingPrice ?? med.mrp }))}
                className={`rounded-lg px-3 py-1.5 font-semibold border ${
                  f.entryUnit === 'strip'
                    ? 'bg-teal-600 text-white border-teal-600'
                    : 'bg-white text-ink-700 border-ink-200'
                }`}
              >
                Strips (1 strip = {ups} {(med.baseUnit || 'tablet').toLowerCase()}s)
              </button>
              <button
                type="button"
                onClick={() => setF((x) => ({ ...x, entryUnit: 'tablet', mrp: med.tabletSellingPrice ?? Math.round(((med.mrp || 0) / ups) * 100) / 100 }))}
                className={`rounded-lg px-3 py-1.5 font-semibold border ${
                  f.entryUnit === 'tablet'
                    ? 'bg-teal-600 text-white border-teal-600'
                    : 'bg-white text-ink-700 border-ink-200'
                }`}
              >
                Individual {med.baseUnit || 'Tablet'}s
              </button>
            </div>
            {Number(f.quantity) > 0 && (
              <span className="font-semibold text-teal-900">
                Stock stored:{' '}
                <b>
                  {f.entryUnit === 'strip' ? Number(f.quantity) * ups : Number(f.quantity)}{' '}
                  {(med.baseUnit || 'tablet').toLowerCase()}s
                </b>
              </span>
            )}
          </div>
        )}
        <Input label="Expiry date *" type="date" min={today} value={f.expiryDate} error={errors.expiryDate} onChange={set('expiryDate')} />
        <Input label="Manufacture date" type="date" max={today} value={f.manufactureDate} error={errors.manufactureDate} onChange={set('manufactureDate')} />
        <Input
          label={`Quantity (${isLoose ? (f.entryUnit === 'strip' ? 'strips' : `${(med?.baseUnit || 'tablet').toLowerCase()}s`) : med?.unit || 'units'}) *`}
          value={f.quantity}
          error={errors.quantity}
          onKeyDown={handleNumericKeyDown}
          onChange={set('quantity')}
          placeholder="e.g. 10"
        />
        <Input
          label={`Purchase price per ${isLoose && f.entryUnit === 'strip' ? 'strip' : isLoose ? (med?.baseUnit || 'tablet').toLowerCase() : 'unit'} (₹) *`}
          value={f.purchasePrice}
          error={errors.purchasePrice}
          onKeyDown={handleDecimalKeyDown}
          onChange={set('purchasePrice')}
          placeholder="e.g. 15.50"
        />
        <Input
          label={`MRP per ${isLoose && f.entryUnit === 'strip' ? 'strip' : isLoose ? (med?.baseUnit || 'tablet').toLowerCase() : 'unit'} (₹)`}
          value={f.mrp}
          error={errors.mrp}
          onKeyDown={handleDecimalKeyDown}
          onChange={set('mrp')}
          hint="Defaults to the medicine MRP"
          placeholder="e.g. 25.00"
        />
        <SearchableSelect
          label="Supplier"
          value={f.supplierId}
          options={suppliers.map((s) => ({ value: s._id, label: s.name }))}
          onChange={(val) => setF({ ...f, supplierId: val })}
          placeholder="Not specified (search supplier)"
          allowClear
        />
        <Textarea className="sm:col-span-2 lg:col-span-3" label="Note" value={f.note} onChange={set('note')} maxLength={500} />
      </div>
      <div className="mt-5 flex justify-end"><button className="btn btn-primary" disabled={busy}>{busy ? <Spinner className="h-4 w-4 text-white" /> : <PackagePlus className="h-4 w-4" />} Add to stock</button></div>
    </form>
  );
}

function StockOut({ meds, onDone }) {
  const [medId, setMedId] = useState('');
  const [batches, setBatches] = useState([]);
  const [f, setF] = useState({ batchId: '', quantity: '', reason: 'damage', note: '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const loadBatches = async (id) => {
    setMedId(id);
    setF((x) => ({ ...x, batchId: '', quantity: '' }));
    setErrors({});
    if (!id) return setBatches([]);
    try {
      const res = await api.get('/stock/batches', { params: { medicine: id } });
      setBatches(res.data.data || []);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const selectedMed = meds.find((m) => m._id === medId);
  const batch = batches.find((b) => b._id === f.batchId);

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

  const handleQtyChange = (e) => {
    const val = e.target.value;
    setF((prev) => ({ ...prev, quantity: val }));
    if (!val) {
      setErrors((prev) => ({ ...prev, quantity: 'Quantity is required' }));
      return;
    }
    const n = Number(val);
    if (!Number.isInteger(n) || n < 1) {
      setErrors((prev) => ({ ...prev, quantity: 'Enter a whole number of at least 1' }));
    } else if (batch && n > availQty) {
      setErrors((prev) => ({
        ...prev,
        quantity: `Cannot remove more than available quantity (${availQty} units)`,
      }));
    } else {
      setErrors((prev) => {
        const copy = { ...prev };
        delete copy.quantity;
        return copy;
      });
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    const er = {};
    if (!medId) er.medId = 'Choose a medicine';
    if (!f.batchId) er.batchId = 'Choose a batch';
    const q = Number(f.quantity);
    if (!Number.isInteger(q) || q < 1) {
      er.quantity = 'Enter a whole number, 1 or more';
    } else if (batch && availQty <= 0) {
      er.quantity = 'No available stock to remove in this batch';
    } else if (batch && q > availQty) {
      er.quantity = `Cannot remove ${q} units. Only ${availQty} available in this batch (${reservedQty} reserved)`;
    }
    setErrors(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      const r = await api.post('/stock/out', {
        batchId: f.batchId,
        quantity: q,
        reason: f.reason,
        note: f.note,
      });
      toast.success(r.data.message);
      setF({ batchId: '', quantity: '', reason: 'damage', note: '' });
      await loadBatches(medId);
      onDone();
    } catch (e2) {
      toast.error(errMsg(e2));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="card p-6" noValidate>
      <h3 className="mb-1 font-bold text-ink-800">Remove stock</h3>
      <p className="mb-5 text-sm text-ink-500">
        Deduct damaged, expired, or returned stock from a specific batch. Removal is strictly validated against the
        unreserved, available quantity.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        <SearchableSelect
          label="Medicine *"
          value={medId}
          error={errors.medId}
          options={meds.map((m) => ({ value: m._id, label: `${m.name} ${m.strength || ''}` }))}
          onChange={(val) => loadBatches(val)}
          placeholder="Search or select medicine…"
        />

        <SearchableSelect
          label="Batch *"
          value={f.batchId}
          error={errors.batchId}
          disabled={!medId}
          options={batches.map((b) => {
            const bTotal = Number(b.quantity) || 0;
            const bRes = Number(b.reservedQuantity) || 0;
            const bAvail = b.availableQuantity !== undefined ? b.availableQuantity : Math.max(0, bTotal - bRes);
            return {
              value: b._id,
              label: `${b.batchNumber} — Available: ${bAvail} (Total: ${bTotal}${
                bRes > 0 ? `, ${bRes} reserved` : ''
              }, exp ${fmtDate(b.expiryDate)})`,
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
          placeholder={
            medId
              ? batches.length
                ? 'Search or select batch…'
                : 'No batches with stock for this medicine'
              : 'Choose a medicine first'
          }
        />

        {/* Selected Batch Prominent Overview */}
        {batch && (
          <div className="sm:col-span-2 rounded-xl border border-ink-200 bg-ink-50/70 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-ink-200/80 pb-3">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Selected Medicine</span>
                <h4 className="text-base font-bold text-ink-900">
                  {selectedMed?.name || batch.medicine?.name}{' '}
                  <span className="font-normal text-ink-600">{selectedMed?.strength}</span>
                </h4>
                <p className="text-xs text-ink-500">Unit: {selectedMed?.unit || 'units'}</p>
              </div>
              <div className="text-right">
                <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Batch Number</span>
                <p className="font-mono text-sm font-bold text-brand-700 bg-brand-50 px-2 py-0.5 rounded border border-brand-200">
                  {batch.batchNumber}
                </p>
                <p className="mt-1 text-xs text-ink-500">Expires: {fmtDate(batch.expiryDate)}</p>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-white p-2.5 shadow-sm border border-ink-100">
                <span className="block text-[11px] font-medium text-ink-500 uppercase">Total Stock</span>
                <span className="text-base font-bold text-ink-800">{totalQty}</span>
                <span className="block text-[10px] text-ink-400">physical units</span>
              </div>
              <div className="rounded-lg bg-white p-2.5 shadow-sm border border-ink-100">
                <span className="block text-[11px] font-medium text-ink-500 uppercase">Reserved</span>
                <span className={`text-base font-bold ${reservedQty > 0 ? 'text-amber-600' : 'text-ink-400'}`}>
                  {reservedQty}
                </span>
                <span className="block text-[10px] text-ink-400">exchange hold</span>
              </div>
              <div
                className={`rounded-lg p-2.5 shadow-sm border ${
                  availQty > 0
                    ? 'bg-emerald-50/80 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50/80 border-rose-200 text-rose-900'
                }`}
              >
                <span className="block text-[11px] font-bold uppercase tracking-wider">Available</span>
                <span className="text-lg font-extrabold">{availQty}</span>
                <span className="block text-[10px] opacity-80">free to remove</span>
              </div>
            </div>

            {availQty <= 0 && (
              <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
                <b>Cannot Remove:</b> This batch has zero available units.{' '}
                {reservedQty > 0
                  ? `All ${reservedQty} units are reserved for an Emergency Exchange transfer.`
                  : 'Batch is depleted.'}
              </div>
            )}
          </div>
        )}

        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <label className="font-semibold text-ink-700">Quantity to Remove *</label>
            {batch && (
              <span className="text-ink-500 font-medium">
                Max removable: <b className="text-ink-800">{availQty}</b> units
              </span>
            )}
          </div>
          <Input
            value={f.quantity}
            error={errors.quantity}
            disabled={!batch || availQty <= 0}
            onKeyDown={handleNumericKeyDown}
            onChange={handleQtyChange}
            placeholder={batch ? `Enter 1 to ${availQty}` : 'Select a batch first'}
          />
        </div>

        <Select label="Reason *" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}>
          {OUT_REASONS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>

        {/* Dynamic Remaining Quantity Calculation */}
        {batch && availQty > 0 && (
          <div className="sm:col-span-2 rounded-lg border border-ink-200 bg-surface-50 p-3 text-xs space-y-1.5">
            <div className="flex justify-between items-center text-ink-600">
              <span>Current Available Quantity:</span>
              <span className="font-semibold">{availQty} units</span>
            </div>
            <div className="flex justify-between items-center text-ink-600">
              <span>Removal Quantity:</span>
              <span className={`font-semibold ${hasValidRemoval ? 'text-rose-600' : 'text-ink-400'}`}>
                {hasValidRemoval ? `− ${removalQty} units` : '0 units'}
              </span>
            </div>
            <div className="border-t border-ink-200 pt-1.5 flex justify-between items-center font-bold">
              <span className="text-ink-800">Expected Remaining Quantity:</span>
              <span
                className={`text-sm ${
                  remainingQty < 0
                    ? 'text-rose-600'
                    : remainingQty === 0
                    ? 'text-amber-600'
                    : 'text-emerald-600'
                }`}
              >
                {remainingQty < 0 ? 'Invalid (exceeds stock)' : `${remainingQty} units`}
              </span>
            </div>
          </div>
        )}

        <Textarea
          className="sm:col-span-2"
          label="Note"
          value={f.note}
          placeholder="Optional destruction notes or incident details..."
          onChange={(e) => setF({ ...f, note: e.target.value })}
          maxLength={500}
        />
      </div>

      <div className="mt-5 flex justify-end">
        <button
          className="btn btn-danger"
          disabled={busy || !batch || availQty <= 0 || !hasValidRemoval || removalQty > availQty}
        >
          {busy ? <Spinner className="h-4 w-4 text-white" /> : <MinusCircle className="h-4 w-4" />}
          Remove from stock ({hasValidRemoval ? `${removalQty} units` : '0 units'})
        </button>
      </div>
    </form>
  );
}

export default function StockOperations() {
  const { can } = useAuth();
  const allowed = [can('stockIn') && { value: 'in', label: 'Stock in' }, can('stockOut') && { value: 'out', label: 'Stock out / adjust' }].filter(Boolean);
  const [tab, setTab] = useState(allowed[0]?.value);
  const meds = useFetch('/medicines');
  const suppliers = useFetch('/suppliers');
  const moves = useFetch('/stock/movements', { limit: 100 });

  if (!allowed.length) return <Note tone="amber">Your account has no stock permissions. Ask the pharmacy owner to enable them.</Note>;
  const reload = () => { meds.reload(); moves.reload(); };
  const columns = [
    { key: 'createdAt', header: 'When', accessor: (m) => m.createdAt, cell: (m) => fmtDateTime(m.createdAt) },
    { key: 'med', header: 'Medicine', accessor: (m) => m.medicine?.name },
    { key: 'batchNumber', header: 'Batch' },
    { key: 'type', header: 'Type', accessor: (m) => MOVEMENT_LABELS[m.type], cell: (m) => <Badge tone={m.direction === 'in' ? 'green' : 'gray'}>{MOVEMENT_LABELS[m.type]}</Badge> },
    { key: 'quantity', header: 'Qty', align: 'right', accessor: (m) => (m.direction === 'in' ? m.quantity : -m.quantity), cell: (m) => <b className={m.direction === 'in' ? 'text-emerald-600' : 'text-ink-700'}>{m.direction === 'in' ? '+' : '−'}{m.quantity}</b> },
    { key: 'by', header: 'By', accessor: (m) => m.performedBy?.name },
  ];

  return (
    <>
      <PageHeader title="Stock in / out" subtitle="Record deliveries and remove damaged or expired stock. Every change is saved in the transaction history." actions={<Tabs tabs={allowed} value={tab} onChange={setTab} />} />
      {tab === 'in' ? <StockIn meds={meds.data || []} suppliers={(suppliers.data || []).filter((s) => s.isActive)} onDone={reload} /> : <StockOut meds={meds.data || []} onDone={reload} />}
      <h3 className="mb-3 mt-8 font-bold text-ink-800">Recent movements</h3>
      <DataTable columns={columns} rows={moves.data || []} loading={moves.loading} pageSize={10} emptyTitle="No movements yet" />
    </>
  );
}
