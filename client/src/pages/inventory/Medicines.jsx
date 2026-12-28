import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Layers, Pencil, Plus, Printer, ScanLine, Search, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import DataTable from '../../components/DataTable';
import Modal, { ConfirmDialog } from '../../components/Modal';
import BarcodeScannerModal from '../../components/BarcodeScannerModal';
import BarcodeLabelModal from '../../components/BarcodeLabelModal';
import { Badge, Checkbox, ExpiryBadge, Input, Note, PageHeader, SearchableSelect, Spinner, StockBadge, Textarea } from '../../components/ui';
import { handleDecimalKeyDown, handleNumericKeyDown, validatePrice, validateQuantity } from '../../utils/validation';
import { expiryText, fmtDate, money } from '../../utils/format';

const FORMS = ['Tablet', 'Capsule', 'Syrup', 'Injection', 'Ointment', 'Drops', 'Inhaler', 'Powder', 'Other'];
const UNITS = ['strip', 'bottle', 'vial', 'tube', 'box', 'pack', 'piece', 'tablet', 'capsule'];
const BASE_UNITS = ['Tablet', 'Capsule'];
const EMPTY = {
  name: '', genericName: '', category: '', manufacturer: '', dosageForm: 'Tablet', strength: '', unit: 'strip',
  mrp: '', gstPercent: 12, reorderLevel: 20, barcode: '', rack: '', prescriptionRequired: false, description: '',
  allowLooseSale: false, baseUnit: 'Tablet', unitsPerStrip: 10, stripsPerBox: '', stripSellingPrice: '', tabletSellingPrice: '',
};

function validate(f) {
  const e = {};
  if (!f.name?.trim()) e.name = 'Medicine name is required';
  else if (f.name.trim().length > 100) e.name = 'Medicine name cannot exceed 100 characters';
  if (!f.category) e.category = 'Choose a category';
  const mrpErr = validatePrice(f.mrp, f.allowLooseSale ? 'Selling price per strip' : 'MRP per unit', { required: true, min: 0 });
  if (mrpErr) e.mrp = mrpErr;
  const reorderErr = validateQuantity(f.reorderLevel, 'Reorder level', { required: true, min: 0, integer: true });
  if (reorderErr) e.reorderLevel = reorderErr;
  if (f.gstPercent === '' || Number(f.gstPercent) < 0 || Number(f.gstPercent) > 28) e.gstPercent = 'GST must be between 0 and 28';

  if (f.allowLooseSale) {
    const upsErr = validateQuantity(f.unitsPerStrip, 'Units per strip', { required: true, min: 1, integer: true });
    if (upsErr) e.unitsPerStrip = upsErr;
    if (f.stripsPerBox !== '' && f.stripsPerBox !== null && f.stripsPerBox !== undefined) {
      const boxErr = validateQuantity(f.stripsPerBox, 'Strips per box', { required: false, min: 1, integer: true });
      if (boxErr) e.stripsPerBox = boxErr;
    }
    const tabErr = validatePrice(f.tabletSellingPrice, 'Selling price per tablet', { required: true, min: 0 });
    if (tabErr) e.tabletSellingPrice = tabErr;
  }
  return e;
}

