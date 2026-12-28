import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { IndianRupee, Percent, Receipt, TrendingUp } from 'lucide-react';
import { useFetch } from '../../api/hooks';
import DataTable from '../../components/DataTable';
import { Badge, EmptyState, PageHeader, PageLoader, StatCard, Tabs } from '../../components/ui';
import { BLOOD_GROUPS, daysAgoInput, fmtDate, money, num, shortDay, toInputDate } from '../../utils/format';

const COLORS = ['#8B75E8', '#548FD6', '#F4B8D0', '#B8C5F5', '#229B73', '#9A9CB0'];
const tip = { contentStyle: { borderRadius: 12, border: '1px solid #DDD4F8', boxShadow: '0 8px 24px -8px rgba(139,117,232,.16)', fontSize: 12, color: '#28283D' } };
const Panel = ({ title, children, className = '' }) => <div className={`card p-5 ${className}`}><h3 className="mb-3 font-bold text-ink-800">{title}</h3>{children}</div>;

function DateRange({ from, to, setFrom, setTo }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input type="date" className="input !w-auto" value={from} max={to} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
      <span className="text-sm text-ink-400">to</span>
      <input type="date" className="input !w-auto" value={to} min={from} max={toInputDate(new Date())} onChange={(e) => setTo(e.target.value)} aria-label="To" />
      {[['7 days', 7], ['30 days', 30], ['90 days', 90]].map(([l, n]) => <button key={n} className="btn btn-outline btn-sm" onClick={() => { setFrom(daysAgoInput(n)); setTo(toInputDate(new Date())); }}>{l}</button>)}
    </div>
  );
}

function SalesTab({ from, to }) {
  const { data, loading } = useFetch('/reports/sales', { from, to });
  if (loading) return <PageLoader />;
  const s = data.summary;
  const margin = s.revenue ? Math.round((s.profit / s.revenue) * 100) : 0;
  return (
    <>
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={IndianRupee} label="Revenue" value={money(s.revenue)} hint={`${s.bills} bills · avg ${money(s.avgBill)}`} />
        <StatCard icon={TrendingUp} tone="green" label="Estimated profit" value={money(s.profit)} hint="Revenue − GST − purchase cost" />
        <StatCard icon={Percent} tone="teal" label="Profit margin" value={`${margin}%`} hint={`GST collected ${money(s.gst)}`} />
        <StatCard icon={Receipt} tone="amber" label="Discounts given" value={money(s.discount)} />
      </div>
      <div className="grid gap-5 xl:grid-cols-3">
        <Panel title="Daily revenue" className="xl:col-span-2">
          {data.byDay.length === 0 ? <EmptyState title="No sales in this period" /> : (
            <div className="h-64"><ResponsiveContainer><LineChart data={data.byDay} margin={{ left: -10, right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E8E6F0" vertical={false} /><XAxis dataKey="date" tickFormatter={shortDay} tick={{ fontSize: 12, fill: '#70738A' }} axisLine={false} tickLine={false} /><YAxis tick={{ fontSize: 12, fill: '#70738A' }} axisLine={false} tickLine={false} />
              <Tooltip {...tip} labelFormatter={shortDay} formatter={(v) => [money(v), 'Revenue']} /><Line dataKey="revenue" stroke="#8B75E8" strokeWidth={2.5} dot={false} /></LineChart></ResponsiveContainer></div>
          )}
        </Panel>
        <Panel title="Payment methods">
          <div className="h-44"><ResponsiveContainer><PieChart><Pie data={data.byPayment} dataKey="revenue" nameKey="method" innerRadius={42} outerRadius={70} paddingAngle={2}>{data.byPayment.map((_, i) => <Cell key={i} fill={COLORS[i]} />)}</Pie><Tooltip {...tip} formatter={(v) => money(v)} /></PieChart></ResponsiveContainer></div>
          <ul className="mt-2 space-y-1 text-sm">{data.byPayment.map((p, i) => <li key={p.method} className="flex justify-between"><span className="flex items-center gap-2 capitalize"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLORS[i] }} />{p.method}</span><b>{money(p.revenue)}</b></li>)}</ul>
        </Panel>
      </div>
      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <h3 className="mb-2 font-bold text-ink-800">Top medicines by revenue</h3>
          <DataTable pageSize={10} exportName="top-medicines" rows={data.topMedicines} columns={[
            { key: 'name', header: 'Medicine', cell: (r) => <b>{r.name}</b> }, { key: 'units', header: 'Units', align: 'right' },
            { key: 'revenue', header: 'Revenue', align: 'right', cell: (r) => money(r.revenue) }, { key: 'profit', header: 'Gross profit', align: 'right', cell: (r) => <span className="font-semibold text-emerald-700">{money(r.profit)}</span> }]} />
        </div>
        <div>
          <h3 className="mb-2 font-bold text-ink-800">Sales by staff</h3>
          <DataTable pageSize={5} rows={data.byStaff} columns={[{ key: 'name', header: 'Staff', cell: (r) => <b>{r.name}</b> }, { key: 'bills', header: 'Bills', align: 'right' }, { key: 'revenue', header: 'Revenue', align: 'right', cell: (r) => money(r.revenue) }]} />
        </div>
      </div>
    </>
  );
}

