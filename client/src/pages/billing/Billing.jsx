import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Camera, CheckCircle2, Minus, Plus, ReceiptText, ScanLine, ScanSearch, Trash2, AlertCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import InvoiceView from '../../components/InvoiceView';
import Modal, { ConfirmDialog } from '../../components/Modal';
import BarcodeScannerModal from '../../components/BarcodeScannerModal';
import { Badge, EmptyState, Input, Note, PageHeader, PageLoader, Spinner } from '../../components/ui';
import { expiryText, fmtDate, money, newKey } from '../../utils/format';
import { handleDecimalKeyDown, handleNumericKeyDown, sanitizeDigits, sanitizeLetters, validateMobile, validatePersonName } from '../../utils/validation';
import { allocatePoolLines, computeBillSummary, getMedUnitPricing, getPoolAvail, validateBillingQty } from '../../utils/billingPricing';

export default function Billing() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const meds = useFetch('/medicines', { sellable: 'true' });

  // Scan + Search state
  const [scanCode, setScanCode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [continuousScan, setContinuousScan] = useState(true);
  const [defaultScanUnit, setDefaultScanUnit] = useState('tablet'); // 'tablet' | 'strip' for loose-enabled medicines
  const [cameraOpen, setCameraOpen] = useState(false);
  const [scanBanner, setScanBanner] = useState(null); // { tone: 'success'|'error', title, details }
  const [q, setQ] = useState('');
  const [selectedItem, setSelectedItem] = useState(null); // { med, batches, billingUnit, qty } for explicit Strip vs Tablet + qty selection

  // Cart & Bill state: [{ lineKey, med, qty, batches, batchId, billingUnit }]
  const [cart, setCart] = useState([]);
  const cartRef = useRef([]);
  cartRef.current = cart;
  const [confirmClear, setConfirmClear] = useState(false);
  const [customer, setCustomer] = useState({ name: '', phone: '' });
  const [discount, setDiscount] = useState('');
  const [payment, setPayment] = useState('cash');
  const [custErrors, setCustErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [invoice, setInvoice] = useState(null);

  const key = useRef(newKey());
  const scanRef = useRef(null);

  useEffect(() => {
    scanRef.current?.focus();
  }, []);

  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    return (meds.data || [])
      .filter((m) => `${m.name} ${m.genericName || ''} ${m.barcode || ''} ${m.strength || ''}`.toLowerCase().includes(t))
      .slice(0, 8);
  }, [q, meds.data]);

  const upsertCartItem = useCallback((med, batches, { batchId = '', billingUnit = null, increment = 1 } = {}) => {
    const pkg = getMedUnitPricing(med);
    const chosenUnit = pkg.allowLoose
      ? billingUnit === 'strip' || billingUnit === 'tablet'
        ? billingUnit
        : defaultScanUnit
      : 'unit';

    const lineKey = `${med._id}|${batchId || ''}|${chosenUnit}`;
    const poolAvail = getPoolAvail(batches, batchId);

    if (poolAvail <= 0) {
      toast.error(`${med.name} has 0 available sellable units`);
      return false;
    }

    const addBase = chosenUnit === 'strip' && pkg.allowLoose ? increment * pkg.unitsPerStrip : increment;
    const currentCart = cartRef.current;
    const existingPoolBase = currentCart
      .filter((c) => c.med._id === med._id && (c.batchId || '') === (batchId || ''))
      .reduce((s, c) => {
        const p = getMedUnitPricing(c.med);
        const qNum = Math.max(1, Math.floor(Number(c.qty) || 1));
        return s + (c.billingUnit === 'strip' && p.allowLoose ? qNum * p.unitsPerStrip : qNum);
      }, 0);

    if (existingPoolBase + addBase > poolAvail) {
      toast.error(
        `Cannot exceed available stock (${poolAvail} ${pkg.allowLoose ? pkg.baseUnit : med.unit}(s)) for ${med.name}`
      );
      return false;
    }

    setCart((prev) => {
      const existing = prev.find((c) => c.lineKey === lineKey);
      if (existing) {
        return prev.map((c) =>
          c.lineKey === lineKey ? { ...c, qty: Math.max(1, Math.floor(Number(c.qty) || 1)) + increment, batches } : c
        );
      }
      return [...prev, { lineKey, med, qty: increment, batches, batchId, billingUnit: chosenUnit }];
    });
    return true;
  }, [defaultScanUnit]);

  const add = async (m, billingUnit = null) => {
    setQ('');
    try {
      const batches = (await api.get(`/stock/fefo/${m._id}`)).data.data;
      upsertCartItem(m, batches, { batchId: '', billingUnit, increment: 1 });
      if (continuousScan) scanRef.current?.focus();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const selectMedForBilling = async (m) => {
    const pkg = getMedUnitPricing(m);
    if (!pkg.allowLoose) {
      return add(m, 'unit');
    }
    setQ('');
    try {
      const batches = (await api.get(`/stock/fefo/${m._id}`)).data.data;
      const avail = getPoolAvail(batches);
      if (avail <= 0) {
        toast.error(`${m.name} has 0 available sellable units`);
        return;
      }
      setSelectedItem({
        med: m,
        batches,
        billingUnit: defaultScanUnit,
        qty: 1,
      });
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const confirmSelectedAdd = () => {
    if (!selectedItem) return;
    const qCheck = validateBillingQty(selectedItem.qty);
    if (!qCheck.valid) {
      toast.error(qCheck.error);
      return;
    }
    const okAdded = upsertCartItem(selectedItem.med, selectedItem.batches, {
      batchId: '',
      billingUnit: selectedItem.billingUnit,
      increment: qCheck.qty,
    });
    if (okAdded) {
      const pkg = getMedUnitPricing(selectedItem.med);
      const unitWord = selectedItem.billingUnit === 'strip' ? 'strip(s)' : `${pkg.baseUnit}(s)`;
      toast.success(`Added ${qCheck.qty} ${unitWord} of ${selectedItem.med.name}`);
      setSelectedItem(null);
      if (continuousScan) scanRef.current?.focus();
    }
  };

  const handleBarcodeLookup = useCallback(
    async (rawCode) => {
      const code = String(rawCode ?? scanCode).trim();
      if (!code || scanning) return;
      setScanning(true);
      setScanCode('');

      try {
        const { data } = await api.get(`/scan/${encodeURIComponent(code)}`);
        const res = data.data;

        if (res.type !== 'medicine' || !res.medicine) {
          const msg = `Barcode "${code}" does not match a medicine in this hospital.`;
          setScanBanner({ tone: 'error', title: 'Unknown Barcode', details: msg });
          toast.error(msg);
          return;
        }

        const med = res.medicine;
        const sellableBatches = res.sellableBatches || [];
        const pkg = getMedUnitPricing(med);

        if (med.isActive === false) {
          const msg = `${med.name} is inactive and cannot be billed.`;
          setScanBanner({ tone: 'error', title: 'Inactive Medicine', details: msg });
          toast.error(msg);
          return;
        }

        // Internal batch barcode -> pin that eligible batch
        if (res.matchedBy === 'internal_batch_barcode' && res.matchedBatch) {
          const mb = res.matchedBatch;
          if (!mb.isSellable) {
            const msg = `Batch ${mb.batchNumber} (${med.name}) cannot be billed: ${mb.sellableReason}.`;
            setScanBanner({ tone: 'error', title: `Batch Not Sellable (${mb.sellableReason})`, details: msg });
            toast.error(msg);
            return;
          }

          const unitToUse = pkg.allowLoose ? defaultScanUnit : 'unit';
          const added = upsertCartItem(med, sellableBatches, { batchId: mb._id, billingUnit: unitToUse, increment: 1 });
          if (added) {
            const priceShown = unitToUse === 'strip' ? pkg.stripPrice : pkg.allowLoose ? pkg.tabletPrice : mb.mrp || med.mrp;
            setScanBanner({
              tone: 'success',
              title: `${med.name}${med.strength ? ` ${med.strength}` : ''} (Batch ${mb.batchNumber})`,
              details: `Exp: ${fmtDate(mb.expiryDate)} · Available: ${mb.availableQuantity} ${pkg.allowLoose ? pkg.baseUnit : med.unit}(s)${pkg.allowLoose ? ` (${pkg.unitsPerStrip}/strip)` : ''} · Price: ${money(priceShown)}/${unitToUse === 'unit' ? med.unit : unitToUse}`,
            });
            toast.success(`Added ${med.name} (${mb.batchNumber})`);
          }
          return;
        }

        // Manufacturer barcode or batch number lookup -> FEFO
        if (sellableBatches.length === 0) {
          const totalPhysical = (res.batches || []).reduce((s, b) => s + (b.totalQuantity || 0), 0);
          const msg =
            totalPhysical > 0
              ? `${med.name} has no eligible stock (remaining batches are expired, quarantined, or reserved).`
              : `${med.name} is currently out of stock.`;
          setScanBanner({ tone: 'error', title: 'No Sellable Stock', details: msg });
          toast.error(msg);
          return;
        }

        const firstBatch = sellableBatches[0];
        const unitToUse = pkg.allowLoose ? defaultScanUnit : 'unit';
        const added = upsertCartItem(med, sellableBatches, { batchId: '', billingUnit: unitToUse, increment: 1 });
        if (added) {
          const avail = med.stock?.sellable ?? firstBatch.availableQuantity;
          const priceShown = unitToUse === 'strip' ? pkg.stripPrice : pkg.allowLoose ? pkg.tabletPrice : firstBatch.mrp || med.mrp;
          setScanBanner({
            tone: 'success',
            title: `${med.name}${med.strength ? ` ${med.strength}` : ''}`,
            details: `FEFO Batch: ${firstBatch.batchNumber} (Exp ${fmtDate(firstBatch.expiryDate)}) · Available: ${avail} ${pkg.allowLoose ? pkg.baseUnit : med.unit}(s)${pkg.allowLoose ? ` (1 strip = ${pkg.unitsPerStrip})` : ''} · ${money(priceShown)}/${unitToUse === 'unit' ? med.unit : unitToUse}`,
          });
          toast.success(`Scanned ${med.name}`);
        }
      } catch (e) {
        const msg = errMsg(e);
        setScanBanner({ tone: 'error', title: 'Barcode Not Found', details: msg });
        toast.error(msg);
      } finally {
        setScanning(false);
        if (continuousScan) {
          setTimeout(() => scanRef.current?.focus(), 40);
        }
      }
    },
    [scanCode, scanning, continuousScan, defaultScanUnit, upsertCartItem]
  );

  useEffect(() => {
    const initialScan = params.get('scan');
    if (initialScan) {
      params.delete('scan');
      setParams(params, { replace: true });
      handleBarcodeLookup(initialScan);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setQty = (lineKey, rawVal) =>
    setCart((prev) =>
      prev.map((c) => (c.lineKey === lineKey ? { ...c, qty: rawVal } : c))
    );

  const stepQty = (lineKey, delta) =>
    setCart((prev) =>
      prev.map((c) => {
        if (c.lineKey !== lineKey) return c;
        const cur = validateBillingQty(c.qty);
        const next = cur.valid ? Math.max(1, cur.qty + delta) : 1;
        return { ...c, qty: next };
      })
    );

  const setLineUnit = (lineKey, nextUnit) =>
    setCart((prev) => {
      const target = prev.find((c) => c.lineKey === lineKey);
      if (!target || target.billingUnit === nextUnit) return prev;
      const targetQty = Math.max(1, Math.floor(Number(target.qty) || 1));
      const newKeyStr = `${target.med._id}|${target.batchId || ''}|${nextUnit}`;
      const existing = prev.find((c) => c.lineKey === newKeyStr && c.lineKey !== lineKey);
      if (existing) {
        return prev
          .filter((c) => c.lineKey !== lineKey)
          .map((c) =>
            c.lineKey === newKeyStr ? { ...c, qty: Math.max(1, Math.floor(Number(c.qty) || 1)) + targetQty } : c
          );
      }
      return prev.map((c) => (c.lineKey === lineKey ? { ...c, billingUnit: nextUnit, lineKey: newKeyStr, qty: targetQty } : c));
    });

  const addSiblingLooseOrStrip = (c, siblingUnit) => {
    upsertCartItem(c.med, c.batches, { batchId: c.batchId, billingUnit: siblingUnit, increment: 1 });
  };

  const setLineBatch = (lineKey, nextBatchId) =>
    setCart((prev) => {
      const target = prev.find((c) => c.lineKey === lineKey);
      if (!target) return prev;
      const newKeyStr = `${target.med._id}|${nextBatchId || ''}|${target.billingUnit}`;
      const existing = prev.find((c) => c.lineKey === newKeyStr && c.lineKey !== lineKey);
      if (existing) {
        return prev
          .filter((c) => c.lineKey !== lineKey)
          .map((c) => (c.lineKey === newKeyStr ? { ...c, qty: c.qty + target.qty } : c));
      }
      return prev.map((c) => (c.lineKey === lineKey ? { ...c, batchId: nextBatchId, lineKey: newKeyStr } : c));
    });

  const remove = (lineKey) => setCart((prev) => prev.filter((c) => c.lineKey !== lineKey));

  const priced = useMemo(() => allocatePoolLines(cart), [cart]);
  const { subtotal, discount: disc, total } = useMemo(() => computeBillSummary(priced, discount), [priced, discount]);
  const hasShort = priced.some((c) => c.short > 0 || c.poolOverAllocated);
  const hasInvalidQty = priced.some((c) => c.invalidQty);
  const invalidDiscount = discount !== '' && (!Number.isFinite(Number(discount)) || Number(discount) < 0);

  const submit = async () => {
    if (!cart.length) return toast.error('Add at least one medicine');
    if (hasInvalidQty) return toast.error('Fix invalid item quantities (whole numbers of 1 or more)');
    if (hasShort) return toast.error('Reduce quantities that are above available stock');
    if (invalidDiscount) return toast.error('Discount must be a valid non-negative amount');
    const er = {};
    if (customer.name) {
      const nameErr = validatePersonName(customer.name, 'Customer name', { required: false, max: 50 });
      if (nameErr) er.name = nameErr;
    }
    if (customer.phone) {
      const phoneErr = validateMobile(customer.phone, 'Customer phone', { required: false });
      if (phoneErr) er.phone = phoneErr;
    }
    setCustErrors(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      const r = await api.post('/sales', {
        items: cart.map((c) => ({
          medicineId: c.med._id,
          batchId: c.batchId || undefined,
          quantity: Math.max(1, Math.floor(Number(c.qty) || 1)),
          billingUnit: c.billingUnit,
        })),
        customerName: customer.name,
        customerPhone: customer.phone,
        discount: disc,
        paymentMethod: payment,
        idempotencyKey: key.current,
      });
      setInvoice(r.data.data);
      toast.success(r.data.message);
      key.current = newKey();
      setCart([]);
      setScanBanner(null);
      setCustomer({ name: '', phone: '' });
      setDiscount('');
      meds.reload();
    } catch (e) {
      toast.error(errMsg(e));
      meds.reload();
      cart.forEach(async (c) => {
        try {
          const b = (await api.get(`/stock/fefo/${c.med._id}`)).data.data;
          setCart((cur) => cur.map((x) => (x.lineKey === c.lineKey ? { ...x, batches: b } : x)));
        } catch {
          /* ignore */
        }
      });
    } finally {
      setBusy(false);
    }
  };

  if (!can('billing')) return <Note tone="amber">Your account is not allowed to create bills. Ask the pharmacy owner to enable billing.</Note>;
  if (meds.loading) return <PageLoader />;

  return (
    <>
      <PageHeader
        title="New bill"
        subtitle="Scan barcodes or search medicines manually. Supports complete strips, loose tablets/capsules, and mixed billing using FEFO batch deduction."
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <div className="space-y-4 min-w-0">
          {/* Fast Barcode Scanner + Manual Search Fallback */}
          <div className="card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-brand-700">
                <ScanLine className="h-4 w-4" /> Fast Barcode Billing
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center rounded-lg border border-ink-200 bg-ink-50 p-0.5 text-xs">
                  <span className="px-2 text-[11px] font-medium text-ink-500">Default unit:</span>
                  {['tablet', 'strip'].map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => setDefaultScanUnit(u)}
                      className={`rounded-md px-2.5 py-1 font-semibold capitalize transition ${
                        defaultScanUnit === u ? 'bg-white text-brand-700 shadow-sm' : 'text-ink-500 hover:text-ink-800'
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-medium text-ink-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={continuousScan}
                    onChange={(e) => setContinuousScan(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-ink-300 text-brand-600"
                  />
                  Continuous scan
                </label>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleBarcodeLookup();
              }}
              className="flex flex-wrap gap-2"
            >
              <div className="relative min-w-[200px] flex-1">
                <ScanLine className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-brand-600" />
                <input
                  ref={scanRef}
                  value={scanCode}
                  onChange={(e) => setScanCode(e.target.value)}
                  disabled={scanning}
                  placeholder="Scan product or batch barcode (USB / Bluetooth), or enter code + Enter…"
                  className="input !py-2.5 pl-10 text-sm font-medium border-brand-200 focus:border-brand-500"
                  aria-label="Scan barcode for billing"
                  autoComplete="off"
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={scanning || !scanCode.trim()}>
                {scanning ? <Spinner className="h-4 w-4 text-white" /> : <ScanLine className="h-4 w-4" />} Scan / Add
              </button>
              <button type="button" className="btn btn-outline" onClick={() => setCameraOpen(true)}>
                <Camera className="h-4 w-4" /> Camera
              </button>
            </form>

            {scanBanner && (
              <div
                className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs ${
                  scanBanner.tone === 'error'
                    ? 'border-red-200 bg-red-50 text-red-900'
                    : 'border-teal-200 bg-teal-50 text-teal-950'
                }`}
              >
                {scanBanner.tone === 'error' ? (
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-700 mt-0.5" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-bold">{scanBanner.title}</p>
                  <p className="mt-0.5 opacity-90">{scanBanner.details}</p>
                </div>
              </div>
            )}

            {/* Medicine Search Fallback */}
            <div className="border-t border-ink-100 pt-3">
              <div className="relative">
                <ScanSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && results[0] && selectMedForBilling(results[0])}
                  className="input pl-9 text-sm"
                  placeholder="Or search medicine manually by name, generic name, strength…"
                  aria-label="Search medicine manually to add"
                />
              </div>
              {q.trim() && (
                <div className="mt-2 max-h-64 divide-y divide-ink-100 overflow-y-auto rounded-lg border border-ink-100">
                  {results.length === 0 && (
                    <p className="p-3 text-sm text-ink-500">
                      No sellable medicine matches “{q}”. It may be out of stock or expired.
                    </p>
                  )}
                  {results.map((m) => {
                    const pkg = getMedUnitPricing(m);
                    return (
                      <div
                        key={m._id}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 hover:bg-brand-50/50"
                      >
                        <button
                          type="button"
                          onClick={() => selectMedForBilling(m)}
                          className="min-w-[180px] flex-1 text-left"
                        >
                          <p className="text-sm font-semibold text-ink-900">
                            {m.name} <span className="font-normal text-ink-500">{m.strength}</span>
                          </p>
                          <p className="text-xs text-ink-500">
                            {m.genericName || '—'} · exp {fmtDate(m.stock.nextExpiry)} ·{' '}
                            <b>
                              {m.stock.sellable} {pkg.allowLoose ? pkg.baseUnit : m.unit}(s)
                            </b>
                            {pkg.allowLoose && ` (${pkg.unitsPerStrip}/strip)`}
                          </p>
                        </button>
                        <div className="flex items-center gap-1.5">
                          {pkg.allowLoose ? (
                            <>
                              <button
                                type="button"
                                onClick={() => add(m, 'tablet')}
                                className="btn btn-outline btn-sm text-xs bg-white"
                              >
                                + {m.baseUnit || 'Tablet'} ({money(pkg.tabletPrice)})
                              </button>
                              <button
                                type="button"
                                onClick={() => add(m, 'strip')}
                                className="btn btn-primary btn-sm text-xs"
                              >
                                + Strip ({money(pkg.stripPrice)})
                              </button>
                            </>
                          ) : (
                            <button type="button" onClick={() => add(m, 'unit')} className="btn btn-primary btn-sm text-xs">
                              Add ({money(m.mrp)})
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {selectedItem && (() => {
                const pkg = getMedUnitPricing(selectedItem.med);
                const avail = getPoolAvail(selectedItem.batches);
                const isStrip = selectedItem.billingUnit === 'strip';
                const qCheck = validateBillingQty(selectedItem.qty);
                const safeQty = qCheck.valid ? qCheck.qty : 0;
                const unitPrice = isStrip ? pkg.stripPrice : pkg.tabletPrice;
                const calcTotal = qCheck.valid ? Math.round(unitPrice * 100 * safeQty) / 100 : 0;
                const deductBase = isStrip ? safeQty * pkg.unitsPerStrip : safeQty;
                const overStock = qCheck.valid && deductBase > avail;
                const baseLabel = selectedItem.med.baseUnit || 'Tablet';
                return (
                  <div className="mt-3 rounded-xl border border-brand-200 bg-brand-50/40 p-4 space-y-3" data-testid="loose-unit-selector-panel">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-ink-900">
                          {selectedItem.med.name}{' '}
                          <span className="font-normal text-ink-500">{selectedItem.med.strength}</span>
                        </p>
                        <p className="text-xs text-ink-600">
                          1 Strip = {pkg.unitsPerStrip} {baseLabel.toLowerCase()}s · Available:{' '}
                          <b>{avail} {baseLabel.toLowerCase()}(s)</b>
                          {pkg.unitsPerStrip > 1 && ` (${Math.floor(avail / pkg.unitsPerStrip)} strips + ${avail % pkg.unitsPerStrip})`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedItem(null)}
                        className="text-xs font-medium text-ink-500 hover:text-ink-800"
                      >
                        Cancel
                      </button>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-[1fr_140px_auto] sm:items-end">
                      <div>
                        <p className="label text-xs">Billing Unit</p>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedItem((s) => ({ ...s, billingUnit: 'strip' }))}
                            className={`rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${
                              isStrip
                                ? 'border-brand-600 bg-white text-brand-700 shadow-sm ring-1 ring-brand-500'
                                : 'border-ink-200 bg-white/70 text-ink-600 hover:bg-white'
                            }`}
                          >
                            <span className="block">Strip ({pkg.unitsPerStrip}/strip)</span>
                            <span className="text-[11px] font-bold">{money(pkg.stripPrice)} / strip</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedItem((s) => ({ ...s, billingUnit: 'tablet' }))}
                            className={`rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${
                              !isStrip
                                ? 'border-brand-600 bg-white text-brand-700 shadow-sm ring-1 ring-brand-500'
                                : 'border-ink-200 bg-white/70 text-ink-600 hover:bg-white'
                            }`}
                          >
                            <span className="block">{baseLabel} (Loose)</span>
                            <span className="text-[11px] font-bold">{money(pkg.tabletPrice)} / {baseLabel.toLowerCase()}</span>
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="label text-xs" htmlFor="selected-billing-qty">
                          {isStrip ? 'Number of strips' : `Number of ${baseLabel.toLowerCase()}s`}
                        </label>
                        <input
                          id="selected-billing-qty"
                          type="number"
                          min="1"
                          step="1"
                          value={selectedItem.qty}
                          onKeyDown={handleNumericKeyDown}
                          onChange={(e) => setSelectedItem((s) => ({ ...s, qty: e.target.value }))}
                          className={`input text-center font-bold ${!qCheck.valid ? 'border-red-400' : ''}`}
                        />
                      </div>

                      <div className="flex flex-col items-end justify-end gap-1">
                        <div className="text-right">
                          <span className="block text-[11px] text-ink-500">
                            {safeQty} {isStrip ? 'Strip' : baseLabel}{safeQty === 1 ? '' : 's'} × {money(unitPrice)}
                          </span>
                          <span className="text-base font-extrabold text-brand-700">{money(calcTotal)}</span>
                        </div>
                        <button
                          type="button"
                          disabled={!qCheck.valid || overStock}
                          onClick={confirmSelectedAdd}
                          className="btn btn-primary btn-sm w-full sm:w-auto"
                        >
                          <Plus className="h-4 w-4" /> Add to Bill
                        </button>
                      </div>
                    </div>

                    <p className={`text-xs ${!qCheck.valid || overStock ? 'font-semibold text-red-600' : 'text-ink-500'}`}>
                      {!qCheck.valid
                        ? qCheck.error
                        : overStock
                        ? `Insufficient stock: ${deductBase} ${baseLabel.toLowerCase()}(s) requested, only ${avail} available.`
                        : `Stock deduction: ${deductBase} ${baseLabel.toLowerCase()}(s) from available ${avail}.`}
                    </p>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Billing Cart */}
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3 bg-ink-50/50">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-ink-800">Billing Cart</h3>
                <Badge tone="blue">{priced.length} line(s)</Badge>
              </div>
              {priced.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  disabled={busy}
                  className="btn btn-ghost btn-sm text-red-600 text-xs"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear cart
                </button>
              )}
            </div>

            {priced.length === 0 ? (
              <EmptyState icon={ReceiptText} title="The bill is empty" text="Scan a barcode or search for a medicine above to add it." />
            ) : (
              <ul className="divide-y divide-ink-100">
                {priced.map((c) => {
                  const hasSibling = c.pkg.allowLoose && !priced.some(
                    (other) =>
                      other.med._id === c.med._id &&
                      (other.batchId || '') === (c.batchId || '') &&
                      other.billingUnit !== c.billingUnit
                  );
                  return (
                    <li key={c.lineKey} className="p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-[180px] flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-semibold text-ink-900">
                              {c.med.name} <span className="font-normal text-ink-500">{c.med.strength}</span>
                            </p>
                            {c.pkg.allowLoose && (
                              <Badge tone={c.billingUnit === 'tablet' ? 'purple' : 'teal'}>
                                {c.billingUnit === 'tablet' ? `Loose ${c.med.baseUnit || 'Tablet'}` : `Strip (${c.pkg.unitsPerStrip}/strip)`}
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-ink-500 mt-0.5">
                            <b>{money(c.unitPrice)}</b> per{' '}
                            {c.pkg.allowLoose ? (c.billingUnit === 'strip' ? 'strip' : c.pkg.baseUnit) : c.med.unit}
                            {c.pkg.allowLoose && (
                              <span className="text-ink-400">
                                {' '}
                                ({c.billingUnit === 'tablet' ? `Strip ${money(c.pkg.stripPrice)}` : `${c.pkg.baseUnit} ${money(c.pkg.tabletPrice)}`})
                              </span>
                            )}{' '}
                            · {c.poolAvail} {c.pkg.allowLoose ? c.pkg.baseUnit : c.med.unit}(s) available
                            {c.pkg.allowLoose && ` · Deducting ${c.baseNeeded} ${c.pkg.baseUnit}(s)`}
                          </p>
                        </div>

                        {c.pkg.allowLoose && (
                          <div className="inline-flex rounded-lg border border-ink-200 bg-ink-50 p-0.5 text-xs">
                            <button
                              type="button"
                              onClick={() => setLineUnit(c.lineKey, 'tablet')}
                              className={`rounded-md px-2 py-1 font-semibold ${
                                c.billingUnit === 'tablet' ? 'bg-white text-brand-700 shadow-sm' : 'text-ink-500'
                              }`}
                            >
                              {c.med.baseUnit || 'Tablet'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setLineUnit(c.lineKey, 'strip')}
                              className={`rounded-md px-2 py-1 font-semibold ${
                                c.billingUnit === 'strip' ? 'bg-white text-brand-700 shadow-sm' : 'text-ink-500'
                              }`}
                            >
                              Strip ({c.pkg.unitsPerStrip})
                            </button>
                          </div>
                        )}

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            className="btn btn-outline btn-sm !px-2"
                            onClick={() => stepQty(c.lineKey, -1)}
                            aria-label="Decrease"
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={c.qty}
                            onKeyDown={handleNumericKeyDown}
                            onChange={(e) => setQty(c.lineKey, e.target.value)}
                            className={`input !w-16 text-center ${c.invalidQty ? 'border-red-400' : ''}`}
                            aria-label="Quantity"
                          />
                          <button
                            type="button"
                            className="btn btn-outline btn-sm !px-2"
                            onClick={() => stepQty(c.lineKey, 1)}
                            aria-label="Increase"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                          {c.pkg.allowLoose && (
                            <span className="ml-1 text-xs font-medium text-ink-500">
                              {c.billingUnit === 'strip'
                                ? `strip${c.safeQty === 1 ? '' : 's'}`
                                : `${c.pkg.baseUnit}${c.safeQty === 1 ? '' : 's'}`}
                            </span>
                          )}
                        </div>
                        <p className="w-24 text-right font-bold">{money(c.total)}</p>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm text-red-600"
                          onClick={() => remove(c.lineKey)}
                          aria-label="Remove"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                        {hasSibling && (
                          <button
                            type="button"
                            onClick={() =>
                              addSiblingLooseOrStrip(c, c.billingUnit === 'strip' ? 'tablet' : 'strip')
                            }
                            className="rounded-md border border-brand-200 bg-brand-50 px-2 py-1 font-semibold text-brand-700 hover:bg-brand-100"
                          >
                            + Add {c.billingUnit === 'strip' ? `Loose ${c.med.baseUnit || 'Tablet'}` : 'Strip'}
                          </button>
                        )}

                        {c.batches.length > 1 && (
                          <select
                            aria-label="Batch allocation mode"
                            value={c.batchId}
                            onChange={(e) => setLineBatch(c.lineKey, e.target.value)}
                            className="rounded-md border border-ink-200 bg-white px-2 py-1 text-xs font-medium text-ink-700"
                          >
                            <option value="">FEFO Auto ({c.batches.length} batches)</option>
                            {c.batches.map((b) => (
                              <option key={b._id} value={b._id}>
                                Batch {b.batchNumber} (
                                {b.availableQuantity ?? Math.max(0, (b.quantity || 0) - (b.reservedQuantity || 0))} avail · exp {fmtDate(b.expiryDate)})
                              </option>
                            ))}
                          </select>
                        )}

                        {c.lines.map((l, i) => (
                          <span key={l.batch._id} className="inline-flex items-center gap-1 rounded-md bg-teal-50 px-2 py-1 font-medium text-teal-800">
                            {i === 0 && !c.batchId && <Badge tone="teal" className="!py-0">FEFO</Badge>}
                            {l.qty} {c.pkg.allowLoose ? c.pkg.baseUnit : c.med.unit}(s) from {l.batch.batchNumber} · {expiryText(l.batch.daysLeft, l.batch.status)}
                          </span>
                        ))}

                        {c.invalidQty && (
                          <span className="rounded-md bg-red-50 px-2 py-1 font-semibold text-red-700">
                            {c.qtyError}
                          </span>
                        )}

                        {(c.short > 0 || c.poolOverAllocated) && (
                          <span className="rounded-md bg-red-50 px-2 py-1 font-semibold text-red-700">
                            Only {c.poolAvail} {c.pkg.allowLoose ? c.pkg.baseUnit : c.med.unit}(s) available
                            {c.poolOverAllocated ? ` (${c.poolRequestedBase} requested)` : `: reduce by ${c.short}`}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Bill Summary */}
        <div className="card h-fit space-y-4 p-5 xl:sticky xl:top-24">
          <h3 className="font-bold text-ink-800">Bill summary</h3>
          <Input
            label="Customer name"
            placeholder="Walk-in customer (letters only)"
            value={customer.name}
            error={custErrors.name}
            onChange={(e) => {
              const val = sanitizeLetters(e.target.value).slice(0, 50);
              setCustomer({ ...customer, name: val });
              if (custErrors.name) setCustErrors((prev) => ({ ...prev, name: '' }));
            }}
            maxLength={50}
          />
          <Input
            label="Phone (10 digits)"
            placeholder="10-digit mobile"
            value={customer.phone}
            error={custErrors.phone}
            onKeyDown={handleNumericKeyDown}
            onChange={(e) => {
              const val = sanitizeDigits(e.target.value).slice(0, 10);
              setCustomer({ ...customer, phone: val });
              if (custErrors.phone) setCustErrors((prev) => ({ ...prev, phone: '' }));
            }}
            maxLength={10}
          />
          <div>
            <p className="label">Payment method</p>
            <div className="grid grid-cols-3 gap-2">
              {['cash', 'upi', 'card'].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPayment(p)}
                  className={`rounded-lg border px-3 py-2 text-sm font-semibold capitalize ${
                    payment === p ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-ink-200 text-ink-600 hover:bg-ink-50'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
          <Input
            label="Discount (₹)"
            value={discount}
            onKeyDown={handleDecimalKeyDown}
            onChange={(e) => setDiscount(e.target.value)}
            placeholder="e.g. 50"
          />
          <div className="space-y-1.5 border-t border-dashed border-ink-200 pt-4 text-sm">
            <div className="flex justify-between text-ink-600">
              <span>Subtotal</span>
              <span>{money(subtotal)}</span>
            </div>
            {disc > 0 && (
              <div className="flex justify-between text-ink-600">
                <span>Discount</span>
                <span>−{money(disc)}</span>
              </div>
            )}
            <div className="flex justify-between text-lg font-extrabold">
              <span>Total</span>
              <span>{money(total)}</span>
            </div>
            <p className="text-xs text-ink-500">GST is already included in MRP.</p>
          </div>
          <button
            type="button"
            className="btn btn-teal w-full py-3 text-base"
            onClick={submit}
            disabled={busy || !cart.length || hasShort || hasInvalidQty || invalidDiscount}
          >
            {busy ? <Spinner className="h-5 w-5 text-white" /> : <CheckCircle2 className="h-5 w-5" />} Complete sale
          </button>
        </div>
      </div>

      <BarcodeScannerModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onScan={(scanned) => {
          setCameraOpen(false);
          handleBarcodeLookup(scanned);
        }}
        title="Scan Medicine or Batch Barcode"
        subtitle="Point camera or scan with USB/Bluetooth scanner to add directly to bill."
      />

      <ConfirmDialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        onConfirm={() => {
          setCart([]);
          setScanBanner(null);
          setConfirmClear(false);
          toast.success('Billing cart cleared');
          if (continuousScan) scanRef.current?.focus();
        }}
        danger
        title="Clear billing cart?"
        confirmText="Clear cart"
        message={`Remove all ${cart.length} line(s) from the current bill?`}
      />

      <Modal
        open={!!invoice}
        onClose={() => setInvoice(null)}
        size="md"
        title="Sale completed"
        subtitle="Stock has been deducted from the batches shown below."
        footer={
          <button
            className="btn btn-primary"
            onClick={() => {
              setInvoice(null);
              scanRef.current?.focus();
            }}
          >
            Start next bill
          </button>
        }
      >
        {invoice && <InvoiceView sale={invoice} />}
      </Modal>
    </>
  );
}
