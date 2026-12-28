import PurchaseOrder from '../models/PurchaseOrder.js';
import Medicine from '../models/Medicine.js';
import Supplier from '../models/Supplier.js';
import Batch from '../models/Batch.js';
import Hospital from '../models/Hospital.js';
import Notification from '../models/Notification.js';
import { AppError, asyncHandler, ok, round2 } from '../utils/helpers.js';
import { formatNumber, nextSequence, recordMovements, scanAlerts } from '../utils/inventory.js';
import { audit } from '../utils/audit.js';
import { sendProcurementEmail } from '../services/emailService.js';
import { generateUniqueBatchBarcode } from '../utils/barcode.js';
import { getPackagingConfig, isLooseSaleEnabled } from '../utils/packaging.js';

const populate = (q) => q.populate('supplier', 'name phone leadTimeDays').populate('items.medicine', 'name unit strength mrp allowLooseSale baseUnit unitsPerStrip stripSellingPrice tabletSellingPrice').populate('createdBy', 'name');

async function cleanItems(items) {
  if (!Array.isArray(items) || !items.length) throw new AppError('Add at least one medicine to the order', 400);
  const seen = new Set();
  const out = [];
  for (const it of items) {
    const quantity = Number(it.quantity);
    const unitPrice = Number(it.unitPrice);
    if (!it.medicine || !Number.isInteger(quantity) || quantity < 1) throw new AppError('Each order line needs a medicine and a whole-number quantity', 400);
    if (Number.isNaN(unitPrice) || unitPrice < 0) throw new AppError('Unit price must be a valid number', 400);
    if (seen.has(String(it.medicine))) throw new AppError('The same medicine is added twice. Combine the quantities.', 400);
    seen.add(String(it.medicine));
    if (!(await Medicine.exists({ _id: it.medicine }))) throw new AppError('Medicine not found', 404);
    out.push({ medicine: it.medicine, quantity, unitPrice });
  }
  return out;
}
const total = (items) => round2(items.reduce((s, i) => s + i.quantity * i.unitPrice, 0));

export const listOrders = asyncHandler(async (req, res) => {
  const filter = req.query.status ? { status: req.query.status } : {};
  ok(res, await populate(PurchaseOrder.find(filter).sort({ createdAt: -1 })).lean());
});

export const getOrder = asyncHandler(async (req, res) => {
  const po = await populate(PurchaseOrder.findById(req.params.id)).lean();
  if (!po) throw new AppError('Purchase order not found', 404);
  ok(res, po);
});

export const createOrder = asyncHandler(async (req, res) => {
  const { supplier, expectedDate, notes, status } = req.body;
  if (!(await Supplier.exists({ _id: supplier }))) throw new AppError('Supplier not found', 404);
  const items = await cleanItems(req.body.items);
  const po = await PurchaseOrder.create({
    poNumber: formatNumber('PO', await nextSequence('po')), supplier, items, totalAmount: total(items), expectedDate: expectedDate || undefined, notes,
    status: status === 'ordered' ? 'ordered' : 'draft', createdBy: req.user._id,
  });
  audit(req, 'po.create', { entity: 'PurchaseOrder', id: po._id, summary: `Purchase order ${po.poNumber} created (${po.status})` });
  if (po.status === 'ordered') {
    (async () => {
      try {
        const [sup, hosp, fullPo] = await Promise.all([
          Supplier.findById(po.supplier).lean(),
          Hospital.findById(req.hospitalId).lean(),
          populate(PurchaseOrder.findById(po._id)).lean(),
        ]);
        sendProcurementEmail({ type: 'supplier_po', po: fullPo || po, supplier: sup, hospital: hosp, actionUser: req.user.name });
      } catch (err) {
        console.error('Procurement email error:', err.message);
      }
    })();
  }
  ok(res, po, `Purchase order ${po.poNumber} created`, 201);
});