function InventoryTab() {
  const { data, loading } = useFetch('/reports/inventory');
  if (loading) return <PageLoader />;
  return (
    <>
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <StatCard icon={IndianRupee} label="Stock value (at cost)" value={money(data.summary.totalValue)} hint={`${num(data.summary.totalUnits)} sellable units`} />
        <StatCard icon={Receipt} tone="red" label="Expired stock value" value={money(data.summary.expiredValue)} hint={`${data.summary.expiredUnits} units to write off`} />
        <StatCard icon={Percent} tone="teal" label="Medicines tracked" value={data.medicines.length} />
      </div>
      <Panel title="Stock value by category" className="mb-5">
        <div className="h-64"><ResponsiveContainer><BarChart data={data.byCategory} margin={{ left: -10 }}><CartesianGrid strokeDasharray="3 3" stroke="#E8E6F0" vertical={false} /><XAxis dataKey="category" tick={{ fontSize: 11, fill: '#70738A' }} interval={0} tickFormatter={(s) => (s.length > 14 ? s.slice(0, 13) + '…' : s)} axisLine={false} tickLine={false} /><YAxis tick={{ fontSize: 12, fill: '#70738A' }} axisLine={false} tickLine={false} /><Tooltip {...tip} formatter={(v) => [money(v), 'Value']} /><Bar dataKey="value" fill="#91C9EF" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>
      </Panel>
      <h3 className="mb-2 font-bold text-ink-800">Stock valuation by medicine</h3>
      <DataTable exportName="stock-valuation" rows={data.medicines} initialSort={{ key: 'value', dir: 'desc' }} columns={[
        { key: 'name', header: 'Medicine', cell: (r) => <b>{r.name}</b> }, { key: 'category', header: 'Category' }, { key: 'sellable', header: 'Sellable', align: 'right' },
        { key: 'nearExpiry', header: 'Near expiry', align: 'right' }, { key: 'expired', header: 'Expired', align: 'right', cell: (r) => (r.expired ? <Badge tone="red">{r.expired}</Badge> : 0) },
        { key: 'value', header: 'Value at cost', align: 'right', cell: (r) => money(r.value) }]} />
    </>
  );
}

function PurchasesTab({ from, to }) {
  const { data, loading } = useFetch('/reports/purchases', { from, to });
  if (loading) return <PageLoader />;
  const spend = data.byStatus.filter((s) => ['ordered', 'received'].includes(s.status)).reduce((a, s) => a + s.amount, 0);
  return (
    <>
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <StatCard icon={IndianRupee} label="Ordered / received value" value={money(spend)} />
        {data.byStatus.slice(0, 2).map((s) => <StatCard key={s.status} icon={Receipt} tone="teal" label={`${s.status} orders`} value={s.orders} hint={money(s.amount)} />)}
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Spend by month">{data.byMonth.length === 0 ? <EmptyState title="No purchases in this period" /> : <div className="h-56"><ResponsiveContainer><BarChart data={data.byMonth} margin={{ left: -10 }}><CartesianGrid strokeDasharray="3 3" stroke="#E8E6F0" vertical={false} /><XAxis dataKey="month" tick={{ fontSize: 12, fill: '#70738A' }} axisLine={false} tickLine={false} /><YAxis tick={{ fontSize: 12, fill: '#70738A' }} axisLine={false} tickLine={false} /><Tooltip {...tip} formatter={(v) => [money(v), 'Spend']} /><Bar dataKey="amount" fill="#A78BFA" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>}</Panel>
        <div><h3 className="mb-2 font-bold text-ink-800">By supplier</h3><DataTable exportName="purchases-by-supplier" rows={data.bySupplier} columns={[{ key: 'supplier', header: 'Supplier', cell: (r) => <b>{r.supplier}</b> }, { key: 'orders', header: 'Orders', align: 'right' }, { key: 'amount', header: 'Amount', align: 'right', cell: (r) => money(r.amount) }]} emptyTitle="No purchases in this period" /></div>
      </div>
    </>
  );
}

