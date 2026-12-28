import { useState } from 'react';
import { Pencil, Plus, Tags, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import DataTable from '../../components/DataTable';
import Modal, { ConfirmDialog } from '../../components/Modal';
import { Input, PageHeader, Spinner, Textarea } from '../../components/ui';
import { fmtDate } from '../../utils/format';
import { validateGeneralName } from '../../utils/validation';

export default function Categories() {
  const { data, loading, reload } = useFetch('/categories');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: '', description: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [del, setDel] = useState(null);

  const open = (c) => { setEditing(c || {}); setForm({ name: c?.name || '', description: c?.description || '' }); setError(''); };
  const save = async () => {
    const err = validateGeneralName(form.name, 'Category name', { required: true, max: 50 });
    if (err) return setError(err);
    setError('');
    setSaving(true);
    try {
      const payload = { name: form.name.trim(), description: form.description?.trim() || undefined };
      if (editing._id) await api.put(`/categories/${editing._id}`, payload); else await api.post('/categories', payload);
      toast.success(editing._id ? 'Category updated' : 'Category created');
      setEditing(null); reload();
    } catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };
  const remove = async () => {
    try { await api.delete(`/categories/${del._id}`); toast.success('Category deleted'); reload(); } catch (e) { toast.error(errMsg(e)); }
    setDel(null);
  };

  const columns = [
    { key: 'name', header: 'Category', cell: (c) => <span className="font-semibold">{c.name}</span> },
    { key: 'description', header: 'Description' },
    { key: 'medicineCount', header: 'Medicines', align: 'right' },
    { key: 'createdAt', header: 'Created', accessor: (c) => c.createdAt, cell: (c) => fmtDate(c.createdAt) },
    { key: 'a', header: '', sortable: false, noExport: true, cell: (c) => (
      <div className="flex justify-end gap-1"><button className="btn btn-ghost btn-sm" onClick={() => open(c)}><Pencil className="h-4 w-4" /></button><button className="btn btn-ghost btn-sm text-red-600" onClick={() => setDel(c)}><Trash2 className="h-4 w-4" /></button></div>) },
  ];

  return (
    <>
      <PageHeader title="Categories" subtitle="Group medicines to make searching and reporting easier." actions={<button className="btn btn-primary" onClick={() => open()}><Plus className="h-4 w-4" /> Add category</button>} />
      <DataTable columns={columns} rows={data || []} loading={loading} emptyTitle="No categories" emptyText="Create categories such as Antibiotics or Vitamins." exportName="categories" />
      <Modal open={!!editing} onClose={() => setEditing(null)} size="sm" title={editing?._id ? 'Edit category' : 'Add category'}
        footer={<><button className="btn btn-outline" onClick={() => setEditing(null)}>Cancel</button><button className="btn btn-primary" onClick={save} disabled={saving}>{saving && <Spinner className="h-4 w-4 text-white" />}Save category</button></>}>
        <div className="space-y-4">
          <Input
            label="Name *"
            value={form.name}
            error={error}
            onChange={(e) => {
              setForm({ ...form, name: e.target.value });
              if (error) setError('');
            }}
            placeholder="e.g. Antibiotics"
            maxLength={50}
          />
          <Textarea label="Description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={200} />
        </div>
      </Modal>
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} onConfirm={remove} danger title="Delete category?" confirmText="Delete" message={`Delete “${del?.name}”? Categories that still contain medicines cannot be deleted.`} />
    </>
  );
}