// Only drafts can be edited
export const updateOrder = asyncHandler(async (req, res) => {
  const po = await PurchaseOrder.findById(req.params.id);
  if (!po) throw new AppError('Purchase order not found', 404);
  if (po.status !== 'draft') throw new AppError('Only draft orders can be edited', 400);
  if (req.body.supplier) po.supplier = req.body.supplier;
  if (req.body.items) { po.items = await cleanItems(req.body.items); po.totalAmount = total(po.items); }
  if (req.body.expectedDate !== undefined) po.expectedDate = req.body.expectedDate || undefined;
  if (req.body.notes !== undefined) po.notes = req.body.notes;
  await po.save();
  ok(res, po, 'Purchase order updated');
});

export const changeStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  const po = await PurchaseOrder.findById(req.params.id);
  if (!po) throw new AppError('Purchase order not found', 404);
  const allowed = { draft: ['ordered', 'cancelled'], ordered: ['cancelled'] };
  if (!allowed[po.status]?.includes(status)) throw new AppError(`A ${po.status} order cannot be changed to ${status}`, 400);
  po.status = status;
  await po.save();
  audit(req, 'po.status', { entity: 'PurchaseOrder', id: po._id, summary: `${po.poNumber} marked ${status}` });
  if (status === 'ordered') {
    (async () => {
      try {
        const [sup, hosp, fullPo] = await Promise.all([
          Supplier.findById(po.supplier).lean(),
          Hospital.findById(req.hospitalId).lean(),
          populate(PurchaseOrder.findById(po._id)).lean(),
        ]);
        sendProcurementEmail({ type: 'supplier_po', po: fullPo || po, supplier: sup, hospital: hosp, actionUser: req.user.name });
      } catch (err) {
        console.error('Procurement email error:', err.message);
      }
    })();
  }
  ok(res, po, status === 'ordered' ? 'Order placed with supplier' : 'Order cancelled');
});

export const deleteOrder = asyncHandler(async (req, res) => {
  const po = await PurchaseOrder.findById(req.params.id);
  if (!po) throw new AppError('Purchase order not found', 404);
  if (po.status !== 'draft') throw new AppError('Only draft orders can be deleted. Cancel the order instead.', 400);
  await po.deleteOne();
  ok(res, null, 'Draft deleted');
});