const label = (s) => String(s || '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

function WastageTab({ from, to }) {
  const { data, loading } = useFetch('/reports/wastage', { from, to });
  if (loading) return <PageLoader />;
  const medValue = data.medicineByReason.reduce((a, r) => a + r.value, 0);
  const medUnits = data.medicineByReason.reduce((a, r) => a + r.units, 0);
  const bloodUnits = data.bloodByReason.reduce((a, r) => a + r.units, 0);
  return (
    <>
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={IndianRupee} tone="red" label="Medicine disposed (at cost)" value={money(medValue)} hint={`${num(medUnits)} units approved for disposal`} />
        <StatCard icon={Receipt} tone="amber" label="Blood units disposed" value={bloodUnits} hint="Approved disposals in this period" />
        <StatCard icon={Receipt} tone="red" label="Expired, still in stock" value={money(data.expiredStillInStock.value)} hint={`${num(data.expiredStillInStock.units)} units waiting for disposal`} />
        <StatCard icon={Percent} tone="teal" label="Stock removals" value={num(data.stockRemovals.reduce((a, r) => a + r.units, 0))} hint="Damage, expiry, adjustment, returns" />
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Disposed value by month">{data.byMonth.length === 0 ? <EmptyState title="No approved disposals in this period" /> : <div className="h-56"><ResponsiveContainer><BarChart data={data.byMonth} margin={{ left: -10 }}><CartesianGrid strokeDasharray="3 3" stroke="#E8E6F0" vertical={false} /><XAxis dataKey="month" tick={{ fontSize: 12, fill: '#70738A' }} axisLine={false} tickLine={false} /><YAxis tick={{ fontSize: 12, fill: '#70738A' }} axisLine={false} tickLine={false} /><Tooltip {...tip} formatter={(v) => [money(v), 'Medicine value']} /><Bar dataKey="medicineValue" fill="#DC5D72" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>}</Panel>
        <div><h3 className="mb-2 font-bold text-ink-800">Medicine disposals by reason</h3><DataTable exportName="wastage-by-reason" rows={data.medicineByReason} emptyTitle="Nothing disposed in this period" columns={[{ key: 'reason', header: 'Reason', cell: (r) => <b>{label(r.reason)}</b> }, { key: 'reports', header: 'Reports', align: 'right' }, { key: 'units', header: 'Units', align: 'right' }, { key: 'value', header: 'Value', align: 'right', cell: (r) => money(r.value) }]} /></div>
        <div><h3 className="mb-2 font-bold text-ink-800">Most wasted medicines</h3><DataTable pageSize={5} exportName="top-wasted" rows={data.topWasted} emptyTitle="Nothing disposed in this period" columns={[{ key: 'name', header: 'Medicine', cell: (r) => <b>{r.name}</b> }, { key: 'units', header: 'Units', align: 'right' }, { key: 'value', header: 'Value', align: 'right', cell: (r) => money(r.value) }]} /></div>
        <div><h3 className="mb-2 font-bold text-ink-800">Blood disposals by reason</h3><DataTable pageSize={5} rows={data.bloodByReason} emptyTitle="No blood disposals in this period" columns={[{ key: 'reason', header: 'Reason', cell: (r) => <b>{label(r.reason)}</b> }, { key: 'units', header: 'Units', align: 'right' }]} /></div>
      </div>
    </>
  );
}

function BloodTab() {
  const { data, loading } = useFetch('/reports/blood');
  if (loading) return <PageLoader />;
  const tone = { out: 'red', low: 'amber', ok: 'green' };
  return (
    <>
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Receipt} tone="red" label="Available units" value={data.totalAvailable} hint={`Low-stock threshold: ${data.threshold} per group`} />
        {['quarantined', 'reserved', 'dispatched'].map((k) => <StatCard key={k} icon={Receipt} tone="teal" label={label(k)} value={data.byStatus[k] || 0} />)}
      </div>
      <h3 className="mb-2 font-bold text-ink-800">Available units by blood group and component</h3>
      <div className="card mb-5 overflow-x-auto"><table className="w-full"><thead><tr><th className="th">Group</th>{data.components.map((c) => <th key={c} className="th text-right">{c}</th>)}<th className="th text-right">Total</th></tr></thead>
        <tbody>{BLOOD_GROUPS.map((g) => { const row = data.groups.find((x) => x.group === g); return <tr key={g}><td className="td"><b>{g}</b></td>{data.components.map((c) => <td key={c} className="td text-right">{row.components[c] || 0}</td>)}<td className="td text-right"><Badge tone={tone[row.status]}>{row.available}</Badge></td></tr>; })}</tbody></table></div>
      <div className="grid gap-5 xl:grid-cols-2">
        <div><h3 className="mb-2 font-bold text-ink-800">Units expiring within 14 days</h3><DataTable pageSize={8} exportName="blood-expiring" rows={data.expiring} emptyTitle="No units expiring soon" columns={[{ key: 'unitNumber', header: 'Unit', cell: (u) => <b>{u.unitNumber}</b> }, { key: 'bloodGroup', header: 'Group' }, { key: 'component', header: 'Component' }, { key: 'expiryDate', header: 'Expiry', cell: (u) => fmtDate(u.expiryDate) }, { key: 'status', header: 'Status', cell: (u) => <Badge tone={u.expired ? 'red' : 'amber'}>{u.expired ? 'Expired' : `${u.daysLeft}d left`}</Badge> }]} /></div>
        <div className="space-y-5">
          <div><h3 className="mb-2 font-bold text-ink-800">Disposed units by reason</h3><DataTable pageSize={5} rows={data.disposedByReason} emptyTitle="No disposals yet" columns={[{ key: 'reason', header: 'Reason', cell: (r) => <b>{label(r.reason)}</b> }, { key: 'units', header: 'Units', align: 'right' }]} /></div>
          <div><h3 className="mb-2 font-bold text-ink-800">Blood requests</h3><DataTable pageSize={8} rows={data.requests} emptyTitle="No blood requests yet" columns={[{ key: 'direction', header: 'Direction', cell: (r) => label(r.direction) }, { key: 'status', header: 'Status', cell: (r) => label(r.status) }, { key: 'count', header: 'Requests', align: 'right' }]} /></div>
        </div>
      </div>
    </>
  );
}

