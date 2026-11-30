import { useNavigate } from 'react-router-dom';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { IndianRupee, TrendingUp, Wallet, Boxes, AlertTriangle, CalendarClock, Ban, ClipboardList, ReceiptText, PackagePlus, Pill, Bell } from 'lucide-react';
import { useFetch } from '../api/hooks';
import { useAuth } from '../context/AuthContext';
import { Badge, EmptyState, ExpiryBadge, PageHeader, PageLoader, StatCard, StockBadge, Note } from '../components/ui';
import HospitalIdentityBanner from '../components/HospitalIdentityBanner';
import { fmtDate, fmtDateTime, MOVEMENT_LABELS, money, num, shortDay } from '../utils/format';
import SuperDashboard from './SuperDashboard';
import BloodDashboard from './BloodDashboard';

const COLORS = ['#1D5BC4', '#1FA89E', '#5493EF', '#3BC1B5', '#F59E0B', '#8B5CF6', '#EF4444', '#64748B'];
const tip = { contentStyle: { borderRadius: 10, border: '1px solid #E8EFF4', fontSize: 13 } };

const Panel = ({ title, action, children, className = '' }) => (
  <div className={`card ${className}`}>
    <div className="flex items-center justify-between px-5 pt-4"><h3 className="font-bold text-ink-800">{title}</h3>{action}</div>
    <div className="p-5 pt-3">{children}</div>
  </div>
);

