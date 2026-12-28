import { useState } from 'react';
import { CheckCircle2, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import Modal, { ConfirmDialog } from '../../components/Modal';
import { Badge, EmptyState, Input, PageHeader, PageLoader, SearchableSelect, Select, Spinner, Tabs, Textarea } from '../../components/ui';
import { ROLE_LABELS, fmtDate, toInputDate } from '../../utils/format';

const KINDS = { general: 'General', stock_count: 'Stock count', expiry_check: 'Expiry check', restock: 'Restock', verification: 'Verification' };
const PRIORITY = { low: 'gray', normal: 'blue', high: 'red' };
const EMPTY = { title: '', description: '', kind: 'general', priority: 'normal', dueDate: '', assignedTo: '' };

export default function Tasks() {
  const { isHospitalAdmin } = useAuth();
  const { data, loading, reload } = useFetch('/tasks');
  const staff = useFetch('/users/staff', {}, isHospitalAdmin);
  const [tab, setTab] = useState('open');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [del, setDel] = useState(null);

  const setStatus = async (t, status) => { try { await api.patch(`/tasks/${t._id}/status`, { status }); reload(); } catch (e) { toast.error(errMsg(e)); } };
  const create = async () => {
    const er = {};
    if (!f.title.trim()) er.title = 'Title is required';
    if (!f.assignedTo) er.assignedTo = 'Choose who does this';
    setErrors(er);
    if (Object.keys(er).length) return;
    setSaving(true);
    try { await api.post('/tasks', f); toast.success('Task assigned'); setOpen(false); setF(EMPTY); reload(); }
    catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };
  const remove = async () => { try { await api.delete(`/tasks/${del._id}`); toast.success('Task deleted'); reload(); } catch (e) { toast.error(errMsg(e)); } setDel(null); };

  if (loading) return <PageLoader />;
  const count = (s) => data.filter((t) => t.status === s).length;
  const items = data.filter((t) => t.status === tab);
  const overdue = (t) => t.status !== 'done' && t.dueDate && new Date(t.dueDate) < new Date(new Date().toDateString());

  return (
    <>
      <PageHeader title={isHospitalAdmin ? 'Tasks' : 'My tasks'} subtitle={isHospitalAdmin ? 'Assign inventory work to your Pharmacists and Blood Bank Staff and follow its progress.' : 'Inventory tasks assigned to you by the Hospital Admin.'}
        actions={isHospitalAdmin && <button className="btn btn-primary" onClick={() => { setOpen(true); setErrors({}); setF(EMPTY); }}><Plus className="h-4 w-4" /> Assign task</button>} />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ value: 'open', label: 'Open', count: count('open') }, { value: 'in_progress', label: 'In progress', count: count('in_progress') }, { value: 'done', label: 'Done', count: count('done') }]} /></div>
      <div className="card divide-y divide-ink-100">
        {items.length === 0 ? <EmptyState icon={CheckCircle2} title="Nothing here" text="Tasks in this state will appear here." /> : items.map((t) => (
          <div key={t._id} className="flex flex-wrap items-start gap-4 p-4">
            <div className="min-w-0 flex-1">
              <p className={`font-bold ${t.status === 'done' ? 'text-ink-500 line-through' : 'text-ink-900'}`}>{t.title}</p>
              {t.description && <p className="mt-0.5 text-sm text-ink-500">{t.description}</p>}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <Badge tone="teal">{KINDS[t.kind] || t.kind}</Badge>
                <Badge tone={PRIORITY[t.priority]}>{t.priority} priority</Badge>
                {t.dueDate && <Badge tone={overdue(t) ? 'red' : 'gray'}>{overdue(t) ? 'Overdue · ' : 'Due '}{fmtDate(t.dueDate)}</Badge>}
                {isHospitalAdmin && <Badge tone="purple">{t.assignedTo?.name} · {ROLE_LABELS[t.assignedTo?.role]}</Badge>}
                {!isHospitalAdmin && t.assignedBy && <span className="text-xs text-ink-500">from {t.assignedBy.name}</span>}
              </div>
            </div>
            <div className="flex items-center gap-1">
              {t.status === 'open' && <button className="btn btn-outline btn-sm" onClick={() => setStatus(t, 'in_progress')}>Start</button>}
              {t.status !== 'done' && <button className="btn btn-primary btn-sm" onClick={() => setStatus(t, 'done')}><CheckCircle2 className="h-4 w-4" /> Done</button>}
              {t.status === 'done' && <button className="btn btn-outline btn-sm" onClick={() => setStatus(t, 'open')}>Reopen</button>}
              {isHospitalAdmin && <button className="btn btn-ghost btn-sm text-red-600" title="Delete" onClick={() => setDel(t)}><Trash2 className="h-4 w-4" /></button>}
            </div>
          </div>
        ))}
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Assign a task"
        footer={<><button className="btn btn-outline" onClick={() => setOpen(false)}>Cancel</button><button className="btn btn-primary" onClick={create} disabled={saving}>{saving && <Spinner className="h-4 w-4 text-white" />}Assign</button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input className="sm:col-span-2" label="Title *" value={f.title} error={errors.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Weekly expiry check" maxLength={100} />
          <SearchableSelect
            label="Assign to *"
            value={f.assignedTo}
            error={errors.assignedTo}
            options={(staff.data || []).map((u) => ({ value: u._id, label: `${u.name} (${ROLE_LABELS[u.role] || u.role})` }))}
            onChange={(val) => {
              setF({ ...f, assignedTo: val });
              if (errors.assignedTo) setErrors((prev) => ({ ...prev, assignedTo: '' }));
            }}
            placeholder="Select staff member…"
          />
          <Input label="Due date" type="date" min={toInputDate(new Date())} value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
          <SearchableSelect
            label="Type"
            value={f.kind}
            options={Object.entries(KINDS).map(([k, l]) => ({ value: k, label: l }))}
            onChange={(val) => setF({ ...f, kind: val })}
          />
          <SearchableSelect
            label="Priority"
            value={f.priority}
            options={[{ value: 'low', label: 'Low' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'High' }]}
            onChange={(val) => setF({ ...f, priority: val })}
          />
          <Textarea className="sm:col-span-2" label="Details" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={500} />
        </div>
      </Modal>
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} onConfirm={remove} danger title="Delete task?" confirmText="Delete" message={`Delete "${del?.title}"?`} />
    </>
  );
}
