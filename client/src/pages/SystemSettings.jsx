import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useFetch } from '../api/hooks';
import { Checkbox, Input, Note, PageHeader, PageLoader, Spinner } from '../components/ui';

const TOGGLES = [['notifyOnLowStock', 'Low-stock / out-of-stock alerts (medicines)'], ['notifyOnExpiry', 'Expiry alerts (medicines and blood units)'], ['notifyOnBloodShortage', 'Blood shortage alerts (per blood group)'], ['notifyOnNewRequest', 'Notify a hospital when it receives a new request']];

export default function SystemSettings() {
  const { data, loading, reload } = useFetch('/admin/system-settings');
  const [s, setS] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (data) setS(data); }, [data]);
  if (loading || !s) return <PageLoader />;
  const num = (k) => (e) => setS({ ...s, [k]: e.target.value });
  const save = async () => {
    setSaving(true);
    try { await api.put('/admin/system-settings', s); toast.success('System settings saved'); reload(); } catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };
  return (
    <>
      <PageHeader title="System settings & alerts" subtitle="Defaults for new hospitals, blood alert thresholds and notification rules for the whole network." actions={<button className="btn btn-primary" onClick={save} disabled={saving}>{saving && <Spinner className="h-4 w-4 text-white" />}Save settings</button>} />
      <div className="grid gap-5 xl:grid-cols-2">
        <div className="card space-y-4 p-5">
          <h3 className="font-bold text-ink-800">Defaults for new hospitals</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Near-expiry window (days)" type="number" min="1" value={s.defaultNearExpiryDays} onChange={num('defaultNearExpiryDays')} />
            <Input label="Critical-expiry window (days)" type="number" min="1" value={s.defaultCriticalExpiryDays} onChange={num('defaultCriticalExpiryDays')} />
          </div>
          <Note tone="blue">Each hospital copies these values when it is first set up. Hospital Admins can then change their own medicine alert windows.</Note>
        </div>
        <div className="card space-y-4 p-5">
          <h3 className="font-bold text-ink-800">Blood alert thresholds (all hospitals)</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Low-stock threshold (units per group)" type="number" min="0" value={s.bloodLowStockThreshold} onChange={num('bloodLowStockThreshold')} hint="At or below this many available units, a shortage alert is raised." />
            <Input label="Near-expiry window (days)" type="number" min="1" value={s.bloodNearExpiryDays} onChange={num('bloodNearExpiryDays')} />
          </div>
        </div>
        <div className="card space-y-3 p-5">
          <h3 className="font-bold text-ink-800">Notification rules</h3>
          {TOGGLES.map(([k, l]) => <Checkbox key={k} label={l} checked={!!s[k]} onChange={(e) => setS({ ...s, [k]: e.target.checked })} />)}
        </div>
        <div className="card space-y-4 p-5">
          <h3 className="font-bold text-ink-800">Requests & transfer policy</h3>
          <Input label="Flag a request as overdue after (hours)" type="number" min="1" value={s.pendingRequestAlertHours} onChange={num('pendingRequestAlertHours')} />
          <Checkbox label="Stock transfers need the donor Hospital Admin's final approval" checked disabled readOnly />
          <p className="text-xs text-ink-500">This policy is always on: Pharmacists and Blood Bank Staff can respond to and dispatch requests but can never approve a transfer.</p>
        </div>
      </div>
    </>
  );
}
