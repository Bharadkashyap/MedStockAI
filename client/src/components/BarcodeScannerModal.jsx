import { useEffect, useRef, useState } from 'react';
import { Camera, ScanLine, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import Modal from './Modal';

const DETECTOR_FORMATS = ['code_128', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_39', 'qr_code'];

/**
 * Reusable Barcode Scanner Modal for USB/Bluetooth scanners, Camera (BarcodeDetector API), or Manual entry.
 */
export default function BarcodeScannerModal({
  open,
  onClose,
  onScan,
  title = 'Scan Barcode',
  subtitle = 'Use a USB/Bluetooth barcode scanner, camera, or type the barcode manually.',
  placeholder = 'Scan or enter barcode, then press Enter…',
}) {
  const [code, setCode] = useState('');
  const [camera, setCamera] = useState(false);
  const inputRef = useRef(null);
  const videoRef = useRef(null);
  const supported = typeof window !== 'undefined' && 'BarcodeDetector' in window;

  useEffect(() => {
    if (open) {
      setCode('');
      setTimeout(() => inputRef.current?.focus(), 80);
    } else {
      setCamera(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !camera) return undefined;
    let stream;
    let stop = false;

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();

        let detector;
        try {
          detector = new window.BarcodeDetector({ formats: DETECTOR_FORMATS });
        } catch {
          detector = new window.BarcodeDetector();
        }

        const tick = async () => {
          if (stop || !videoRef.current) return;
          try {
            const found = await detector.detect(videoRef.current);
            if (found?.[0]?.rawValue) {
              const scanned = String(found[0].rawValue).trim();
              if (scanned) {
                setCamera(false);
                onScan(scanned);
                return;
              }
            }
          } catch {
            /* keep scanning */
          }
          setTimeout(tick, 280);
        };
        tick();
      } catch {
        toast.error('Camera unavailable. Use USB/Bluetooth scanner or type the barcode manually.');
        setCamera(false);
      }
    })();

    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open, camera, onScan]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const cleaned = code.trim();
    if (!cleaned) return;
    onScan(cleaned);
  };

  return (
    <Modal open={open} onClose={onClose} size="md" title={title} subtitle={subtitle}>
      <div className="space-y-4">
        <form onSubmit={handleSubmit} className="flex flex-wrap gap-2">
          <div className="relative min-w-[200px] flex-1">
            <ScanLine className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input
              ref={inputRef}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={placeholder}
              autoComplete="off"
              className="input pl-9"
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={!code.trim()}>
            <Search className="h-4 w-4" /> Use Barcode
          </button>
          {supported && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setCamera((c) => !c)}
            >
              <Camera className="h-4 w-4" /> {camera ? 'Stop Camera' : 'Camera'}
            </button>
          )}
        </form>

        {camera && (
          <div className="overflow-hidden rounded-xl border border-ink-200 bg-black">
            <video ref={videoRef} className="max-h-64 w-full object-cover" muted playsInline />
          </div>
        )}

        <p className="text-xs text-ink-500">
          {supported
            ? 'USB / Bluetooth scanners act like a keyboard and auto-submit on scan, or click Camera to scan visually.'
            : 'Camera barcode detection is unavailable in this browser. USB / Bluetooth scanners work automatically in the input box above.'}
        </p>
      </div>
    </Modal>
  );
}
