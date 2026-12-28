import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, Plus, Printer, ReceiptText, ScanLine, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import BarcodeLabelModal from '../../components/BarcodeLabelModal';
import { Badge, ExpiryBadge, Note, PageHeader, Spinner, StockBadge } from '../../components/ui';
import { expiryText, fmtDate, money, num } from '../../utils/format';

// Works with: a USB / Bluetooth scanner (types code + Enter), phone/laptop camera
// (BarcodeDetector API), or manual typing.
export default function Scan() {
  const { user, isPharmacist, isBlood, can } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [lastUnknownCode, setLastUnknownCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [camera, setCamera] = useState(false);
  const [labelToPrint, setLabelToPrint] = useState(null);
  const input = useRef(null);
  const video = useRef(null);
  const supported = typeof window !== 'undefined' && 'BarcodeDetector' in window;

  useEffect(() => {
    input.current?.focus();
  }, [result]);

  const lookup = async (value) => {
    const c = String(value ?? code).trim();
    if (!c) return;
    setBusy(true);
    setResult(null);
    setLastUnknownCode('');
    try {
      setResult((await api.get(`/scan/${encodeURIComponent(c)}`)).data.data);
    } catch (e) {
      if (e?.response?.status === 404) {
        setLastUnknownCode(c);
      }
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
      setCode('');
    }
  };

  useEffect(() => {
    if (!camera) return undefined;
    let stream;
    let stop = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        video.current.srcObject = stream;
        await video.current.play();
        const det = new window.BarcodeDetector();
        const tick = async () => {
          if (stop) return;
          try {
            const found = await det.detect(video.current);
            if (found[0]?.rawValue) {
              setCamera(false);
              lookup(found[0].rawValue);
              return;
            }
          } catch {
            /* keep scanning */
          }
          setTimeout(tick, 300);
        };
        tick();
      } catch {
        toast.error('Camera not available. Use a scanner or type the code.');
        setCamera(false);
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera]);

  return (
    <>
      <PageHeader
        title="Scan QR / barcode"
        subtitle={
          isBlood
            ? 'Scan a blood bag label to verify the unit and its status.'
            : isPharmacist
            ? 'Scan a medicine product barcode, internal batch barcode, or batch number to check availability and print labels.'
            : 'Scan a medicine barcode / batch label or a blood bag label.'
        }
      />
      <div className="card mb-5 p-5">
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            lookup();
          }}
        >
          <div className="relative min-w-[240px] flex-1">
            <ScanLine className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-400" />
            <input
              ref={input}
              className="input pl-10"
              placeholder="Scan or type barcode / internal batch barcode / unit number, then press Enter"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="off"
            />
          </div>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? <Spinner className="h-4 w-4 text-white" /> : <Search className="h-4 w-4" />} Look up
          </button>
          {supported && (
            <button type="button" className="btn btn-outline" onClick={() => setCamera((c) => !c)}>
              <Camera className="h-4 w-4" /> {camera ? 'Stop camera' : 'Use camera'}
            </button>
          )}
        </form>
        {camera && <video ref={video} className="mt-4 max-h-72 rounded-xl bg-black" muted playsInline />}
        {!supported && (
          <p className="mt-2 text-xs text-ink-500">
            Camera scanning is not supported in this browser. A USB / Bluetooth scanner works like a keyboard: click the box and scan.
          </p>
        )}
      </div>

      {lastUnknownCode && can('addMedicines') && (
        <div className="mb-5">
          <Note tone="blue">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                No medicine found for barcode <code className="font-mono font-bold">{lastUnknownCode}</code>.
              </span>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => navigate(`/medicines?newBarcode=${encodeURIComponent(lastUnknownCode)}`)}
              >
                <Plus className="h-4 w-4" /> Register New Medicine with this Barcode
              </button>
            </div>
          </Note>
        </div>
      )}

      {result?.type === 'medicine' && (
        <MedicineResult
          r={result}
          canBill={can('billing')}
          hospitalName={user?.hospital?.name}
          onBill={(scanVal) => navigate(`/billing?scan=${encodeURIComponent(scanVal)}`)}
          onPrintLabel={setLabelToPrint}
        />
      )}
      {result?.type === 'blood' && <Blood u={result.unit} />}

      <BarcodeLabelModal label={labelToPrint} onClose={() => setLabelToPrint(null)} />
    </>
  );
}

