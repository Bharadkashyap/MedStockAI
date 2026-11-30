import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Cross } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { Checkbox, Input, Select, Spinner } from '../components/ui';
import StateCitySelect from '../components/StateCitySelect';

const TYPES = ['Government', 'Private', 'Trust / Charitable', 'Medical College', 'Clinic / Nursing home'];
const H0 = { name: '', registrationNumber: '', type: 'Private', address: '', city: '', state: '', pincode: '', phone: '', email: '', hasBloodBank: true };
const A0 = { name: '', email: '', phone: '', password: '' };

export default function Register() {
  const [h, setH] = useState(H0);
  const [a, setA] = useState(A0);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    const er = {};
    if (!h.name.trim()) er.hname = 'Hospital name is required';
    if (h.phone && !/^[0-9+() -]{7,15}$/.test(h.phone.trim())) er.hphone = 'Enter a valid phone number';
    if (h.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(h.email.trim())) er.hemail = 'Enter a valid email';
    if (h.pincode && !/^\d{6}$/.test(h.pincode.trim())) er.hpincode = 'Pincode must be 6 digits';
    if (!h.state) er.hstate = 'Please select a state';
    if (!h.city) er.hcity = 'Please select a city';

    if (!a.name.trim()) er.aname = 'Admin name is required';
    if (!a.email.trim()) er.aemail = 'Admin email is required';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email.trim())) er.aemail = 'Enter a valid email address';
    if (a.phone && !/^[0-9+() -]{7,15}$/.test(a.phone.trim())) er.aphone = 'Enter a valid phone number';
    if (!a.password) er.apass = 'Password is required';
    else if (a.password.length < 6) er.apass = 'Password must be at least 6 characters';

    setErrors(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      const r = await api.post('/auth/register-hospital', { hospital: h, admin: a });
      setDone(r.data.data);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const logo = <div className="mb-8 flex items-center gap-2"><div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-white"><Cross className="h-5 w-5" strokeWidth={3} /></div><p className="text-lg font-extrabold">MedStock <span className="text-teal-600">AI</span></p></div>;

  if (done) return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><CheckCircle2 className="h-8 w-8" /></div>
        <h1 className="text-2xl font-extrabold text-ink-900">Registration submitted</h1>
        <p className="mt-2 text-sm text-ink-600">Your hospital code is <b>{done.code}</b>. The Super Admin will verify your details and approve the registration. You can sign in as soon as it is approved.</p>
        <Link to="/login" className="btn btn-primary mt-6">Back to sign in</Link>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen justify-center p-6 sm:p-10">
      <form onSubmit={submit} className="w-full max-w-2xl" noValidate>
        {logo}
        <h1 className="text-2xl font-extrabold text-ink-900">Register your hospital</h1>
        <p className="mb-7 mt-1 text-sm text-ink-500">Join the MedStock AI network. A Super Admin reviews every registration before it goes live.</p>
        <div className="card mb-5 p-5">
          <h2 className="mb-4 font-bold">Hospital</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input className="sm:col-span-2" label="Hospital name *" value={h.name} error={errors.hname} onChange={(e) => setH({ ...h, name: e.target.value })} />
            <Input label="Registration / licence number" value={h.registrationNumber} onChange={(e) => setH({ ...h, registrationNumber: e.target.value })} />
            <Select label="Type" value={h.type} onChange={(e) => setH({ ...h, type: e.target.value })}>{TYPES.map((t) => <option key={t}>{t}</option>)}</Select>
            <Input className="sm:col-span-2" label="Address" value={h.address} onChange={(e) => setH({ ...h, address: e.target.value })} />
            <StateCitySelect
              className="sm:col-span-2"
              state={h.state}
              city={h.city}
              onChange={({ state, city }) => setH((prev) => ({ ...prev, state, city }))}
              stateError={errors.hstate}
              cityError={errors.hcity}
              required
            />
            <Input label="Pincode" value={h.pincode} error={errors.hpincode} onChange={(e) => setH({ ...h, pincode: e.target.value })} />
            <Input label="Phone" value={h.phone} error={errors.hphone} onChange={(e) => setH({ ...h, phone: e.target.value })} />
            <Input className="sm:col-span-2" label="Hospital email" type="email" value={h.email} error={errors.hemail} onChange={(e) => setH({ ...h, email: e.target.value })} />
            <div className="sm:col-span-2"><Checkbox label="We run a blood bank" checked={h.hasBloodBank} onChange={(e) => setH({ ...h, hasBloodBank: e.target.checked })} /></div>
          </div>
        </div>
        <div className="card p-5">
          <h2 className="mb-1 font-bold">Hospital Admin account</h2>
          <p className="mb-4 text-xs text-ink-500">This person manages the hospital and creates the Pharmacist and Blood Bank accounts.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Full name *" value={a.name} error={errors.aname} onChange={(e) => setA({ ...a, name: e.target.value })} />
            <Input label="Phone" value={a.phone} error={errors.aphone} onChange={(e) => setA({ ...a, phone: e.target.value })} />
            <Input label="Email *" type="email" autoComplete="username" value={a.email} error={errors.aemail} onChange={(e) => setA({ ...a, email: e.target.value })} />
            <Input label="Password *" type="password" autoComplete="new-password" value={a.password} error={errors.apass} onChange={(e) => setA({ ...a, password: e.target.value })} />
          </div>
        </div>
        <button type="submit" disabled={busy} className="btn btn-primary mt-6 w-full py-2.5">{busy ? <Spinner className="h-4 w-4 text-white" /> : <>Submit registration <ArrowRight className="h-4 w-4" /></>}</button>
        <p className="mt-4 text-center text-sm text-ink-500">Already registered? <Link to="/login" className="font-semibold text-brand-600">Sign in</Link></p>
      </form>
    </div>
  );
}
