import { Droplets, IndianRupee, Pill, AlertTriangle } from 'lucide-react';
import { useFetch } from '../../api/hooks';
import { Badge, PageHeader, PageLoader, StatCard } from '../../components/ui';
import { money, num } from '../../utils/format';

// `embedded` = shown as a tab inside the Resource Exchange monitor (the page header is provided by that tab's parent)
export default function SystemInventory({ embedded = false }) {
  const { data, loading } = useFetch('/admin/inventory');
  if (loading || !data) return <PageLoader />;
  const { rows, totals, groups } = data;
  return (
    <>
      {!embedded && <PageHeader title="Stock availability" subtitle="Medicine and blood availability of every registered hospital (read-only oversight)." />}
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Pill} label="Medicine units (sellable)" value={num(totals.sellableUnits)} />
        <StatCard icon={IndianRupee} tone="purple" label="Stock value (at cost)" value={money(totals.stockValue)} />
        <StatCard icon={AlertTriangle} tone="red" label="Expired units still in stock" value={num(totals.expiredUnits)} />
        <StatCard icon={Droplets} tone="red" label="Blood units available" value={num(totals.bloodAvailable)} />
      </div>
      <h3 className="mb-2 font-bold text-ink-800">Medicines by hospital</h3>
      <div className="card mb-6 overflow-x-auto">
        <table className="w-full min-w-[760px]"><thead><tr>{['Hospital', 'Medicines', 'Sellable units', 'Stock value', 'Low stock', 'Out of stock', 'Expired units'].map((h, i) => <th key={h} className={`th ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.hospital._id}>
              <td className="td"><p className="font-semibold">{r.hospital.name}</p><p className="text-xs text-ink-500">{r.hospital.city} {r.hospital.status !== 'approved' && <Badge tone="amber">{r.hospital.status}</Badge>}</p></td>
              <td className="td text-right">{r.medicine.medicines}</td><td className="td text-right">{num(r.medicine.sellableUnits)}</td><td className="td text-right">{money(r.medicine.stockValue)}</td>
              <td className="td text-right">{r.medicine.lowStock ? <Badge tone="amber">{r.medicine.lowStock}</Badge> : 0}</td>
              <td className="td text-right">{r.medicine.outOfStock ? <Badge tone="red">{r.medicine.outOfStock}</Badge> : 0}</td>
              <td className="td text-right">{r.medicine.expiredUnits ? <Badge tone="red">{r.medicine.expiredUnits}</Badge> : 0}</td>
            </tr>))}</tbody></table>
      </div>
      <h3 className="mb-2 font-bold text-ink-800">Blood units available by group</h3>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[820px]"><thead><tr><th className="th">Hospital</th>{groups.map((g) => <th key={g} className="th text-center">{g}</th>)}<th className="th text-right">Total</th><th className="th text-right">Quarantined</th><th className="th text-right">Expired</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.hospital._id}>
                <td className="td font-semibold">{r.hospital.name}{!r.hospital.hasBloodBank && <span className="ml-2 text-xs font-normal text-ink-400">no blood bank</span>}</td>
                {groups.map((g) => { const n = r.blood.byGroup[g]; return <td key={g} className={`td text-center ${n === 0 ? 'bg-red-50 text-red-600' : n <= 3 ? 'bg-amber-50 text-amber-700' : ''}`}>{n}</td>; })}
                <td className="td text-right font-bold">{r.blood.available}</td><td className="td text-right">{r.blood.quarantined}</td><td className="td text-right">{r.blood.expired}</td>
              </tr>))}
            <tr className="bg-ink-50 font-bold"><td className="td">All hospitals</td>{groups.map((g) => <td key={g} className="td text-center">{totals.byGroup[g]}</td>)}<td className="td text-right">{totals.bloodAvailable}</td><td className="td" /><td className="td" /></tr>
          </tbody></table>
      </div>
    </>
  );
}