function MedicineResult({ r, canBill, hospitalName, onBill, onPrintLabel }) {
  const m = r.medicine;
  const sellableCount = (r.sellableBatches || []).reduce((s, b) => s + (b.availableQuantity || 0), 0);

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-extrabold text-ink-900">
              {m.name} {m.strength}
            </h2>
            {r.matchedBy && (
              <Badge tone="blue">
                {r.matchedBy === 'internal_batch_barcode'
                  ? 'Internal Batch Barcode'
                  : r.matchedBy === 'manufacturer_barcode'
                  ? 'Manufacturer Barcode'
                  : 'Batch Number'}
              </Badge>
            )}
          </div>
          <p className="text-sm text-ink-500">
            {m.genericName || '—'} · {m.manufacturer || '—'} · {m.dosageForm} · {m.category?.name}
            {m.barcode && <> · Product Barcode: <code className="font-mono">{m.barcode}</code></>}
          </p>
          {m.allowLooseSale && (
            <p className="mt-1 text-xs font-medium text-brand-700">
              Loose Sale Enabled · {m.unitsPerStrip || 1} {(m.baseUnit || 'Tablet').toLowerCase()}s/strip · Strip {money(m.stripSellingPrice ?? m.mrp)} · {m.baseUnit || 'Tablet'} {money(m.tabletSellingPrice ?? ((m.stripSellingPrice ?? m.mrp) / (m.unitsPerStrip || 1)))}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="text-right mr-2">
            <StockBadge status={m.stockStatus} />
            <p className="mt-1 text-sm text-ink-600">
              {num(m.stock.sellable)} {m.allowLooseSale ? (m.baseUnit || 'tablet').toLowerCase() : m.unit}(s) sellable · rack {m.rack || '—'}
            </p>
          </div>
          {canBill && sellableCount > 0 && (
            <button type="button" className="btn btn-teal btn-sm" onClick={() => onBill(r.code)}>
              <ReceiptText className="h-4 w-4" /> Add to Bill
            </button>
          )}
        </div>
      </div>

      {r.matchedBatch && (
        <div className="mt-3">
          <Note tone={r.matchedBatch.isSellable ? 'teal' : 'amber'}>
            Scanned batch <b>{r.matchedBatch.batchNumber}</b>
            {r.matchedBatch.internalBarcode && <> (<code className="font-mono">{r.matchedBatch.internalBarcode}</code>)</>}:{' '}
            <b>{r.matchedBatch.availableQuantity ?? r.matchedBatch.quantity}</b> available (of {r.matchedBatch.totalQuantity ?? r.matchedBatch.quantity} total) · expires{' '}
            {fmtDate(r.matchedBatch.expiryDate)} (
            <ExpiryBadge status={r.matchedBatch.status}>{expiryText(r.matchedBatch.daysLeft, r.matchedBatch.status)}</ExpiryBadge>) · Status:{' '}
            <b>{r.matchedBatch.sellableReason}</b>
          </Note>
        </div>
      )}

      <h3 className="mb-2 mt-4 font-bold text-ink-800">Batches in stock (FEFO order)</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-ink-500">
              <th className="py-1.5">Batch &amp; Internal Barcode</th>
              <th>Available / Total</th>
              <th>Expiry</th>
              <th>Status</th>
              <th className="text-right">Label</th>
            </tr>
          </thead>
          <tbody>
            {r.batches.map((b) => (
              <tr key={b._id} className="border-t border-ink-100">
                <td className="py-2">
                  <span className="font-semibold font-mono">{b.batchNumber}</span>
                  {b.sellFirst && <Badge tone="blue" className="ml-2">Issue first (FEFO)</Badge>}
                  {b.internalBarcode && (
                    <span className="block font-mono text-[11px] text-brand-700">{b.internalBarcode}</span>
                  )}
                </td>
                <td>
                  <b className={b.availableQuantity > 0 ? 'text-emerald-700' : 'text-rose-600'}>
                    {b.availableQuantity ?? b.quantity}
                  </b>{' '}
                  / {b.totalQuantity ?? b.quantity}
                </td>
                <td>{fmtDate(b.expiryDate)}</td>
                <td>
                  <div className="flex flex-wrap gap-1">
                    <ExpiryBadge status={b.status}>{expiryText(b.daysLeft, b.status)}</ExpiryBadge>
                    {!b.isSellable && <Badge tone="amber">{b.sellableReason}</Badge>}
                  </div>
                </td>
                <td className="text-right">
                  {b.internalBarcode && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm text-xs"
                      onClick={() =>
                        onPrintLabel({
                          kind: 'batch',
                          code: b.internalBarcode,
                          medicineName: m.name,
                          strength: m.strength,
                          batchNumber: b.batchNumber,
                          expiryDate: b.expiryDate,
                          hospitalName,
                          batchRef: b._id,
                          mrp: b.mrp ?? m.mrp,
                        })
                      }
                    >
                      <Printer className="h-3.5 w-3.5" /> Print
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {!r.batches.length && (
              <tr>
                <td colSpan="5" className="py-4 text-center text-ink-500">
                  No stock
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Blood({ u }) {
  const bad = u.expired || u.status === 'quarantined' || u.status === 'disposed' || u.screening?.status !== 'passed';
  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-ink-900">Unit {u.unitNumber}</h2>
          <p className="text-sm text-ink-500">
            {u.component} · {u.volumeMl} ml · donor ref {u.donorRef || '—'}
          </p>
        </div>
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50 text-2xl font-extrabold text-red-700">
          {u.bloodGroup}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Badge tone={u.status === 'available' ? 'green' : u.status === 'quarantined' ? 'amber' : 'gray'}>{u.status}</Badge>
        <Badge tone={u.screening?.status === 'passed' ? 'green' : u.screening?.status === 'failed' ? 'red' : 'amber'}>
          Screening {u.screening?.status}
        </Badge>
        <Badge tone={u.expired ? 'red' : u.nearExpiry ? 'amber' : 'green'}>
          {u.expired ? `Expired ${Math.abs(u.daysLeft)}d ago` : `${u.daysLeft} day(s) left`}
        </Badge>
      </div>
      <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-ink-500">Collected</dt>
          <dd className="font-semibold">{fmtDate(u.collectionDate)}</dd>
        </div>
        <div>
          <dt className="text-ink-500">Expires</dt>
          <dd className="font-semibold">{fmtDate(u.expiryDate)}</dd>
        </div>
        <div>
          <dt className="text-ink-500">Storage</dt>
          <dd className="font-semibold">{u.storageLocation || '—'}</dd>
        </div>
      </dl>
      {u.source?.hospitalName && <p className="mt-3 text-sm text-ink-600">Received from {u.source.hospitalName}</p>}
      <div className="mt-4">
        <Note tone={bad ? 'amber' : 'teal'}>
          {bad
            ? 'This unit is not cleared for issue. Follow your blood bank protocol before any use.'
            : 'Unit is listed as available. Clinical compatibility and release must still be confirmed by qualified blood bank staff.'}
        </Note>
      </div>
    </div>
  );
}
