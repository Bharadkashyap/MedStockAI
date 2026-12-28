import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Cross } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { Checkbox, Input, Spinner, SearchableSelect } from '../../components/ui';
import StateCitySelect from '../../components/StateCitySelect';
import {
  validateFirstName,
  validateLastName,
  validateGeneralName,
  validateMobile,
  validatePinCode,
  validateEmail,
  validatePassword,
  validateAddressLine1,
  validateAddressLine2,
  handleNumericKeyDown,
  sanitizeDigits,
  sanitizeLetters,
} from '../../utils/validation';

const TYPES = ['Government', 'Private', 'Trust / Charitable', 'Medical College', 'Clinic / Nursing home'];
const H0 = {
  name: '',
  registrationNumber: '',
  type: 'Private',
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: '',
  pincode: '',
  phone: '',
  email: '',
  hasBloodBank: true,
};
const A0 = { firstName: '', lastName: '', email: '', phone: '', password: '' };

export default function Register() {
  const [h, setH] = useState(H0);
  const [a, setA] = useState(A0);
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  // Field validation handler that updates errors in real-time
  const validateField = (field, value, allFields = { h, a }) => {
    let err = '';
    switch (field) {
      case 'hname':
        err = validateGeneralName(value, 'Hospital name', { required: true, max: 100 });
        break;
      case 'haddress1':
        err = validateAddressLine1(value, 'Address Line 1', { required: true, max: 150 });
        break;
      case 'haddress2':
        err = validateAddressLine2(value, 'Address Line 2', { max: 150 });
        break;
      case 'hpincode':
        err = validatePinCode(value, 'Pincode', { required: true });
        break;
      case 'hphone':
        err = value ? validateMobile(value, 'Hospital phone', { required: false }) : '';
        break;
      case 'hemail':
        err = value ? validateEmail(value, 'Hospital email', { required: false }) : '';
        break;
      case 'hstate':
        err = !value ? 'Please select a state' : '';
        break;
      case 'hcity':
        err = !value ? 'Please select a city' : '';
        break;
      case 'afirstName':
        err = validateFirstName(value, { required: true, max: 25 });
        break;
      case 'alastName':
        err = validateLastName(value, { required: true, max: 25 });
        break;
      case 'aphone':
        err = value ? validateMobile(value, 'Admin mobile number', { required: false }) : '';
        break;
      case 'aemail':
        err = validateEmail(value, 'Admin email', { required: true });
        break;
      case 'apass':
        err = validatePassword(value, 'Password', { min: 6, required: true });
        break;
      default:
        break;
    }

    setErrors((prev) => {
      const next = { ...prev };
      if (err) next[field] = err;
      else delete next[field];
      return next;
    });
    return err;
  };

  const handleHChange = (field, key) => (e) => {
    let val = e.target.value;
    if (key === 'pincode' || key === 'phone') {
      val = sanitizeDigits(val);
      if (key === 'pincode') val = val.slice(0, 6);
      if (key === 'phone') val = val.slice(0, 10);
    }
    const updatedH = { ...h, [key]: val };
    setH(updatedH);
    if (touched[field]) {
      validateField(field, val, { h: updatedH, a });
    }
  };

  const handleAChange = (field, key) => (e) => {
    let val = e.target.value;
    if (key === 'firstName' || key === 'lastName') {
      val = sanitizeLetters(val).slice(0, 25);
    }
    if (key === 'phone') {
      val = sanitizeDigits(val).slice(0, 10);
    }
    const updatedA = { ...a, [key]: val };
    setA(updatedA);
    if (touched[field]) {
      validateField(field, val, { h, a: updatedA });
    }
  };

  const handleBlur = (field, val) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    validateField(field, val);
  };

  const submit = async (e) => {
    e.preventDefault();
    const er = {};

    const e1 = validateField('hname', h.name); if (e1) er.hname = e1;
    const e2 = validateField('haddress1', h.addressLine1); if (e2) er.haddress1 = e2;
    const e3 = validateField('haddress2', h.addressLine2); if (e3) er.haddress2 = e3;
    const e4 = validateField('hstate', h.state); if (e4) er.hstate = e4;
    const e5 = validateField('hcity', h.city); if (e5) er.hcity = e5;
    const e6 = validateField('hpincode', h.pincode); if (e6) er.hpincode = e6;
    const e7 = validateField('hphone', h.phone); if (e7) er.hphone = e7;
    const e8 = validateField('hemail', h.email); if (e8) er.hemail = e8;

    const e9 = validateField('afirstName', a.firstName); if (e9) er.afirstName = e9;
    const e10 = validateField('alastName', a.lastName); if (e10) er.alastName = e10;
    const e11 = validateField('aphone', a.phone); if (e11) er.aphone = e11;
    const e12 = validateField('aemail', a.email); if (e12) er.aemail = e12;
    const e13 = validateField('apass', a.password); if (e13) er.apass = e13;

    // Mark all as touched
    setTouched({
      hname: true, haddress1: true, haddress2: true, hstate: true, hcity: true,
      hpincode: true, hphone: true, hemail: true, afirstName: true, alastName: true,
      aphone: true, aemail: true, apass: true,
    });
    setErrors(er);

    if (Object.keys(er).length) {
      toast.error('Please fix the errors in the form before submitting');
      return;
    }

    setBusy(true);
    try {
      const adminPayload = {
        name: `${a.firstName.trim()} ${a.lastName.trim()}`.trim(),
        email: a.email.trim(),
        phone: a.phone ? a.phone.trim() : undefined,
        password: a.password,
      };
      const hospitalPayload = {
        ...h,
        name: h.name.trim(),
        addressLine1: h.addressLine1.trim(),
        addressLine2: h.addressLine2 ? h.addressLine2.trim() : '',
        address: [h.addressLine1.trim(), h.addressLine2?.trim()].filter(Boolean).join(', '),
        pincode: h.pincode.trim(),
        phone: h.phone ? h.phone.trim() : undefined,
        email: h.email ? h.email.trim() : undefined,
      };

      const r = await api.post('/auth/register-hospital', { hospital: hospitalPayload, admin: adminPayload });
      setDone(r.data.data);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const logo = (
    <div className="mb-8 flex items-center gap-2.5">
      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-grad-fusion text-white shadow-sm ring-1 ring-inset ring-white/50">
        <Cross className="h-5 w-5" strokeWidth={3} />
      </div>
      <p className="text-lg font-bold text-ink-900">
        MedStock <span className="text-brand-600">AI</span>
      </p>
    </div>
  );

  if (done) {
    return (
      <div className="pastel-canvas flex min-h-screen items-center justify-center p-6">
        <div className="card w-full max-w-md border-lavender-200 p-8 text-center shadow-dropdown">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-success-50 text-success-500 ring-1 ring-inset ring-success-200">
            <CheckCircle2 className="h-8 w-8" />
          </div>
          <h1 className="text-2xl font-extrabold text-ink-900">Registration submitted</h1>
          <p className="mt-2 text-sm text-ink-600">
            Your hospital code is <b>{done.code}</b>. The Super Admin will verify your details and approve the registration. You can sign in as soon as it is approved.
          </p>
          <Link to="/login" className="btn btn-primary mt-6">Back to sign in</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="pastel-canvas flex min-h-screen justify-center p-6 sm:p-10">
      <form onSubmit={submit} className="w-full max-w-2xl" noValidate>
        {logo}
        <h1 className="text-2xl font-extrabold text-ink-900">Register your hospital</h1>
        <p className="mb-7 mt-1 text-sm text-ink-500">
          Join the MedStock AI network. A Super Admin reviews every registration before it goes live.
        </p>

        {/* Hospital Card */}
        <div className="card mb-5 p-5">
          <h2 className="mb-4 font-bold text-ink-800">Hospital Details</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              className="sm:col-span-2"
              label="Hospital name *"
              value={h.name}
              error={errors.hname}
              placeholder="e.g. Apex Multispeciality Hospital"
              onChange={handleHChange('hname', 'name')}
              onBlur={() => handleBlur('hname', h.name)}
              maxLength={100}
            />

            <Input
              label="Registration / licence number"
              value={h.registrationNumber}
              placeholder="e.g. HOSP-REG-2024-001"
              onChange={handleHChange('hreg', 'registrationNumber')}
              maxLength={50}
            />

            <SearchableSelect
              label="Hospital Type"
              value={h.type}
              options={TYPES}
              onChange={(val) => setH((prev) => ({ ...prev, type: val }))}
              placeholder="Select hospital type..."
            />

            {/* Address Line 1 (Required) */}
            <Input
              className="sm:col-span-2"
              label="Address Line 1 *"
              value={h.addressLine1}
              error={errors.haddress1}
              placeholder="House / Building No., Street Name, Main Road"
              onChange={handleHChange('haddress1', 'addressLine1')}
              onBlur={() => handleBlur('haddress1', h.addressLine1)}
              maxLength={150}
            />

            {/* Address Line 2 (Optional) */}
            <Input
              className="sm:col-span-2"
              label="Address Line 2 (Optional)"
              value={h.addressLine2}
              error={errors.haddress2}
              placeholder="Area, Landmark, Suite, Floor"
              onChange={handleHChange('haddress2', 'addressLine2')}
              onBlur={() => handleBlur('haddress2', h.addressLine2)}
              maxLength={150}
            />

            {/* Searchable State & City Select */}
            <StateCitySelect
              className="sm:col-span-2"
              state={h.state}
              city={h.city}
              onChange={({ state, city }) => {
                setH((prev) => ({ ...prev, state, city }));
                if (state) validateField('hstate', state);
                if (city) validateField('hcity', city);
              }}
              stateError={errors.hstate}
              cityError={errors.hcity}
              required
            />

            <Input
              label="Pincode (6 digits) *"
              value={h.pincode}
              error={errors.hpincode}
              placeholder="e.g. 360001"
              onKeyDown={handleNumericKeyDown}
              onChange={handleHChange('hpincode', 'pincode')}
              onBlur={() => handleBlur('hpincode', h.pincode)}
              maxLength={6}
            />

            <Input
              label="Hospital Phone"
              value={h.phone}
              error={errors.hphone}
              placeholder="10-digit phone number"
              onKeyDown={handleNumericKeyDown}
              onChange={handleHChange('hphone', 'phone')}
              onBlur={() => handleBlur('hphone', h.phone)}
              maxLength={10}
            />

            <Input
              className="sm:col-span-2"
              label="Hospital email"
              type="email"
              value={h.email}
              error={errors.hemail}
              placeholder="contact@hospital.org"
              onChange={handleHChange('hemail', 'email')}
              onBlur={() => handleBlur('hemail', h.email)}
            />

            <div className="sm:col-span-2">
              <Checkbox
                label="We run a blood bank (eligible for emergency blood coordination)"
                checked={h.hasBloodBank}
                onChange={(e) => setH({ ...h, hasBloodBank: e.target.checked })}
              />
            </div>
          </div>
        </div>

        {/* Hospital Admin Account Card */}
        <div className="card p-5">
          <h2 className="mb-1 font-bold text-ink-800">Hospital Admin Account</h2>
          <p className="mb-4 text-xs text-ink-500">
            This administrator manages the hospital and creates Pharmacist and Blood Bank staff accounts.
          </p>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="First Name *"
              value={a.firstName}
              error={errors.afirstName}
              placeholder="Letters only (max 25)"
              onChange={handleAChange('afirstName', 'firstName')}
              onBlur={() => handleBlur('afirstName', a.firstName)}
              maxLength={25}
            />

            <Input
              label="Last Name *"
              value={a.lastName}
              error={errors.alastName}
              placeholder="Letters only (max 25)"
              onChange={handleAChange('alastName', 'lastName')}
              onBlur={() => handleBlur('alastName', a.lastName)}
              maxLength={25}
            />

            <Input
              label="Admin Mobile (10 digits)"
              value={a.phone}
              error={errors.aphone}
              placeholder="e.g. 9876543210"
              onKeyDown={handleNumericKeyDown}
              onChange={handleAChange('aphone', 'phone')}
              onBlur={() => handleBlur('aphone', a.phone)}
              maxLength={10}
            />

            <Input
              label="Admin Email *"
              type="email"
              autoComplete="username"
              value={a.email}
              error={errors.aemail}
              placeholder="admin@hospital.org"
              onChange={handleAChange('aemail', 'email')}
              onBlur={() => handleBlur('aemail', a.email)}
            />

            <Input
              className="sm:col-span-2"
              label="Password *"
              type="password"
              autoComplete="new-password"
              value={a.password}
              error={errors.apass}
              hint="Minimum 6 characters."
              onChange={handleAChange('apass', 'password')}
              onBlur={() => handleBlur('apass', a.password)}
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={busy}
          className="btn btn-primary mt-6 w-full py-2.5"
        >
          {busy ? (
            <Spinner className="h-4 w-4 text-white" />
          ) : (
            <>
              Submit registration <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>

        <p className="mt-4 text-center text-sm text-ink-500">
          Already registered?{' '}
          <Link to="/login" className="font-semibold text-brand-600 hover:text-brand-700">
            Sign in
          </Link>
        </p>
      </form>
    </div>
  );
}