export default function Medicines() {
  const { user, isAdmin, can } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const meds = useFetch('/medicines', { active: 'all' });
  const cats = useFetch('/categories');
  const [catFilter, setCatFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [editing, setEditing] = useState(null); // null | {} (new) | medicine
  const [form, setForm] = useState(EMPTY);
  const [customTabletPrice, setCustomTabletPrice] = useState(false);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState(null);
  const [batchView, setBatchView] = useState(null);
  const [batches, setBatches] = useState(null);

  // Barcode scan, recognition & printing state
  const [scanOpen, setScanOpen] = useState(false);
  const [scanTarget, setScanTarget] = useState('register'); // 'register' | 'field'
  const [existingMatch, setExistingMatch] = useState(null);
  const [checkingBarcode, setCheckingBarcode] = useState(false);
  const [labelToPrint, setLabelToPrint] = useState(null);
  const [generatingBatchId, setGeneratingBatchId] = useState(null);

  const openForm = (m = null, prefillBarcode = '') => {
    setEditing(m || {});
    setErrors({});
    setExistingMatch(null);
    const defaultUps = m ? (m.allowLooseSale ? Math.max(1, Number(m.unitsPerStrip) || 10) : m.unitsPerStrip > 1 ? m.unitsPerStrip : 10) : 10;
    const stripVal = m ? (m.stripSellingPrice ?? m.mrp ?? '') : '';
    const autoTab = stripVal !== '' ? Math.round((Number(stripVal) / defaultUps) * 100) / 100 : '';
    const savedTab = m?.allowLooseSale ? m.tabletSellingPrice : undefined;
    setCustomTabletPrice(
      Boolean(m?.allowLooseSale && savedTab !== undefined && savedTab !== null && autoTab !== '' && Number(savedTab) !== autoTab)
    );
    setForm(
      m
        ? {
            ...EMPTY,
            ...m,
            category: m.category?._id || '',
            barcode: m.barcode || '',
            genericName: m.genericName || '',
            manufacturer: m.manufacturer || '',
            strength: m.strength || '',
            rack: m.rack || '',
            description: m.description || '',
            allowLooseSale: Boolean(m.allowLooseSale),
            baseUnit: m.baseUnit || (m.dosageForm === 'Capsule' ? 'Capsule' : 'Tablet'),
            unitsPerStrip: defaultUps,
            stripsPerBox: m.stripsPerBox || '',
            stripSellingPrice: stripVal,
            tabletSellingPrice:
              savedTab !== undefined && savedTab !== null
                ? savedTab
                : m.allowLooseSale
                ? autoTab
                : '',
          }
        : { ...EMPTY, barcode: prefillBarcode }
    );
  };

  useEffect(() => {
    const newBarcode = params.get('newBarcode');
    if (newBarcode && can('addMedicines')) {
      openForm(null, newBarcode);
      params.delete('newBarcode');
      setParams(params, { replace: true });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const checkBarcode = async (rawCode, { openIfUnknown = false, showMatchedToast = true } = {}) => {
    const code = String(rawCode ?? form.barcode ?? '').trim();
    if (!code) return null;
    setCheckingBarcode(true);
    try {
      const { data } = await api.get(`/medicines/barcode/${encodeURIComponent(code)}`);
      const res = data.data;
      if (res.found && res.medicine && res.medicine._id !== editing?._id) {
        setExistingMatch(res.medicine);
        setErrors((prev) => ({
          ...prev,
          barcode: `Already registered to ${res.medicine.name}${res.medicine.strength ? ` (${res.medicine.strength})` : ''}`,
        }));
        if (showMatchedToast) {
          toast.success(`Registered medicine found: ${res.medicine.name}`);
        }
        return res;
      }

      setExistingMatch(null);
      setErrors((prev) => {
        const cp = { ...prev };
        delete cp.barcode;
        return cp;
      });
      if (openIfUnknown && !editing) {
        openForm(null, code);
        toast('New barcode detected. Enter medicine details below.');
      } else {
        setForm((prev) => ({ ...prev, barcode: code }));
        if (showMatchedToast) toast.success(`Barcode ${code} is available`);
      }
      return res;
    } catch (e) {
      toast.error(errMsg(e));
      return null;
    } finally {
      setCheckingBarcode(false);
    }
  };

  const handleBarcodeScanned = async (scannedCode) => {
    setScanOpen(false);
    if (scanTarget === 'field') {
      setForm((prev) => ({ ...prev, barcode: scannedCode }));
      await checkBarcode(scannedCode, { openIfUnknown: false });
      return;
    }
    const res = await checkBarcode(scannedCode, { openIfUnknown: true });
    if (res?.found && res.medicine) {
      setExistingMatch(res.medicine);
    }
  };

  const save = async () => {
    const er = validate(form);
    if (existingMatch && existingMatch._id !== editing?._id) {
      er.barcode = `Duplicate barcode: already assigned to ${existingMatch.name}`;
    }
    setErrors(er);
    if (Object.keys(er).length) return;
    setSaving(true);
    try {
      const stripPriceNum = Number(form.mrp);
      const unitsNum = form.allowLooseSale ? Math.max(1, Math.floor(Number(form.unitsPerStrip) || 1)) : 1;
      const body = {
        ...form,
        barcode: form.barcode ? form.barcode.trim() : '',
        mrp: stripPriceNum,
        gstPercent: Number(form.gstPercent),
        reorderLevel: Number(form.reorderLevel),
        allowLooseSale: Boolean(form.allowLooseSale),
        baseUnit: form.allowLooseSale ? form.baseUnit || 'Tablet' : undefined,
        unitsPerStrip: unitsNum,
        stripsPerBox: form.allowLooseSale && form.stripsPerBox ? Number(form.stripsPerBox) : undefined,
        stripSellingPrice: form.allowLooseSale ? stripPriceNum : undefined,
        tabletSellingPrice: form.allowLooseSale ? Number(form.tabletSellingPrice) : undefined,
      };
      if (editing._id) await api.put(`/medicines/${editing._id}`, body);
      else await api.post('/medicines', body);
      toast.success(editing._id ? 'Medicine updated' : 'Medicine added');
      setEditing(null);
      setExistingMatch(null);
      meds.reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      const r = await api.delete(`/medicines/${toDelete._id}`);
      toast.success(r.data.message);
      setToDelete(null);
      meds.reload();
    } catch (e) {
      toast.error(errMsg(e));
      setToDelete(null);
    }
  };

  const showBatches = async (m) => {
    setBatchView(m);
    setBatches(null);
    try {
      setBatches((await api.get(`/stock/fefo/${m._id}`)).data.data);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const printBatchLabel = async (batch) => {
    let targetBatch = batch;
    if (!targetBatch.internalBarcode) {
      setGeneratingBatchId(batch._id);
      try {
        const { data } = await api.post(`/stock/batches/${batch._id}/barcode`);
        targetBatch = data.data;
        setBatches((prev) => (prev || []).map((b) => (b._id === batch._id ? { ...b, ...targetBatch } : b)));
        toast.success(`Generated batch barcode ${targetBatch.internalBarcode}`);
      } catch (e) {
        toast.error(errMsg(e));
        return;
      } finally {
        setGeneratingBatchId(null);
      }
    }
    setLabelToPrint({
      kind: 'batch',
      code: targetBatch.internalBarcode,
      medicineName: batchView?.name || 'Medicine',
      strength: batchView?.strength,
      batchNumber: targetBatch.batchNumber,
      expiryDate: targetBatch.expiryDate,
      hospitalName: user?.hospital?.name,
      batchRef: targetBatch._id,
      mrp: targetBatch.mrp ?? batchView?.mrp,
    });
  };

  const printMedicineLabel = (m) => {
    if (!m.barcode) return;
    setLabelToPrint({
      kind: 'medicine',
      code: m.barcode,
      medicineName: m.name,
      strength: m.strength,
      manufacturer: m.manufacturer,
      hospitalName: user?.hospital?.name,
      mrp: m.mrp,
    });
  };

  const rows = (meds.data || []).filter((m) => (!catFilter || m.category?._id === catFilter) && (!statusFilter || (statusFilter === 'inactive' ? !m.isActive : m.isActive && m.stockStatus === statusFilter)));

  const columns = [
    {
      key: 'name',
      header: 'Medicine',
      accessor: (m) => `${m.name} ${m.strength || ''} ${m.genericName || ''} ${m.barcode || ''}`,
      cell: (m) => (
        <div>
          <p className="font-semibold text-ink-900">
            {m.name} {m.strength && <span className="font-normal text-ink-500">{m.strength}</span>}
          </p>
          <p className="text-xs text-ink-500">
            {m.genericName || '-'} · {m.manufacturer || '-'}
          </p>
          {m.barcode && (
            <p className="mt-0.5 inline-flex items-center gap-1 rounded bg-ink-100 px-1.5 py-0.5 font-mono text-[10px] text-ink-700">
              <ScanLine className="h-3 w-3 text-ink-500" /> {m.barcode}
            </p>
          )}
        </div>
      ),
    },
    { key: 'category', header: 'Category', accessor: (m) => m.category?.name },
    { key: 'form', header: 'Form', accessor: (m) => `${m.dosageForm} / ${m.unit}` },
    {
      key: 'mrp',
      header: 'MRP',
      align: 'right',
      accessor: (m) => m.mrp,
      cell: (m) => (
        <div className="text-right">
          <span>{money(m.stripSellingPrice ?? m.mrp)}</span>
          {m.allowLooseSale && (
            <span className="block text-[10px] text-teal-700 font-medium">
              {money(m.tabletSellingPrice ?? (m.mrp / (m.unitsPerStrip || 1)))} / {(m.baseUnit || 'tablet').toLowerCase()} ({m.unitsPerStrip}/strip)
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'stock',
      header: 'Available Stock',
      align: 'right',
      accessor: (m) => m.stock?.sellable ?? m.stock?.available ?? 0,
      cell: (m) => {
        const avail = m.stock?.sellable ?? m.stock?.available ?? 0;
        const total = m.stock?.total;
        const res = m.stock?.reserved;
        const ups = Number(m.unitsPerStrip) || 1;
        return (
          <div className="text-right">
            <span className="font-bold text-ink-900">
              {avail}
              {m.allowLooseSale ? ` ${(m.baseUnit || 'tab').toLowerCase().slice(0, 3)}s` : ''}
            </span>
            {m.allowLooseSale && ups > 1 && avail > 0 && (
              <span className="block text-[10px] text-ink-500">
                ({Math.floor(avail / ups)} strip{Math.floor(avail / ups) === 1 ? '' : 's'}
                {avail % ups > 0 ? ` + ${avail % ups}` : ''})
              </span>
            )}
            {res > 0 && (
              <span className="block text-[10px] text-amber-600 font-medium">
                ({res} res / {total} total)
              </span>
            )}
          </div>
        );
      },
    },
    { key: 'status', header: 'Status', accessor: (m) => (m.isActive ? m.stockStatus : 'inactive'), cell: (m) => (m.isActive ? <StockBadge status={m.stockStatus} /> : <Badge>Inactive</Badge>) },
    { key: 'expiry', header: 'Next expiry', accessor: (m) => m.stock.nextExpiry || '', cell: (m) => fmtDate(m.stock.nextExpiry) },
    {
      key: 'actions',
      header: '',
      sortable: false,
      noExport: true,
      cell: (m) => (
        <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {m.barcode && (
            <button className="btn btn-ghost btn-sm" title="Print medicine barcode label" onClick={() => printMedicineLabel(m)}>
              <Printer className="h-4 w-4" />
            </button>
          )}
          <button className="btn btn-ghost btn-sm" title="View batches & batch barcodes" onClick={() => showBatches(m)}>
            <Layers className="h-4 w-4" />
          </button>
          {can('addMedicines') && (
            <button className="btn btn-ghost btn-sm" title="Edit" onClick={() => openForm(m)}>
              <Pencil className="h-4 w-4" />
            </button>
          )}
          {isAdmin && (
            <button className="btn btn-ghost btn-sm text-red-600" title="Delete" onClick={() => setToDelete(m)}>
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Medicines"
        subtitle="Your product catalogue. Stock is tracked batch-wise, so quantities here are the total of all sellable (non-expired) batches."
        actions={
          can('addMedicines') && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  setExistingMatch(null);
                  setScanTarget('register');
                  setScanOpen(true);
                }}
              >
                <ScanLine className="h-4 w-4" /> Scan Barcode
              </button>
              <button type="button" className="btn btn-primary" onClick={() => openForm()}>
                <Plus className="h-4 w-4" /> Add medicine
              </button>
            </div>
          )
        }
      />

      {existingMatch && !editing && (
        <div className="mb-4">
          <Note tone="teal">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <b>Medicine already registered:</b> {existingMatch.name} {existingMatch.strength || ''} · Barcode{' '}
                <code className="font-mono font-bold">{existingMatch.barcode}</code> · Sellable stock:{' '}
                <b>{existingMatch.stock?.sellable ?? 0} {existingMatch.unit}(s)</b>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-outline btn-sm bg-white" onClick={() => showBatches(existingMatch)}>
                  View Batches
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => openForm(existingMatch)}>
                  Edit Medicine
                </button>
                <button type="button" className="btn btn-teal btn-sm" onClick={() => navigate('/stock')}>
                  Stock In
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setExistingMatch(null)}>
                  Dismiss
                </button>
              </div>
            </div>
          </Note>
        </div>
      )}

      <DataTable
        columns={columns}
        rows={rows}
        loading={meds.loading}
        exportName="medicines"
        initialSearch={params.get('search') || ''}
        searchPlaceholder="Search name, generic, barcode…"
        emptyTitle="No medicines yet"
        emptyText="Add your first medicine or scan a product barcode to start tracking stock."
        emptyAction={
          can('addMedicines') && (
            <button className="btn btn-primary btn-sm" onClick={() => openForm()}>
              Add medicine
            </button>
          )
        }
        toolbar={
          <>
            <select className="input !w-auto" value={catFilter} onChange={(e) => setCatFilter(e.target.value)} aria-label="Filter by category">
              <option value="">All categories</option>
              {cats.data?.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select className="input !w-auto" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status">
              <option value="">All statuses</option>
              <option value="ok">In stock</option>
              <option value="low">Low stock</option>
              <option value="out">Out of stock</option>
              <option value="inactive">Inactive</option>
            </select>
          </>
        }
      />

      <Modal
        open={!!editing}
        onClose={() => {
          setEditing(null);
          setExistingMatch(null);
        }}
        size="lg"
        title={editing?._id ? 'Edit medicine' : 'Add medicine'}
        subtitle="Scan or enter a manufacturer barcode to check duplicates. Batch stock is added separately via Stock In."
        footer={
          <>
            <button
              className="btn btn-outline"
              onClick={() => {
                setEditing(null);
                setExistingMatch(null);
              }}
            >
              Cancel
            </button>
            <button className="btn btn-primary" onClick={save} disabled={saving}>
              {saving && <Spinner className="h-4 w-4 text-white" />}Save medicine
            </button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {/* Barcode Registration & Duplicate Check Bar */}
          <div className="sm:col-span-2 rounded-xl border border-ink-200 bg-ink-50/60 p-3.5 space-y-2">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[200px] flex-1">
                <Input
                  label="Manufacturer / Product Barcode"
                  value={form.barcode}
                  error={errors.barcode}
                  onChange={(e) => {
                    const val = e.target.value;
                    setForm((prev) => ({ ...prev, barcode: val }));
                    if (existingMatch) setExistingMatch(null);
                    if (errors.barcode) setErrors((prev) => { const cp = { ...prev }; delete cp.barcode; return cp; });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && form.barcode.trim()) {
                      e.preventDefault();
                      checkBarcode(form.barcode, { openIfUnknown: false });
                    }
                  }}
                  placeholder="Scan with USB scanner or enter product barcode"
                  maxLength={50}
                />
              </div>
              <button
                type="button"
                className="btn btn-outline"
                disabled={checkingBarcode || !form.barcode.trim()}
                onClick={() => checkBarcode(form.barcode, { openIfUnknown: false })}
              >
                {checkingBarcode ? <Spinner className="h-4 w-4" /> : <Search className="h-4 w-4" />} Check
              </button>
              <button
                type="button"
                className="btn btn-teal"
                onClick={() => {
                  setScanTarget('field');
                  setScanOpen(true);
                }}
              >
                <ScanLine className="h-4 w-4" /> Scan Barcode
              </button>
            </div>
            {existingMatch && existingMatch._id !== editing?._id && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <span>
                  Barcode already matches <b>{existingMatch.name}</b> ({existingMatch.strength || 'Standard'}).
                </span>
                <button
                  type="button"
                  className="font-bold text-brand-700 hover:underline"
                  onClick={() => openForm(existingMatch)}
                >
                  Open Existing Medicine
                </button>
              </div>
            )}
          </div>

          <Input label="Medicine name *" value={form.name} error={errors.name} onChange={set('name')} placeholder="e.g. Paracetamol" maxLength={100} />
          <Input label="Generic name" value={form.genericName} onChange={set('genericName')} placeholder="e.g. Acetaminophen" maxLength={100} />
          <SearchableSelect
            label="Category *"
            value={form.category}
            error={errors.category}
            options={(cats.data || []).map((c) => ({ value: c._id, label: c.name }))}
            onChange={(val) => {
              setForm((prev) => ({ ...prev, category: val }));
              if (val) setErrors((prev) => { const n = { ...prev }; delete n.category; return n; });
            }}
            placeholder="Search or select category..."
          />
          <Input label="Manufacturer" value={form.manufacturer} onChange={set('manufacturer')} placeholder="e.g. Cipla / Sun Pharma" maxLength={100} />
          <SearchableSelect
            label="Dosage form"
            value={form.dosageForm}
            options={FORMS}
            onChange={(val) =>
              setForm((prev) => ({
                ...prev,
                dosageForm: val,
                baseUnit: val === 'Capsule' ? 'Capsule' : 'Tablet',
                allowLooseSale: ['Tablet', 'Capsule'].includes(val) ? prev.allowLooseSale : false,
              }))
            }
          />
          <Input label="Strength" value={form.strength} onChange={set('strength')} placeholder="e.g. 500 mg" maxLength={50} />
          <SearchableSelect
            label="Selling unit"
            value={form.unit}
            options={UNITS}
            onChange={(val) => setForm((prev) => ({ ...prev, unit: val }))}
          />
          <Input
            label={form.allowLooseSale ? 'Selling price per strip (₹) *' : 'MRP per unit (₹) *'}
            value={form.mrp}
            error={errors.mrp}
            onKeyDown={handleDecimalKeyDown}
            onChange={(e) => {
              const val = e.target.value;
              setForm((prev) => {
                const next = { ...prev, mrp: val, stripSellingPrice: val };
                if (prev.allowLooseSale && !customTabletPrice) {
                  const ups = Math.max(1, Math.floor(Number(prev.unitsPerStrip) || 1));
                  const numVal = Number(val);
                  if (!Number.isNaN(numVal) && val !== '') {
                    next.tabletSellingPrice = String(Math.round((numVal / ups) * 100) / 100);
                  }
                }
                return next;
              });
            }}
            hint="GST is included in MRP"
            placeholder="e.g. 50.00"
          />

          {/* Packaging & Loose Tablet Sale Configuration */}
          {(['Tablet', 'Capsule'].includes(form.dosageForm) || form.allowLooseSale) && (
            <div className="sm:col-span-2 rounded-xl border border-teal-200 bg-teal-50/40 p-4 space-y-3">
              <Checkbox
                label="Allow loose tablet/capsule billing (partial strip sales)"
                checked={!!form.allowLooseSale}
                onChange={(e) => {
                  const checked = e.target.checked;
                  if (checked) setCustomTabletPrice(false);
                  setForm((prev) => {
                    const ups = Math.max(1, Math.floor(Number(prev.unitsPerStrip) > 1 ? Number(prev.unitsPerStrip) : 10));
                    const stripP = Number(prev.mrp) || 0;
                    const computedTab = stripP > 0 ? String(Math.round((stripP / ups) * 100) / 100) : prev.tabletSellingPrice;
                    return {
                      ...prev,
                      allowLooseSale: checked,
                      unit: checked ? 'strip' : prev.unit,
                      baseUnit: prev.dosageForm === 'Capsule' ? 'Capsule' : 'Tablet',
                      unitsPerStrip: ups,
                      tabletSellingPrice: checked ? computedTab : prev.tabletSellingPrice,
                    };
                  });
                }}
              />

              {form.allowLooseSale && (
                <>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <SearchableSelect
                      label="Base unit *"
                      value={form.baseUnit}
                      options={BASE_UNITS}
                      onChange={(val) => setForm((prev) => ({ ...prev, baseUnit: val }))}
                    />
                    <Input
                      label={`Units per strip *`}
                      value={form.unitsPerStrip}
                      error={errors.unitsPerStrip}
                      onKeyDown={handleNumericKeyDown}
                      onChange={(e) => {
                        const val = e.target.value;
                        setForm((prev) => {
                          const next = { ...prev, unitsPerStrip: val };
                          const ups = Math.floor(Number(val));
                          const stripP = Number(prev.mrp);
                          if (!customTabletPrice && ups >= 1 && !Number.isNaN(stripP) && prev.mrp !== '') {
                            next.tabletSellingPrice = String(Math.round((stripP / ups) * 100) / 100);
                          }
                          return next;
                        });
                      }}
                      placeholder="e.g. 10"
                    />
                    <Input
                      label="Strips per box (opt)"
                      value={form.stripsPerBox}
                      error={errors.stripsPerBox}
                      onKeyDown={handleNumericKeyDown}
                      onChange={set('stripsPerBox')}
                      placeholder="e.g. 10"
                    />
                    <Input
                      label={`Price per ${form.baseUnit.toLowerCase()} (₹) *`}
                      value={form.tabletSellingPrice}
                      error={errors.tabletSellingPrice}
                      onKeyDown={handleDecimalKeyDown}
                      onChange={(e) => {
                        setCustomTabletPrice(true);
                        setForm({ ...form, tabletSellingPrice: e.target.value });
                      }}
                      placeholder="e.g. 5.00"
                    />
                  </div>
                  <p className="text-xs text-teal-900">
                    Inventory is tracked consistently in individual <b>{form.baseUnit.toLowerCase()}s</b> (e.g., 1 strip = {form.unitsPerStrip || 1} {form.baseUnit.toLowerCase()}s). Selling 5 {form.baseUnit.toLowerCase()}s deducts 5; selling 2 strips deducts {2 * (Number(form.unitsPerStrip) || 1)}.
                  </p>
                  {editing?._id && !editing.allowLooseSale && (editing.stock?.total || 0) > 0 && (
                    <Note tone="amber">
                      Existing batches currently have <b>{editing.stock.total}</b> unit(s). Verify batch quantities represent individual {form.baseUnit.toLowerCase()}s before enabling loose billing.
                    </Note>
                  )}
                </>
              )}
            </div>
          )}
          <Input
            label="GST %"
            value={form.gstPercent}
            error={errors.gstPercent}
            onKeyDown={handleDecimalKeyDown}
            onChange={set('gstPercent')}
            placeholder="e.g. 12"
          />
          <Input
            label="Reorder level *"
            value={form.reorderLevel}
            error={errors.reorderLevel}
            onKeyDown={handleNumericKeyDown}
            onChange={set('reorderLevel')}
            hint="Alert when sellable stock falls to this number"
            placeholder="e.g. 20"
          />
          <Input label="Rack / location" value={form.rack} onChange={set('rack')} placeholder="e.g. R2-B" maxLength={30} />
          <Textarea className="sm:col-span-2" label="Notes" value={form.description} onChange={set('description')} maxLength={500} />
          <div className="sm:col-span-2"><Checkbox label="Prescription required" checked={form.prescriptionRequired} onChange={set('prescriptionRequired')} /></div>
        </div>
      </Modal>

      <BarcodeScannerModal
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onScan={handleBarcodeScanned}
        title="Scan Medicine Barcode"
        subtitle="Scan an existing product barcode to auto-identify it, or register a new medicine."
      />

      <BarcodeLabelModal label={labelToPrint} onClose={() => setLabelToPrint(null)} />

      <ConfirmDialog
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        onConfirm={remove}
        danger
        title="Remove medicine?"
        confirmText="Remove"
        message={`“${toDelete?.name}” will be deleted. If it has stock history it will be deactivated instead so old bills stay correct.`}
      />

      <Modal
        open={!!batchView}
        onClose={() => setBatchView(null)}
        size="lg"
        title={`${batchView?.name || ''} · Batch Inventory & Barcodes`}
        subtitle="Every batch listed separately with its internal Code 128 barcode, total, reserved, and available quantities (FEFO order)."
      >
        {!batches ? (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        ) : batches.length === 0 ? (
          <p className="py-6 text-center text-sm text-ink-500">No sellable batches. Add stock from the Stock In page.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-sm">
              <thead>
                <tr>
                  <th className="th">Batch Number &amp; Internal Barcode</th>
                  <th className="th">Expiry Date</th>
                  <th className="th text-right">Total Qty</th>
                  <th className="th text-right">Reserved</th>
                  <th className="th text-right">Available Qty</th>
                  <th className="th text-center">Stock Status</th>
                  <th className="th text-right">Label</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => {
                  const total = Number(b.quantity) || 0;
                  const res = Number(b.reservedQuantity) || 0;
                  const avail =
                    b.availableQuantity !== undefined ? Number(b.availableQuantity) : Math.max(0, total - res);
                  return (
                    <tr key={b._id}>
                      <td className="td">
                        <span className="font-mono font-semibold text-ink-900">{b.batchNumber}</span>
                        {b.internalBarcode && (
                          <span className="mt-0.5 block font-mono text-[11px] text-brand-700">{b.internalBarcode}</span>
                        )}
                      </td>
                      <td className="td">
                        {fmtDate(b.expiryDate)}
                        <br />
                        <span className="text-xs text-ink-500">{expiryText(b.daysLeft, b.status)}</span>
                      </td>
                      <td className="td text-right text-ink-700 font-medium">{total}</td>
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
                        <span className={`font-bold text-sm ${avail > 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                          {avail}
                        </span>
                      </td>
                      <td className="td text-center">
                        <div className="flex flex-wrap items-center justify-center gap-1">
                          {b.sellFirst && <Badge tone="teal">Sell first</Badge>}
                          {total <= 0 ? (
                            <Badge tone="gray">Depleted</Badge>
                          ) : avail <= 0 ? (
                            <Badge tone="amber">Reserved</Badge>
                          ) : (
                            <Badge tone="green">Available</Badge>
                          )}
                          <ExpiryBadge status={b.status} />
                        </div>
                      </td>
                      <td className="td text-right">
                        <button
                          type="button"
                          className="btn btn-outline btn-sm inline-flex items-center gap-1 text-xs"
                          disabled={generatingBatchId === b._id}
                          onClick={() => printBatchLabel(b)}
                        >
                          {generatingBatchId === b._id ? <Spinner className="h-3.5 w-3.5" /> : <Printer className="h-3.5 w-3.5" />}
                          {b.internalBarcode ? 'Print' : 'Generate & Print'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </>
  );
}
