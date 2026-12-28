import { useState } from 'react';
import { useFetch } from '../../api/hooks';
import DataTable from '../../components/DataTable';
import { Badge, PageHeader } from '../../components/ui';
import { daysAgoInput, fmtDateTime, MOVEMENT_LABELS, toInputDate } from '../../utils/format';

export default function Transactions() {
  const [type, setType] = useState('');
  const [from, setFrom] = useState(daysAgoInput(30));
  const [to, setTo] = useState(toInputDate(new Date()));
  const meds = useFetch('/medicines');
  const [medicine, setMedicine] = useState('');
  const { data, loading } = useFetch('/stock/movements', { type, from, to, medicine, limit: 2000 });

  const columns = [
    { key: 'createdAt', header: 'Date & time', accessor: (m) => m.createdAt, cell: (m) => fmtDateTime(m.createdAt) },
    { key: 'med', header: 'Medicine', accessor: (m) => m.medicine?.name, cell: (m) => <b>{m.medicine?.name}</b> },
    { key: 'batchNumber', header: 'Batch', cell: (m) => <span className="font-mono text-[13px]">{m.batchNumber}</span> },
    { key: 'type', header: 'Type', accessor: (m) => MOVEMENT_LABELS[m.type], cell: (m) => <Badge tone={m.direction === 'in' ? 'green' : m.type === 'sale_out' ? 'blue' : 'amber'}>{MOVEMENT_LABELS[m.type]}</Badge> },
    { key: 'quantity', header: 'Change', align: 'right', accessor: (m) => (m.direction === 'in' ? m.quantity : -m.quantity), cell: (m) => <b className={m.direction === 'in' ? 'text-emerald-600' : 'text-ink-700'}>{m.direction === 'in' ? '+' : '−'}{m.quantity}</b> },
    { key: 'balanceAfter', header: 'Batch balance', align: 'right' },
    { key: 'ref', header: 'Reference', accessor: (m) => m.reference?.number || '', cell: (m) => m.reference?.number || <span className="text-ink-400">-</span> },
    { key: 'by', header: 'By', accessor: (m) => m.performedBy?.name },
    { key: 'note', header: 'Note', className: 'text-xs text-ink-500' },
  ];

  return (
    <>
      <PageHeader title="Transaction history" subtitle="The complete audit trail: every purchase, sale, write-off and adjustment, batch by batch." />
      <DataTable columns={columns} rows={data || []} loading={loading} exportName="stock-transactions" pageSize={25} searchPlaceholder="Search medicine, batch, invoice…" emptyTitle="No movements in this range"
        toolbar={<>
          <select className="input !w-auto" value={type} onChange={(e) => setType(e.target.value)} aria-label="Type"><option value="">All types</option>{Object.entries(MOVEMENT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <select className="input !w-auto max-w-[180px]" value={medicine} onChange={(e) => setMedicine(e.target.value)} aria-label="Medicine"><option value="">All medicines</option>{meds.data?.map((m) => <option key={m._id} value={m._id}>{m.name}</option>)}</select>
          <input type="date" className="input !w-auto" value={from} max={to} onChange={(e) => setFrom(e.target.value)} aria-label="From" /><span className="text-sm text-ink-400">to</span>
          <input type="date" className="input !w-auto" value={to} min={from} onChange={(e) => setTo(e.target.value)} aria-label="To" />
        </>} />
    </>
  );
}
