import { useMemo } from 'react';
import { encodeCode128B } from '../utils/barcode';

export default function BarcodeSvg({ value, height = 46, showText = true, className = '' }) {
  const encoded = useMemo(() => encodeCode128B(value), [value]);

  if (!encoded) {
    return <span className="text-xs text-ink-400 italic">No barcode</span>;
  }

  const textHeight = showText ? 14 : 0;
  const viewHeight = height + textHeight;

  return (
    <div className={`inline-flex flex-col items-center bg-white ${className}`}>
      <svg
        viewBox={`0 0 ${encoded.totalWidth} ${viewHeight}`}
        className="w-full max-w-[260px] h-auto"
        role="img"
        aria-label={`Code 128 barcode for ${encoded.text}`}
      >
        <rect x="0" y="0" width={encoded.totalWidth} height={viewHeight} fill="#ffffff" />
        {encoded.bars.map((bar, idx) => (
          <rect
            key={idx}
            x={bar.x}
            y={2}
            width={bar.width}
            height={height - 2}
            fill="#0f172a"
          />
        ))}
        {showText && (
          <text
            x={encoded.totalWidth / 2}
            y={height + 11}
            textAnchor="middle"
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            fontSize="10"
            fontWeight="700"
            fill="#0f172a"
          >
            {encoded.text}
          </text>
        )}
      </svg>
    </div>
  );
}
