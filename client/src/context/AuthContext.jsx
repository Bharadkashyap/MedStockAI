import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import api from '../api/client';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(!!localStorage.getItem('medstock_token'));

  const loadSettings = useCallback(async () => {
    try {
      setSettings((await api.get('/settings')).data.data);
    } catch {
      setSettings(null); /* Super Admin has no hospital settings */
    }
  }, []);

  useEffect(() => {
    if (!localStorage.getItem('medstock_token')) return;
    (async () => {
      try {
        const me = (await api.get('/auth/me')).data.data;
        setUser(me);
        if (me.role !== 'super_admin') await loadSettings(); // the Super Admin has no hospital settings
      } catch {
        localStorage.removeItem('medstock_token');
      } finally {
        setLoading(false);
      }
    })();
  }, [loadSettings]);

  const login = async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    if (data.data?.otpRequired || data.data?.twoFactorRequired) {
      return data.data;
    }
    if (data.data?.token) {
      localStorage.setItem('medstock_token', data.data.token);
      setUser(data.data.user);
      if (data.data.user.role !== 'super_admin') await loadSettings();
      return data.data.user;
    }
    return data.data;
  };

  const verifyTotp = async ({ tempToken, code, recoveryCode }) => {
    const { data } = await api.post('/auth/verify-totp', { tempToken, code, recoveryCode });
    localStorage.setItem('medstock_token', data.data.token);
    setUser(data.data.user);
    if (data.data.user.role !== 'super_admin') await loadSettings();
    return data.data;
  };

  const verifyOtp = async ({ tempToken, otp, email, deferCommit = false }) => {
    const { data } = await api.post('/auth/verify-otp', { tempToken, otp, email });
    const commit = async () => {
      localStorage.setItem('medstock_token', data.data.token);
      setUser(data.data.user);
      if (data.data.user.role !== 'super_admin') await loadSettings();
      return data.data.user;
    };
    if (deferCommit) {
      return { user: data.data.user, token: data.data.token, commit };
    }
    return await commit();
  };

  const resendOtp = async ({ tempToken, email }) => {
    const { data } = await api.post('/auth/resend-otp', { tempToken, email });
    return data.data;
  };

  const logout = () => {
    localStorage.removeItem('medstock_token');
    setUser(null);
    setSettings(null);
  };

  const role = user?.role;
  const isSuper = role === 'super_admin';
  const isHospitalAdmin = role === 'hospital_admin';
  const isPharmacist = role === 'pharmacist';
  const isBlood = role === 'blood_bank_staff';
  const isAdmin = isHospitalAdmin; // "admin" of the hospital (approvals, staff, reports)
  const can = (perm) =>
    ({
      addMedicines: isPharmacist,
      stockIn: isPharmacist,
      billing: isPharmacist,
      stockOut: isHospitalAdmin,
    }[perm] ?? false);

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        settings,
        loadSettings,
        loading,
        login,
        verifyOtp,
        verifyTotp,
        resendOtp,
        logout,
        isAdmin,
        can,
        role,
        isSuper,
        isHospitalAdmin,
        isPharmacist,
        isBlood,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