// POST /api/purchase-orders/:id/receive  body: { items: [{ itemId, receivedQuantity, batchNumber, expiryDate, mrp }] }
// Creates (or tops up) a batch for every line and records a purchase_in movement.
export const receiveOrder = asyncHandler(async (req, res) => {
  const po = await PurchaseOrder.findById(req.params.id);
  if (!po) throw new AppError('Purchase order not found', 404);
  if (po.status !== 'ordered') throw new AppError('Only orders with status "ordered" can be received', 400);

  // ---- validate everything BEFORE touching stock ----
  const input = new Map((req.body.items || []).map((i) => [String(i.itemId), i]));
  const plan = [];
  for (const item of po.items) {
    const i = input.get(String(item._id)) || {};
    const qty = i.receivedQuantity === undefined || i.receivedQuantity === '' ? item.quantity : Number(i.receivedQuantity);
    if (!Number.isInteger(qty) || qty < 0) throw new AppError('Received quantity must be a whole number (0 to skip a line)', 400);
    if (qty === 0) continue;
    const code = String(i.batchNumber || '').trim().toUpperCase();
    if (!code) throw new AppError('Enter a batch number for every received medicine', 400);
    const expiry = new Date(i.expiryDate);
    if (!i.expiryDate || Number.isNaN(expiry.getTime())) throw new AppError('Enter an expiry date for every received medicine', 400);
    if (expiry <= new Date()) throw new AppError('You cannot receive medicines that are already expired', 400);
    const med = await Medicine.findById(item.medicine);
    const entryUnit = i.entryUnit === 'strip' ? 'strip' : 'unit';
    const pkg = getPackagingConfig(med);
    if (entryUnit === 'strip' && !isLooseSaleEnabled(med)) {
      throw new AppError(`${med.name} is not configured for loose strip-to-tablet conversion`, 400);
    }
    const baseQty = entryUnit === 'strip' ? qty * pkg.unitsPerStrip : qty;
    const rawMrp = Number(i.mrp) || med.mrp;
    const unitPurchasePrice = entryUnit === 'strip' ? round2(item.unitPrice / pkg.unitsPerStrip) : item.unitPrice;
    const unitMrp = entryUnit === 'strip' ? round2(rawMrp / pkg.unitsPerStrip) : rawMrp;

    const existing = await Batch.findOne({ medicine: item.medicine, batchNumber: code });
    if (existing && existing.expiryDate.toISOString().slice(0, 10) !== expiry.toISOString().slice(0, 10))
      throw new AppError(`Batch ${code} of ${med.name} already exists with a different expiry date`, 400);
    plan.push({ item, qty: baseQty, code, expiry, med, existing, mrp: unitMrp, purchasePrice: unitPurchasePrice });
  }
  if (!plan.length) throw new AppError('Nothing to receive', 400);

  // ---- lock: flips ordered -> receiving atomically, so two clicks cannot receive twice ----
  const locked = await PurchaseOrder.findOneAndUpdate({ _id: po._id, status: 'ordered' }, { status: 'receiving' });
  if (!locked) throw new AppError('This order is already being received', 409);

  const undo = [];
  try {
    const hospForCode = req.hospitalId ? await Hospital.findById(req.hospitalId).select('code').lean() : null;
    const movements = [];
    for (const p of plan) {
      let batch;
      if (p.existing) {
        const upd = { $inc: { quantity: p.qty, initialQuantity: p.qty } };
        if (!p.existing.internalBarcode) {
          upd.$set = {
            internalBarcode: await generateUniqueBatchBarcode({
              hospitalId: req.hospitalId,
              hospitalCode: hospForCode?.code,
              batchNumber: p.code,
            }),
            barcodeGeneratedAt: new Date(),
          };
        }
        batch = await Batch.findByIdAndUpdate(p.existing._id, upd, { new: true });
        undo.push(() => Batch.updateOne({ _id: batch._id }, { $inc: { quantity: -p.qty, initialQuantity: -p.qty } }));
      } else {
        const internalBarcode = await generateUniqueBatchBarcode({
          hospitalId: req.hospitalId,
          hospitalCode: hospForCode?.code,
          batchNumber: p.code,
        });
        batch = await Batch.create({ medicine: p.item.medicine, batchNumber: p.code, internalBarcode, barcodeGeneratedAt: new Date(), expiryDate: p.expiry, purchasePrice: p.purchasePrice, mrp: p.mrp, quantity: p.qty, initialQuantity: p.qty, supplier: po.supplier, purchaseOrder: po._id });
        undo.push(() => Batch.deleteOne({ _id: batch._id }));
      }
      movements.push({ medicine: p.item.medicine, batch: batch._id, batchNumber: batch.batchNumber, type: 'purchase_in', direction: 'in', quantity: p.qty, balanceAfter: batch.quantity, reference: { model: 'PurchaseOrder', id: po._id, number: po.poNumber }, performedBy: req.user._id });
      p.item.receivedQuantity = p.qty;
      p.item.batchNumber = p.code;
      p.item.expiryDate = p.expiry;
    }
    await recordMovements(movements);
    po.status = 'received';
    po.receivedAt = new Date();
    po.receivedBy = req.user._id;
    await po.save();
    audit(req, 'po.receive', { entity: 'PurchaseOrder', id: po._id, summary: `${po.poNumber} received, ${plan.length} line(s) stocked in` });
    await Notification.create({ audience: ['hospital_admin', 'pharmacist'], type: 'po_received', severity: 'info', title: `${po.poNumber} received`, message: `${plan.length} medicine line(s) added to stock.` });
    (async () => {
      try {
        const [sup, hosp, fullPo] = await Promise.all([
          Supplier.findById(po.supplier).lean(),
          Hospital.findById(req.hospitalId).lean(),
          populate(PurchaseOrder.findById(po._id)).lean(),
        ]);
        sendProcurementEmail({ type: 'goods_received', po: fullPo || po, supplier: sup, hospital: hosp, actionUser: req.user.name });
      } catch (err) {
        console.error('Procurement delivery email error:', err.message);
      }
    })();
    scanAlerts();
    ok(res, po, `${po.poNumber} received and stock updated`);
  } catch (err) {
    for (const u of undo.reverse()) await u();
    await PurchaseOrder.updateOne({ _id: po._id }, { status: 'ordered' });
    throw err;
  }
});
