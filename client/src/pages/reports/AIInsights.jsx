import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Area, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertOctagon, ClipboardPlus, Hourglass, PackageX, RefreshCw, Sparkles, TimerOff } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import DataTable from '../../components/DataTable';
import { Badge, EmptyState, Note, PageHeader, PageLoader, Spinner, StatCard, Tabs } from '../../components/ui';
import { fmtDate, money, shortDay } from '../../utils/format';

const PRIORITY = { critical: 'red', high: 'amber', medium: 'blue' };
const RISK = { high: 'red', medium: 'amber', low: 'green' };
const CONF = { High: 'green', Medium: 'amber', Low: 'red' };

function ForecastDetail({ medicineId }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    let alive = true;
    setD(null);
    api.get(`/ai/forecast/${medicineId}`).then((r) => alive && setD(r.data.data)).catch((e) => toast.error(errMsg(e)));
    return () => { alive = false; };
  }, [medicineId]);
  if (!d) return <div className="card flex justify-center p-10"><Spinner /></div>;
  const f = d.forecast;
  const chart = f.chart?.map((p) => ({ ...p, band: p.low !== undefined ? [p.low, p.high] : undefined }));
  return (
    <div className="card p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-ink-800">{f.name}: weekly demand and {f.horizonDays}-day forecast</h3>
        <div className="flex gap-2"><Badge tone={f.method === 'holt' ? 'blue' : 'gray'}>{f.method === 'holt' ? 'Statistical model' : 'Rule-based fallback'}</Badge><Badge tone={CONF[f.confidence]}>{f.confidence} confidence</Badge></div>
      </div>
      {chart ? (
        <div className="h-64">
          <ResponsiveContainer>
            <ComposedChart data={chart} margin={{ left: -10, right: 8, top: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E8E6F0" vertical={false} />
              <XAxis dataKey="week" tickFormatter={shortDay} tick={{ fontSize: 12, fill: '#70738A' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 12, fill: '#70738A' }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12, border: '1px solid #DDD4F8', boxShadow: '0 8px 24px -8px rgba(139,117,232,.16)', color: '#28283D' }} labelFormatter={(l) => `Week of ${shortDay(l)}`} />
              <Legend />
              <Area dataKey="band" name="Likely range" stroke="none" fill="#B9DDF7" fillOpacity={0.32} />
              <Line dataKey="actual" name="Units sold" stroke="#8B75E8" strokeWidth={2.5} dot={false} />
              <Line dataKey="forecast" name="Forecast" stroke="#F4B8D0" strokeWidth={2.5} strokeDasharray="6 4" dot={{ r: 3, fill: '#D8729B' }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      ) : <Note tone="amber">Not enough sales history to draw a statistical forecast for this medicine.</Note>}
      <div className="mt-4 rounded-lg bg-ink-50 p-4 text-sm text-ink-700"><p className="mb-1 font-semibold text-ink-900">Why this prediction?</p>{f.explanation}</div>
      {f.aiExplanation && (
        <div className="mt-3 rounded-xl border border-ice-200 bg-ice-50/75 p-4 text-sm">
          <div className="flex items-center gap-2 font-semibold text-teal-900">
            <Sparkles className="h-4 w-4 text-brand-500" />
            <span>AI Clinical Demand Insight</span>
            <Badge tone={f.aiExplanation.isFallback ? 'gray' : 'purple'}>
              {f.aiExplanation.isFallback ? 'Local Rules' : 'Gemini AI'}
            </Badge>
          </div>
          <p className="mt-1 text-xs font-medium text-ink-900">{f.aiExplanation.summary}</p>
          <p className="mt-1 text-xs text-ink-600">{f.aiExplanation.clinicalRationale}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-ink-700">Action: {f.aiExplanation.recommendedAction}</span>
            {f.aiExplanation.prepareForHigherDemand && (
              <Badge tone="amber">Prepare for increased demand</Badge>
            )}
          </div>
        </div>
      )}
      {d.reorder && <div className="mt-3 rounded-lg bg-brand-50 p-4 text-sm text-brand-900"><p className="mb-1 font-semibold">Reorder suggestion: {d.reorder.suggestedQty} {d.reorder.unit}(s) · {d.reorder.priority}</p>{d.reorder.explanation}</div>}
    </div>
  );
}

export default function AIInsights() {
  const nav = useNavigate();
  const { data, loading, error, reload } = useFetch('/ai/overview');
  const [tab, setTab] = useState('reorder');
  const [selected, setSelected] = useState({});
  const [focus, setFocus] = useState(null);

  if (loading) return <PageLoader text="Analysing sales history…" />;
  if (error) return <Note tone="red">{error}</Note>;
  const m = data.meta;
  const picked = data.reorder.filter((r) => selected[r.medicineId]);
  const highExpiry = data.expiry.filter((e) => e.risk === 'high');
  const riskValue = data.expiry.reduce((s, e) => s + e.valueAtRisk, 0);

  const createPO = () => nav('/purchase-orders', { state: { prefill: picked.map((r) => ({ medicine: r.medicineId, quantity: r.suggestedQty, unitPrice: r.unitCost })) } });
  const toggleAll = () => setSelected(picked.length === data.reorder.length ? {} : Object.fromEntries(data.reorder.map((r) => [r.medicineId, true])));

  const reorderCols = [
    { key: 'sel', header: '', sortable: false, noExport: true, cell: (r) => <input type="checkbox" className="h-4 w-4 rounded" checked={!!selected[r.medicineId]} onChange={(e) => setSelected({ ...selected, [r.medicineId]: e.target.checked })} aria-label={`Select ${r.name}`} /> },
    { key: 'name', header: 'Medicine', cell: (r) => <div><p className="font-semibold">{r.name}</p><p className="text-xs text-ink-500">{r.category}</p></div> },
    { key: 'priority', header: 'Priority', cell: (r) => <Badge tone={PRIORITY[r.priority]} className="capitalize">{r.priority}</Badge> },
    { key: 'currentStock', header: 'Stock', align: 'right', cell: (r) => <span>{r.currentStock}{r.onOrder > 0 && <span className="text-xs text-ink-500"> +{r.onOrder} on order</span>}</span>, accessor: (r) => r.currentStock },
    { key: 'suggestedQty', header: 'Order qty', align: 'right', cell: (r) => <b className="text-brand-700">{r.suggestedQty}</b> },
    { key: 'estimatedCost', header: 'Est. cost', align: 'right', cell: (r) => money(r.estimatedCost) },
    { key: 'supplier', header: 'Supplier (lead)', accessor: (r) => `${r.supplier || 'Not set'} ${r.leadTimeDays}d`, cell: (r) => <span className="text-xs">{r.supplier || 'No history'}<br />{r.leadTimeDays} day lead</span> },
    { key: 'explanation', header: 'Why', sortable: false, className: 'min-w-[320px] text-xs text-ink-600', cell: (r) => <div>{r.explanation}<div className="mt-1"><Badge tone={r.method === 'holt' ? 'blue' : 'gray'}>{r.method === 'holt' ? `Forecast · ${r.confidence}` : 'Rule-based'}</Badge></div></div> },
  ];
  const forecastCols = [
    { key: 'name', header: 'Medicine', cell: (f) => <span className="font-semibold">{f.name}</span> },
    { key: 'trend', header: 'Trend', cell: (f) => <Badge tone={{ rising: 'green', falling: 'red', stable: 'gray', unknown: 'gray' }[f.trend]} className="capitalize">{f.trend}</Badge> },
    { key: 'avgDaily28', header: 'Last 28d avg/day', align: 'right' },
    { key: 'forecastDaily', header: 'Forecast/day', align: 'right', cell: (f) => <b>{f.forecastDaily}</b> },
    { key: 'forecastTotal', header: `Next ${m.horizonDays} days`, align: 'right', cell: (f) => <b className="text-brand-700">{f.forecastTotal}</b> },
    { key: 'currentStock', header: 'In stock', align: 'right' },
    { key: 'daysOfStock', header: 'Days of stock', align: 'right', accessor: (f) => f.daysOfStock ?? 9999, cell: (f) => (f.daysOfStock === null ? '-' : f.daysOfStock) },
    { key: 'confidence', header: 'Confidence', cell: (f) => <Badge tone={CONF[f.confidence]}>{f.method === 'rule' ? 'Rule-based' : f.confidence}</Badge> },
  ];
  const stockoutCols = [
    { key: 'name', header: 'Medicine', cell: (r) => <span className="font-semibold">{r.name}</span> },
    { key: 'risk', header: 'Risk', cell: (r) => <Badge tone={RISK[r.risk]} className="capitalize">{r.risk}</Badge> },
    { key: 'currentStock', header: 'Stock', align: 'right' },
    { key: 'dailyDemand', header: 'Demand/day', align: 'right' },
    { key: 'daysOfStock', header: 'Days left', align: 'right', cell: (r) => <b>{r.daysOfStock}</b> },
    { key: 'leadTimeDays', header: 'Lead time', align: 'right', cell: (r) => `${r.leadTimeDays} d` },
    { key: 'stockoutDate', header: 'Runs out', accessor: (r) => r.stockoutDate || 'Now', cell: (r) => (r.stockoutDate ? fmtDate(r.stockoutDate) : 'Now') },
    { key: 'explanation', header: 'Why', sortable: false, className: 'min-w-[280px] text-xs text-ink-600' },
  ];
  const expiryCols = [
    { key: 'name', header: 'Medicine', cell: (r) => <div><p className="font-semibold">{r.name}</p><p className="font-mono text-xs text-ink-500">{r.batchNumber}</p></div> },
    { key: 'risk', header: 'Risk', cell: (r) => <Badge tone={RISK[r.risk]} className="capitalize">{r.risk}</Badge> },
    { key: 'expiryDate', header: 'Expires', accessor: (r) => r.expiryDate, cell: (r) => <div>{fmtDate(r.expiryDate)}<p className="text-xs text-ink-500">{r.daysLeft} days</p></div> },
    { key: 'quantity', header: 'In batch', align: 'right' },
    { key: 'expectedUnsold', header: 'May expire', align: 'right', cell: (r) => <b>{r.expectedUnsold} <span className="font-normal text-ink-500">({r.riskPct}%)</span></b>, accessor: (r) => r.expectedUnsold },
    { key: 'valueAtRisk', header: 'Value at risk', align: 'right', cell: (r) => money(r.valueAtRisk) },
    { key: 'explanation', header: 'Why / what to do', sortable: false, className: 'min-w-[320px] text-xs text-ink-600', cell: (r) => <div>{r.explanation}<p className="mt-1 font-semibold text-ink-800">{r.action}</p></div> },
  ];
  const slowCols = [
    { key: 'name', header: 'Medicine', cell: (r) => <div><p className="font-semibold">{r.name}</p><p className="text-xs text-ink-500">{r.category}</p></div> },
    { key: 'stock', header: 'In stock', align: 'right' },
    { key: 'sold60', header: 'Sold (60 d)', align: 'right' },
    { key: 'daysSinceLastSale', header: 'Days since last sale', align: 'right', cell: (r) => r.daysSinceLastSale ?? '60+' },
    { key: 'coverDays', header: 'Stock cover', align: 'right', accessor: (r) => r.coverDays ?? 99999, cell: (r) => (r.coverDays === null ? 'No sales' : `${r.coverDays} days`) },
    { key: 'stockValue', header: 'Cash tied up', align: 'right', cell: (r) => money(r.stockValue) },
    { key: 'explanation', header: 'Why / what to do', sortable: false, className: 'min-w-[300px] text-xs text-ink-600', cell: (r) => <div>{r.explanation}<p className="mt-1 font-semibold text-ink-800">{r.action}</p></div> },
  ];

  return (
    <>
      <PageHeader title="AI insights" subtitle="Forecasts built from your own sales history. Every number comes with a plain-language reason."
        actions={<button className="btn btn-outline" onClick={reload}><RefreshCw className="h-4 w-4" /> Recalculate</button>} />
      <div className="mb-5"><Note tone="blue"><b>How it works:</b> weekly sales are smoothed with a damped-trend exponential smoothing model (Holt) to predict demand. Reorder quantity = demand over lead time + {m.horizonDays} days + safety stock − stock on hand − stock on order. Medicines with fewer than {m.minDataDays} days of history or {m.minSaleDays} selling days use a simple rule instead, and say so. Currently <b>{m.statistical}</b> medicine(s) use the model and <b>{m.ruleBased}</b> use rules.</Note></div>

      {data.executiveSummary && (
        <div className="mb-6 rounded-2xl border border-brand-200 bg-gradient-to-r from-brand-50/80 via-white to-blue-50/60 p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-brand-600 p-2.5 text-white shadow-sm">
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-ink-900">AI Inventory Executive Briefing</h3>
                <Badge tone={data.executiveSummary.isFallback ? 'gray' : 'blue'}>
                  {data.executiveSummary.isFallback ? 'Deterministic Rule Engine' : 'Google Gemini AI'}
                </Badge>
              </div>
              <p className="mt-1 text-sm font-medium text-ink-800">{data.executiveSummary.summary}</p>
              <p className="mt-1 text-xs text-ink-600">{data.executiveSummary.clinicalRationale}</p>
              {data.executiveSummary.recommendedAction && (
                <p className="mt-2 text-xs font-semibold text-brand-800">
                  Recommended Action: {data.executiveSummary.recommendedAction}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={ClipboardPlus} tone="blue" label="Should be reordered" value={data.reorder.length} hint={`${data.reorder.filter((r) => r.priority === 'critical').length} critical`} onClick={() => setTab('reorder')} />
        <StatCard icon={PackageX} tone="red" label="Stock-out risk" value={data.stockout.filter((s) => s.risk === 'high').length} hint="High-risk medicines" onClick={() => setTab('stockout')} />
        <StatCard icon={TimerOff} tone="amber" label="Expiry value at risk" value={money(riskValue)} hint={`${highExpiry.length} high-risk batch(es)`} onClick={() => setTab('expiry')} />
        <StatCard icon={Hourglass} tone="purple" label="Slow-moving items" value={data.slowMoving.length} hint="Stock outpaces sales" onClick={() => setTab('slow')} />
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'reorder', label: 'Reorder suggestions', count: data.reorder.length }, { value: 'forecast', label: 'Demand forecast', count: data.forecasts.length }, { value: 'stockout', label: 'Stock-out risk', count: data.stockout.length }, { value: 'expiry', label: 'Expiry risk', count: data.expiry.length }, { value: 'slow', label: 'Slow-moving', count: data.slowMoving.length }]} />
        {tab === 'reorder' && data.reorder.length > 0 && (
          <div className="flex gap-2"><button className="btn btn-outline btn-sm" onClick={toggleAll}>{picked.length === data.reorder.length ? 'Clear selection' : 'Select all'}</button><button className="btn btn-primary btn-sm" disabled={!picked.length} onClick={createPO}><ClipboardPlus className="h-4 w-4" /> Create order ({picked.length})</button></div>
        )}
      </div>

      {tab === 'reorder' && <DataTable columns={reorderCols} rows={data.reorder} exportName="reorder-suggestions" pageSize={10} emptyTitle="Nothing needs reordering" emptyText="Stock levels cover expected demand and supplier lead times." />}
      {tab === 'forecast' && (
        <div className="space-y-5">
          {focus ? <ForecastDetail medicineId={focus} /> : <div className="card"><EmptyState icon={Sparkles} title="Pick a medicine" text="Click any row below to see its weekly sales chart, forecast range and the reasoning." /></div>}
          <DataTable columns={forecastCols} rows={data.forecasts.map((f) => ({ ...f, _id: f.medicineId }))} exportName="demand-forecast" onRowClick={(r) => setFocus(r.medicineId)} initialSort={{ key: 'forecastTotal', dir: 'desc' }} />
        </div>
      )}
      {tab === 'stockout' && <DataTable columns={stockoutCols} rows={data.stockout} exportName="stockout-risk" emptyTitle="No stock-out risk" emptyText="Every medicine has enough stock to outlast its supplier lead time." />}
      {tab === 'expiry' && <DataTable columns={expiryCols} rows={data.expiry} exportName="expiry-risk" emptyTitle="No expiry risk detected" emptyText="At the forecast sales rate, all batches should sell before they expire." />}
      {tab === 'slow' && <DataTable columns={slowCols} rows={data.slowMoving} exportName="slow-moving" emptyTitle="No slow movers" emptyText="Everything in stock is selling at a healthy pace." />}
      <p className="mt-4 flex items-center gap-2 text-xs text-ink-500"><AlertOctagon className="h-3.5 w-3.5" /> Forecasts are estimates to support your decisions; always apply your own judgement for seasonal or one-off demand.</p>
    </>
  );
}
