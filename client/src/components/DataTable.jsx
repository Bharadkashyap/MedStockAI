import { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Search, Download } from 'lucide-react';
import { EmptyState, Spinner } from './ui';
import { downloadCsv } from '../utils/csv';

// columns: [{ key, header, accessor?: row => value (used for search / sort / CSV), cell?: row => node, align, sortable }]
export default function DataTable({ columns, rows, loading, pageSize = 10, searchPlaceholder = 'Search…', initialSearch = '', toolbar, emptyTitle = 'Nothing here yet', emptyText, emptyAction, exportName, onRowClick, initialSort, embedded = false, minWidth = 'min-w-[640px]' }) {
  const [q, setQ] = useState(initialSearch);
  const [sort, setSort] = useState(initialSort || null); // { key, dir }
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(pageSize);

  const acc = (c, r) => (c.accessor ? c.accessor(r) : r[c.key]);
  useEffect(() => setQ(initialSearch), [initialSearch]);
  useEffect(() => setPage(1), [q, rows, size]);

  const view = useMemo(() => {
    let out = rows || [];
    const term = q.trim().toLowerCase();
    if (term) out = out.filter((r) => columns.some((c) => String(acc(c, r) ?? '').toLowerCase().includes(term)));
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      if (col) {
        out = [...out].sort((a, b) => {
          let x = acc(col, a), y = acc(col, b);
          if (x === null || x === undefined) x = '';
          if (y === null || y === undefined) y = '';
          const cmp = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
          return sort.dir === 'asc' ? cmp : -cmp;
        });
      }
    }
    return out;
  }, [rows, q, sort, columns]); // eslint-disable-line

  const pages = Math.max(1, Math.ceil(view.length / size));
  const current = Math.min(page, pages);
  const slice = view.slice((current - 1) * size, current * size);

  const toggleSort = (c) => {
    if (c.sortable === false) return;
    setSort((s) => (s?.key === c.key ? (s.dir === 'asc' ? { key: c.key, dir: 'desc' } : null) : { key: c.key, dir: 'asc' }));
  };

  return (
    <div className={embedded ? 'min-w-0 overflow-hidden' : 'card min-w-0 overflow-hidden'}>
      <div className="flex flex-wrap items-center gap-2.5 border-b border-ink-100 bg-white px-4 py-3">
        <div className="relative min-w-[160px] sm:min-w-[220px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={searchPlaceholder} className="input h-9 min-h-[36px] bg-ink-50/70 pl-9 text-[13px] focus:bg-white" aria-label="Search table" />
        </div>
        <div className="flex flex-1 flex-wrap items-center gap-2">{toolbar}</div>
        {exportName && (
          <button className="btn btn-outline btn-sm h-9" disabled={!view.length}
            onClick={() => downloadCsv(exportName, view, columns.filter((c) => c.header && !c.noExport).map((c) => ({ header: c.header, value: (r) => acc(c, r) })))}>
            <Download className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Export</span> CSV
          </button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className={`w-full ${minWidth} border-collapse`}>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} className={`th ${c.align === 'right' ? 'text-right' : ''} ${c.sortable === false ? '' : 'group cursor-pointer select-none hover:text-ink-800'}`} onClick={() => toggleSort(c)}>
                  <span className={`inline-flex items-center gap-1 ${c.align === 'right' ? 'flex-row-reverse' : ''}`}>
                    {c.header}
                    {c.sortable !== false && (
                      sort?.key === c.key
                        ? (sort.dir === 'asc' ? <ChevronUp className="h-3.5 w-3.5 text-brand-600" /> : <ChevronDown className="h-3.5 w-3.5 text-brand-600" />)
                        : <ArrowUpDown className="h-3 w-3 text-ink-300 opacity-0 transition group-hover:opacity-100" />
                    )}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={columns.length}><div className="flex items-center justify-center gap-2 py-14 text-[13px] text-ink-500"><Spinner className="h-4 w-4 text-brand-600" /> Loading…</div></td></tr>
            ) : slice.length === 0 ? (
              <tr><td colSpan={columns.length}>
                {q ? <EmptyState icon={Search} title="No matching results" text={`Nothing matches “${q}”. Try a different search.`} /> : <EmptyState title={emptyTitle} text={emptyText} action={emptyAction} />}
              </td></tr>
            ) : (
              slice.map((r, i) => (
                <tr key={r._id || i} onClick={() => onRowClick?.(r)} className={`transition-colors hover:bg-lavender-50/55 ${onRowClick ? 'cursor-pointer' : ''}`}>
                  {columns.map((c) => (
                    <td key={c.key} className={`td ${c.align === 'right' ? 'text-right tabular-nums' : ''} ${c.className || ''}`}>{c.cell ? c.cell(r) : String(acc(c, r) ?? '-')}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-t border-ink-100 bg-[#FAF9FE] px-4 py-2.5 text-xs text-ink-500">
        <span className="tabular-nums">{view.length ? `Showing ${(current - 1) * size + 1}–${Math.min(current * size, view.length)} of ${view.length}` : '0 results'}</span>
        <div className="flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto">
          <select value={size} onChange={(e) => setSize(Number(e.target.value))} className="h-8 rounded-md border border-ink-200 bg-white px-2 text-xs font-medium text-ink-700 focus:border-brand-500 focus:outline-none" aria-label="Rows per page">
            {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n} / page</option>)}
          </select>
          <div className="flex items-center gap-1.5">
            <button className="btn btn-outline btn-sm h-8 !px-2" disabled={current <= 1} onClick={() => setPage(current - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button>
            <span className="min-w-[58px] text-center font-semibold text-ink-700 tabular-nums">{current} / {pages}</span>
            <button className="btn btn-outline btn-sm h-8 !px-2" disabled={current >= pages} onClick={() => setPage(current + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></button>
          </div>
        </div>
      </div>
    </div>
  );
}