function PharmacyDashboard() {
  const { user, isAdmin, can } = useAuth();
  const nav = useNavigate();
  const { data, loading, error } = useFetch('/dashboard');
  if (loading) return <PageLoader text="Calculating your dashboard…" />;
  if (error) return <Note tone="red">{error}</Note>;
  const c = data.cards;
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const alerts = c.outOfStock + c.lowStock + c.nearExpiryBatches + c.expiredBatches;

  return (
    <>
      {/* Prominent Hospital Identity Banner for all Hospital roles (Admin & Pharmacist) */}
      <HospitalIdentityBanner hospital={data.hospital} user={user} />

      <PageHeader title={`${greet}, ${user.name.split(' ')[0]}`}
        subtitle={alerts ? `${alerts} item(s) need attention today: ${c.outOfStock} out of stock, ${c.lowStock} low, ${c.nearExpiryBatches} near expiry, ${c.expiredBatches} expired.` : 'Everything is in good shape today.'}
        actions={<>
          {can('billing') && <button className="btn btn-primary" onClick={() => nav('/billing')}><ReceiptText className="h-4 w-4" /> New bill</button>}
          {can('stockIn') && <button className="btn btn-outline" onClick={() => nav('/stock')}><PackagePlus className="h-4 w-4" /> Stock in</button>}
        </>} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={IndianRupee} tone="blue" label={isAdmin ? "Today's sales" : 'My sales today'} value={money(c.todayRevenue)} hint={`${c.todayBills} bill(s)`} onClick={() => nav('/sales')} />
        <StatCard icon={TrendingUp} tone="teal" label="This month" value={money(c.monthRevenue)} hint={`${c.monthBills} bill(s)`} onClick={() => nav('/sales')} />
        {isAdmin ? <StatCard icon={Wallet} tone="purple" label="Stock value (at cost)" value={money(c.stockValue)} hint={`${num(c.stockUnits)} sellable units`} onClick={() => nav('/inventory')} />
          : <StatCard icon={Pill} tone="purple" label="Medicines in catalogue" value={num(c.totalMedicines)} hint={`${num(c.stockUnits)} sellable units`} onClick={() => nav('/medicines')} />}
        {isAdmin ? <StatCard icon={Boxes} tone="green" label="Est. profit this month" value={money(c.monthProfit)} hint="After GST and purchase cost" onClick={() => nav('/reports')} />
          : <StatCard icon={Bell} tone="green" label="Unread notifications" value={c.unreadNotifications} onClick={() => nav('/notifications')} />}
        <StatCard icon={Ban} tone="red" label="Out of stock" value={c.outOfStock} hint="Medicines with no sellable units" onClick={() => nav('/low-stock')} />
        <StatCard icon={AlertTriangle} tone="amber" label="Low stock" value={c.lowStock} hint="At or below reorder level" onClick={() => nav('/low-stock')} />
        <StatCard icon={CalendarClock} tone="amber" label={`Expiring in ${data.settings.nearExpiryDays} days`} value={c.nearExpiryBatches} hint="Batches to sell first" onClick={() => nav('/expiry')} />
        {isAdmin ? <StatCard icon={ClipboardList} tone="blue" label="Orders awaiting delivery" value={c.pendingOrders} onClick={() => nav('/purchase-orders')} />
          : <StatCard icon={CalendarClock} tone="red" label="Expired batches" value={c.expiredBatches} hint="Blocked from sale" onClick={() => nav('/expiry')} />}
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Panel title={isAdmin ? 'Sales, last 14 days' : 'My sales, last 14 days'} className="xl:col-span-2">
          <div className="h-64">
            <ResponsiveContainer>
              <AreaChart data={data.trend} margin={{ left: -10, right: 8, top: 8 }}>
                <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#1D5BC4" stopOpacity={0.25} /><stop offset="100%" stopColor="#1D5BC4" stopOpacity={0} /></linearGradient></defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E8EFF4" vertical={false} />
                <XAxis dataKey="date" tickFormatter={shortDay} tick={{ fontSize: 12, fill: '#5B6F84' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: '#5B6F84' }} axisLine={false} tickLine={false} tickFormatter={(v) => (v >= 1000 ? `${v / 1000}k` : v)} />
                <Tooltip {...tip} labelFormatter={shortDay} formatter={(v, n) => [n === 'revenue' ? money(v) : v, n === 'revenue' ? 'Sales' : 'Bills']} />
                <Area type="monotone" dataKey="revenue" stroke="#1D5BC4" strokeWidth={2.5} fill="url(#g)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Expiry profile (units in stock)">
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={data.expiryBuckets} layout="vertical" margin={{ left: 10, right: 12 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E8EFF4" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 12, fill: '#5B6F84' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="label" width={80} tick={{ fontSize: 12, fill: '#5B6F84' }} axisLine={false} tickLine={false} />
                <Tooltip {...tip} formatter={(v) => [num(v), 'Units']} />
                <Bar dataKey="units" radius={[0, 6, 6, 0]}>
                  {data.expiryBuckets.map((b, i) => <Cell key={b.label} fill={['#EF4444', '#F97316', '#F59E0B', '#EAB308', '#3BC1B5', '#1D5BC4'][i]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>

      {isAdmin && (
        <div className="mt-6 grid gap-6 xl:grid-cols-3">
          <Panel title="Top sellers, last 30 days" className="xl:col-span-2">
            {data.topSellers.length === 0 ? <EmptyState title="No sales yet" text="Top-selling medicines will appear after your first bills." /> : (
              <div className="h-64">
                <ResponsiveContainer>
                  <BarChart data={data.topSellers} margin={{ left: -10, right: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E8EFF4" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#5B6F84' }} axisLine={false} tickLine={false} interval={0} tickFormatter={(s) => (s.length > 12 ? s.slice(0, 11) + '…' : s)} />
                    <YAxis tick={{ fontSize: 12, fill: '#5B6F84' }} axisLine={false} tickLine={false} />
                    <Tooltip {...tip} formatter={(v, n) => [n === 'units' ? num(v) : money(v), n === 'units' ? 'Units sold' : 'Revenue']} />
                    <Bar dataKey="units" fill="#1FA89E" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Panel>
          <Panel title="Stock value by category">
            <div className="h-64">
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={data.categoryValue} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} paddingAngle={2}>
                    {data.categoryValue.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Pie>
                  <Tooltip {...tip} formatter={(v) => money(v)} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
              {data.categoryValue.slice(0, 6).map((c, i) => <span key={c.name} className="flex items-center gap-1.5 text-xs text-ink-600"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLORS[i % COLORS.length] }} />{c.name}</span>)}
            </div>
          </Panel>
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Needs restocking" action={<button className="text-sm font-semibold text-brand-600" onClick={() => nav('/low-stock')}>View all</button>}>
          {data.lowList.length === 0 ? <EmptyState title="All stocked up" text="No medicine is below its reorder level." /> : (
            <ul className="divide-y divide-ink-100">
              {data.lowList.map((m) => (
                <li key={m._id} className="flex items-center justify-between py-2.5">
                  <div><p className="text-sm font-semibold text-ink-800">{m.name}</p><p className="text-xs text-ink-500">{m.sellable} {m.unit}(s) left · reorder at {m.reorderLevel}</p></div>
                  <StockBadge status={m.status} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Sell these first (FEFO)" action={<button className="text-sm font-semibold text-brand-600" onClick={() => nav('/expiry')}>View all</button>}>
          {data.expiringList.length === 0 ? <EmptyState title="No expiry worries" text={`Nothing expires in the next ${data.settings.nearExpiryDays} days.`} /> : (
            <ul className="divide-y divide-ink-100">
              {data.expiringList.map((b) => (
                <li key={b._id} className="flex items-center justify-between py-2.5">
                  <div><p className="text-sm font-semibold text-ink-800">{b.name}</p><p className="text-xs text-ink-500">Batch {b.batchNumber} · {b.quantity} {b.unit}(s) · {fmtDate(b.expiryDate)}</p></div>
                  <ExpiryBadge status={b.status}>{b.status === 'expired' ? 'Expired' : `${b.daysLeft} days`}</ExpiryBadge>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="mt-6">
        {isAdmin ? (
          <Panel title="Latest stock movements" action={<button className="text-sm font-semibold text-brand-600" onClick={() => nav('/transactions')}>View history</button>}>
            <ul className="divide-y divide-ink-100">
              {data.recentMovements.map((m) => (
                <li key={m._id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <div><p className="font-semibold text-ink-800">{m.medicine?.name} <span className="font-normal text-ink-500">· batch {m.batchNumber}</span></p><p className="text-xs text-ink-500">{MOVEMENT_LABELS[m.type]} · {m.performedBy?.name} · {fmtDateTime(m.createdAt)}</p></div>
                  <Badge tone={m.direction === 'in' ? 'green' : 'gray'}>{m.direction === 'in' ? '+' : '−'}{m.quantity}</Badge>
                </li>
              ))}
            </ul>
          </Panel>
        ) : (
          <Panel title="My recent bills" action={<button className="text-sm font-semibold text-brand-600" onClick={() => nav('/sales')}>View all</button>}>
            {data.recentSales.length === 0 ? <EmptyState title="No bills yet" text="Bills you create will show up here." /> : (
              <ul className="divide-y divide-ink-100">
                {data.recentSales.map((s) => (
                  <li key={s._id} className="flex items-center justify-between py-2.5 text-sm">
                    <div><p className="font-semibold text-ink-800">{s.invoiceNumber}</p><p className="text-xs text-ink-500">{s.customerName} · {s.items.length} item(s) · {fmtDateTime(s.createdAt)}</p></div>
                    <span className="font-bold text-ink-800">{money(s.total)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        )}
      </div>
    </>
  );
}

// Every role gets its own dashboard
export default function Dashboard() {
  const { isSuper, isBlood } = useAuth();
  if (isSuper) return <SuperDashboard />;
  if (isBlood) return <BloodDashboard />;
  return <PharmacyDashboard />;
}