export default function Reports() {
  const { isHospitalAdmin, isPharmacist } = useAuth();
  const tabs = isHospitalAdmin ? [{ value: 'sales', label: 'Sales' }, { value: 'inventory', label: 'Inventory' }, { value: 'purchases', label: 'Purchases' }, { value: 'wastage', label: 'Wastage' }, { value: 'blood', label: 'Blood' }]
    : isPharmacist ? [{ value: 'inventory', label: 'Inventory' }] : [{ value: 'blood', label: 'Blood' }];
  const [tab, setTab] = useState(tabs[0].value);
  const [from, setFrom] = useState(daysAgoInput(30));
  const [to, setTo] = useState(toInputDate(new Date()));
  return (
    <>
      <PageHeader title="Reports & analytics" subtitle="Stock, sales, wastage and blood availability for your hospital. Every table can be exported to CSV." actions={['sales', 'purchases', 'wastage'].includes(tab) && <DateRange {...{ from, to, setFrom, setTo }} />} />
      {tabs.length > 1 && <div className="mb-5"><Tabs value={tab} onChange={setTab} tabs={tabs} /></div>}
      {tab === 'sales' && <SalesTab from={from} to={to} />}
      {tab === 'inventory' && <InventoryTab />}
      {tab === 'purchases' && <PurchasesTab from={from} to={to} />}
      {tab === 'wastage' && <WastageTab from={from} to={to} />}
      {tab === 'blood' && <BloodTab />}
    </>
  );
}
