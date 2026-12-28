import { useMemo, useState } from 'react';
import { MinusCircle, Printer, ScanLine } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import DataTable from '../../components/DataTable';
import Modal from '../../components/Modal';
import BarcodeLabelModal from '../../components/BarcodeLabelModal';
import { Badge, ExpiryBadge, Input, PageHeader, Select, Spinner, Textarea } from '../../components/ui';
import { expiryText, fmtDate, money } from '../../utils/format';
import { handleNumericKeyDown } from '../../utils/validation';

export const OUT_REASONS = [
  ['damage', 'Damaged / broken'],
  ['expired', 'Expired - write off'],
  ['supplier_return', 'Returned to supplier'],
  ['adjustment', 'Stock count correction'],
];

export function RemoveStockModal({ batch, onClose, onDone, defaultReason = 'damage' }) {
  const [f, setF] = useState({ quantity: '', reason: defaultReason, note: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  if (!batch) return null;

  const totalQty = Number(batch.quantity) || 0;
  const reservedQty = Number(batch.reservedQuantity) || 0;
  const availQty =
    batch.availableQuantity !== undefined
      ? Number(batch.availableQuantity)
      : Math.max(0, totalQty - reservedQty);
  const removalQty = Number(f.quantity);
  const hasValidRemoval = Number.isInteger(removalQty) && removalQty > 0;
  const remainingQty = hasValidRemoval ? availQty - removalQty : availQty;

  const handleQtyChange = (e) => {
    const val = e.target.value;
    setF((prev) => ({ ...prev, quantity: val }));
    if (!val) {
      setErr('Quantity is required');
      return;
    }
    const n = Number(val);
    if (!Number.isInteger(n) || n < 1) {
      setErr('Enter a whole number of at least 1');
    } else if (n > availQty) {
      setErr(`Cannot remove more than available quantity (${availQty} units)`);
    } else {
      setErr('');
    }
  };

  const submit = async () => {
    const q = Number(f.quantity);
    if (!Number.isInteger(q) || q < 1) return setErr('Enter a whole number of at least 1');
    if (availQty <= 0) return setErr('No available stock to remove in this batch');
    if (q > availQty) return setErr(`Cannot remove more than available quantity (${availQty} units)`);

    setBusy(true);
    try {
      const r = await api.post('/stock/out', {
        batchId: batch._id,
        quantity: q,
        reason: f.reason,
        note: f.note,
      });
      toast.success(r.data.message);
      onDone();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title="Remove stock from batch"
      subtitle={`Deduct stock from batch ${batch.batchNumber}`}
      footer={
        <>
          <button className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-danger"
            onClick={submit}
            disabled={busy || availQty <= 0 || !hasValidRemoval || removalQty > availQty}
          >
            {busy && <Spinner className="h-4 w-4 text-white" />}
            Confirm removal ({hasValidRemoval ? `${removalQty} units` : '0 units'})
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Prominent Summary Header Card */}
        <div className="rounded-xl border border-ink-200 bg-ink-50/70 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-ink-200/80 pb-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">Selected Medicine</p>
              <h4 className="text-base font-bold text-ink-900">
                {batch.medicine?.name}{' '}
                {batch.medicine?.strength && (
                  <span className="font-normal text-ink-600">{batch.medicine?.strength}</span>
                )}
              </h4>
              <p className="text-xs text-ink-500">
                {batch.medicine?.dosageForm || 'Medicine'} · Unit: {batch.medicine?.unit || 'units'}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">Batch Number</p>
              <span className="font-mono text-sm font-bold text-brand-700 bg-brand-50 px-2 py-0.5 rounded border border-brand-200">
                {batch.batchNumber}
              </span>
              <p className="mt-1 text-xs text-ink-500">Expires: {fmtDate(batch.expiryDate)}</p>
            </div>
          </div>

          {/* Quantity Overview Grid */}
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
        </div>

        {availQty <= 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <b>Removal Disabled:</b> This batch has zero available units.{' '}
            {reservedQty > 0
              ? `All ${reservedQty} units are reserved for an Emergency Exchange transfer.`
              : 'The batch is depleted.'}
          </div>
        )}

        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <label className="font-semibold text-ink-700">Removal Quantity *</label>
            <span className="text-ink-500 font-medium">
              Max removable: <b className="text-ink-800">{availQty}</b> units
            </span>
          </div>
          <Input
            type="number"
            min="1"
            max={availQty}
            disabled={availQty <= 0}
            value={f.quantity}
            error={err}
            onKeyDown={handleNumericKeyDown}
            onChange={handleQtyChange}
            placeholder={`Enter quantity (1 to ${availQty})`}
          />
        </div>

        {/* Dynamic Remaining Quantity Calculation */}
        {availQty > 0 && (
          <div className="rounded-lg border border-ink-200 bg-surface-50 p-3 text-xs space-y-1.5">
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

        <Select label="Reason *" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}>
          {OUT_REASONS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>

        <Textarea
          label="Note"
          value={f.note}
          placeholder="Optional remarks, destruction authorization, or vendor claim ref..."
          onChange={(e) => setF({ ...f, note: e.target.value })}
        />
      </div>
    </Modal>
  );
}

export default function Inventory() {
  const { user, can } = useAuth();
  const [status, setStatus] = useState('');
  const { data, loading, reload } = useFetch('/stock/batches', { status });
  const [target, setTarget] = useState(null);
  const [labelToPrint, setLabelToPrint] = useState(null);
  const [generatingId, setGeneratingId] = useState(null);

  const handlePrintBatchLabel = async (b) => {
    let targetBatch = b;
    if (!targetBatch.internalBarcode) {
      setGeneratingId(b._id);
      try {
        const { data: resData } = await api.post(`/stock/batches/${b._id}/barcode`);
        targetBatch = { ...b, ...resData.data };
        toast.success(`Generated batch barcode ${targetBatch.internalBarcode}`);
        reload();
      } catch (e) {
        toast.error(errMsg(e));
        return;
      } finally {
        setGeneratingId(null);
      }
    }
    setLabelToPrint({
      kind: 'batch',
      code: targetBatch.internalBarcode,
      medicineName: targetBatch.medicine?.name || 'Medicine',
      strength: targetBatch.medicine?.strength,
      batchNumber: targetBatch.batchNumber,
      expiryDate: targetBatch.expiryDate,
      hospitalName: user?.hospital?.name,
      batchRef: targetBatch._id,
      mrp: targetBatch.mrp,
    });
  };

  // The earliest-expiring sellable batch of each medicine is the "sell first" batch
  const firstIds = useMemo(() => {
    const seen = new Set();
    const ids = new Set();
    (data || [])
      .filter((b) => b.status !== 'expired' && b.quantity > 0)
      .forEach((b) => {
        const k = b.medicine?._id;
        if (!seen.has(k)) {
          seen.add(k);
          ids.add(b._id);
        }
      });
    return ids;
  }, [data]);

  const columns = [
    {
      key: 'med',
      header: 'Medicine',
      accessor: (b) => `${b.medicine?.name} ${b.medicine?.strength || ''}`,
      cell: (b) => (
        <div>
          <p className="font-semibold">
            {b.medicine?.name} <span className="font-normal text-ink-500">{b.medicine?.strength}</span>
          </p>
          <p className="text-xs text-ink-500">{b.medicine?.dosageForm}</p>
        </div>
      ),
    },
    {
      key: 'batchNumber',
      header: 'Batch & Barcode',
      accessor: (b) => `${b.batchNumber} ${b.internalBarcode || ''}`,
      cell: (b) => (
        <div>
          <span className="font-mono text-[13px] font-semibold">{b.batchNumber}</span>
          {b.internalBarcode && (
            <p className="mt-0.5 inline-flex items-center gap-1 rounded bg-brand-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-brand-700">
              <ScanLine className="h-3 w-3" /> {b.internalBarcode}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'expiryDate',
      header: 'Expiry',
      accessor: (b) => b.expiryDate,
      cell: (b) => (
        <div>
          {fmtDate(b.expiryDate)}
          <p className="text-xs text-ink-500">{expiryText(b.daysLeft, b.status)}</p>
        </div>
      ),
    },
    {
      key: 'quantity',
      header: 'Total Qty',
      align: 'right',
      cell: (b) => <span className="font-medium text-ink-700">{b.quantity}</span>,
    },
    {
      key: 'reservedQuantity',
      header: 'Reserved',
      align: 'right',
      accessor: (b) => b.reservedQuantity || 0,
      cell: (b) =>
        (b.reservedQuantity || 0) > 0 ? (
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
            {b.reservedQuantity}
          </span>
        ) : (
          <span className="text-xs text-ink-400">0</span>
        ),
    },
    {
      key: 'availableQuantity',
      header: 'Available Qty',
      align: 'right',
      accessor: (b) => b.availableQuantity ?? Math.max(0, b.quantity - (b.reservedQuantity || 0)),
      cell: (b) => {
        const avail = b.availableQuantity ?? Math.max(0, b.quantity - (b.reservedQuantity || 0));
        const isLoose = b.medicine?.allowLooseSale && Number(b.medicine?.unitsPerStrip) > 1;
        const ups = Number(b.medicine?.unitsPerStrip) || 1;
        return (
          <div className="text-right">
            <span
              className={`font-bold text-sm ${
                avail > 0 ? 'text-emerald-700' : 'text-rose-600'
              }`}
            >
              {avail}{isLoose ? ` ${(b.medicine?.baseUnit || 'tab').toLowerCase().slice(0, 3)}s` : ''}
            </span>
            {isLoose && avail > 0 && (
              <span className="block text-[10px] text-ink-500">
                ({Math.floor(avail / ups)} strip{Math.floor(avail / ups) === 1 ? '' : 's'}
                {avail % ups > 0 ? ` + ${avail % ups}` : ''})
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'purchasePrice',
      header: 'Cost',
      align: 'right',
      accessor: (b) => b.purchasePrice,
      cell: (b) => money(b.purchasePrice),
    },
    { key: 'mrp', header: 'MRP', align: 'right', cell: (b) => money(b.mrp) },
    { key: 'supplier', header: 'Supplier', accessor: (b) => b.supplier?.name || '-' },
    {
      key: 'status',
      header: 'Stock Status',
      accessor: (b) => b.status,
      cell: (b) => {
        const avail = b.availableQuantity ?? Math.max(0, b.quantity - (b.reservedQuantity || 0));
        return (
          <div className="flex flex-wrap gap-1">
            {firstIds.has(b._id) && <Badge tone="teal">Sell first</Badge>}
            {b.quantity <= 0 ? (
              <Badge tone="gray">Depleted</Badge>
            ) : avail <= 0 ? (
              <Badge tone="amber">Reserved</Badge>
            ) : (
              <Badge tone="green">In Stock</Badge>
            )}
            <ExpiryBadge status={b.status} />
          </div>
        );
      },
    },
    {
      key: 'a',
      header: '',
      sortable: false,
      noExport: true,
      cell: (b) => {
        const avail = b.availableQuantity ?? Math.max(0, b.quantity - (b.reservedQuantity || 0));
        return (
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={generatingId === b._id}
              title={b.internalBarcode ? 'Print batch barcode label' : 'Generate & print batch barcode'}
              onClick={() => handlePrintBatchLabel(b)}
            >
              {generatingId === b._id ? <Spinner className="h-4 w-4" /> : <Printer className="h-4 w-4" />}
            </button>
            {can('stockOut') && (
              <button
                className="btn btn-ghost btn-sm disabled:opacity-40"
                disabled={avail <= 0}
                title={avail <= 0 ? 'No available units to remove' : 'Remove stock'}
                onClick={() => setTarget(b)}
              >
                <MinusCircle className="h-4 w-4" />
              </button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <>
      <PageHeader
        title="Batch inventory"
        subtitle="Every batch with its own expiry date, internal Code 128 barcode, total, reserved, and available quantity. Stock removal is strictly limited to unreserved, available stock."
      />
      <DataTable
        columns={columns}
        rows={data || []}
        loading={loading}
        exportName="batches"
        searchPlaceholder="Search medicine, batch, or barcode…"
        initialSort={{ key: 'expiryDate', dir: 'asc' }}
        emptyTitle="No batches found"
        emptyText="Add stock from the Stock In page to create batches."
        toolbar={
          <select
            className="input !w-auto"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label="Filter by expiry status"
          >
            <option value="">All batches with stock</option>
            <option value="ok">Good</option>
            <option value="near">Near expiry</option>
            <option value="critical">Critical</option>
            <option value="expired">Expired</option>
            <option value="empty">Sold out</option>
          </select>
        }
      />
      <RemoveStockModal batch={target} onClose={() => setTarget(null)} onDone={reload} />
      <BarcodeLabelModal label={labelToPrint} onClose={() => setLabelToPrint(null)} />
    </>
  );
}
