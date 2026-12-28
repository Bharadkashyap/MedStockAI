import { useState } from 'react';
import { Printer, Copy } from 'lucide-react';
import toast from 'react-hot-toast';
import Modal from './Modal';
import BarcodeSvg from './BarcodeSvg';
import { fmtDate, money } from '../utils/format';

/**
 * Prints Code 128 labels for either a Batch (internalBarcode) or a Medicine (manufacturer barcode).
 * label = {
 *   kind: 'batch' | 'medicine',
 *   code: string,
 *   medicineName: string,
 *   strength?: string,
 *   manufacturer?: string,
 *   batchNumber?: string,
 *   expiryDate?: string | Date,
 *   hospitalName?: string,
 *   batchRef?: string,
 *   mrp?: number,
 * }
 */
export default function BarcodeLabelModal({ label, onClose }) {
  const [copies, setCopies] = useState(4);

  if (!label) return null;

  const copyCode = () => {
    navigator.clipboard.writeText(label.code);
    toast.success('Barcode copied');
  };

  const count = Math.min(24, Math.max(1, Number(copies) || 1));

  return (
    <Modal
      open={!!label}
      onClose={onClose}
      size="lg"
      title={label.kind === 'batch' ? 'Print Batch Barcode Labels (Code 128)' : 'Print Medicine Barcode Labels (Code 128)'}
      subtitle={`Barcode value: ${label.code}`}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={copyCode}>
            <Copy className="h-4 w-4" /> Copy code
          </button>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Close
          </button>
          <button type="button" className="btn btn-primary" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Print labels ({count})
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink-100 bg-ink-50/60 p-3 text-xs">
          <div className="space-y-0.5">
            <p className="font-semibold text-ink-800">
              {label.kind === 'batch' ? 'Internal Batch Barcode Label' : 'Product Barcode Label'}
            </p>
            <p className="text-ink-500">
              Formatted in <b>Code 128</b> for USB, Bluetooth, and camera pharmacy scanners.
            </p>
          </div>
          <label className="flex items-center gap-2 font-semibold text-ink-700">
            <span>Copies:</span>
            <input
              type="number"
              min="1"
              max="24"
              value={copies}
              onChange={(e) => setCopies(e.target.value)}
              className="input !w-20 py-1 text-center text-xs"
            />
          </label>
        </div>

        <div id="barcode-print-area" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {Array.from({ length: count }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-ink-200 bg-white p-3.5 text-center shadow-sm break-inside-avoid"
            >
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-ink-500 border-b border-ink-100 pb-1 mb-2">
                <span className="truncate max-w-[65%]">{label.hospitalName || 'MedStock AI Pharmacy'}</span>
                {label.mrp !== undefined && <span>MRP {money(label.mrp)}</span>}
              </div>

              <p className="text-xs font-extrabold text-ink-900 truncate">
                {label.medicineName} {label.strength || ''}
              </p>

              {label.kind === 'batch' ? (
                <p className="text-[11px] text-ink-600 mt-0.5">
                  Batch: <b className="font-mono">{label.batchNumber}</b> · Exp: <b>{fmtDate(label.expiryDate)}</b>
                </p>
              ) : (
                <p className="text-[11px] text-ink-500 mt-0.5 truncate">
                  {label.manufacturer || 'Standard Product Barcode'}
                </p>
              )}

              <div className="my-2 flex justify-center">
                <BarcodeSvg value={label.code} height={42} />
              </div>

              {label.batchRef && (
                <p className="font-mono text-[9px] text-ink-400">Ref: {String(label.batchRef).slice(-8).toUpperCase()}</p>
              )}
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}
