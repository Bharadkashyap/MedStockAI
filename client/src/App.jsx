import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import { PageLoader } from './components/ui';
import Login from './pages/authentication/Login';
import Register from './pages/authentication/Register';
import ResetPassword from './pages/authentication/ResetPassword';
import Dashboard from './pages/dashboard/Dashboard';
import Medicines from './pages/inventory/Medicines';
import Categories from './pages/inventory/Categories';
import Inventory from './pages/inventory/Inventory';
import StockOperations from './pages/inventory/StockOperations';
import Billing from './pages/billing/Billing';
import Sales from './pages/billing/Sales';
import Expiry from './pages/inventory/Expiry';
import LowStock from './pages/inventory/LowStock';
import Suppliers from './pages/procurement/Suppliers';
import PurchaseOrders from './pages/procurement/PurchaseOrders';
import AIInsights from './pages/reports/AIInsights';
import Reports from './pages/reports/Reports';
import Staff from './pages/hospital/Staff';
import Transactions from './pages/inventory/Transactions';
import Notifications from './pages/hospital/Notifications';
import Profile from './pages/hospital/Profile';
// multi-hospital pages
import Hospitals from './pages/admin/Hospitals';
import AdminUsers from './pages/admin/AdminUsers';
import SystemInventory from './pages/admin/SystemInventory';
import SystemRequests from './pages/admin/SystemRequests';
import SystemSettings from './pages/admin/SystemSettings';
import SystemErrors from './pages/admin/SystemErrors';
import AuditLogs from './pages/reports/AuditLogs';
import HospitalProfile from './pages/hospital/HospitalProfile';
import BloodInventory from './pages/blood/BloodInventory';
import Network from './pages/exchange/Network';
import Requests from './pages/exchange/Requests';
import Exchange from './pages/exchange/Exchange';
import SystemExchange from './pages/admin/SystemExchange';
import Approvals from './pages/exchange/Approvals';
import Disposals from './pages/inventory/Disposals';
import StockCounts from './pages/inventory/StockCounts';
import Scan from './pages/inventory/Scan';
import Tasks from './pages/hospital/Tasks';

// Redirects to /login when logged out. `roles` limits a group of pages to certain roles (the API enforces the same rules).
function Protected({ roles }) {
  const { user, loading } = useAuth();
  if (loading) return <PageLoader text="Checking your session…" />;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return <Outlet />;
}

const SA = ['super_admin'], HA = ['hospital_admin'], PH = ['pharmacist'], BB = ['blood_bank_staff'];
const HOSP = ['hospital_admin', 'pharmacist', 'blood_bank_staff'];

export default function App() {
  const { user, loading } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={!loading && user ? <Navigate to="/" replace /> : <Login />} />
      <Route path="/register" element={!loading && user ? <Navigate to="/" replace /> : <Register />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route element={<Protected />}>
        <Route element={<Layout />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/audit" element={<AuditLogs />} />

          {/* Super Admin */}
          <Route element={<Protected roles={SA} />}>
            <Route path="/hospitals" element={<Hospitals />} />
            <Route path="/admin-users" element={<AdminUsers />} />
            <Route path="/system-inventory" element={<SystemInventory />} />
            <Route path="/system-requests" element={<SystemRequests />} />
            <Route path="/system-exchange" element={<SystemExchange />} />
            <Route path="/system-settings" element={<SystemSettings />} />
            <Route path="/system-errors" element={<SystemErrors />} />
          </Route>

          {/* every hospital role */}
          <Route element={<Protected roles={HOSP} />}>
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/requests" element={<Requests />} />
            <Route path="/exchange" element={<Exchange />} />
            <Route path="/scan" element={<Scan />} />
            <Route path="/tasks" element={<Tasks />} />
            <Route path="/reports" element={<Reports />} />
          </Route>

          {/* medicine side: Hospital Admin (view / approve) + Pharmacist (operate) */}
          <Route element={<Protected roles={['hospital_admin', 'pharmacist']} />}>
            <Route path="/medicines" element={<Medicines />} />
            <Route path="/inventory" element={<Inventory />} />
            <Route path="/stock" element={<StockOperations />} />
            <Route path="/expiry" element={<Expiry />} />
            <Route path="/low-stock" element={<LowStock />} />
            <Route path="/sales" element={<Sales />} />
            <Route path="/transactions" element={<Transactions />} />
            <Route path="/suppliers" element={<Suppliers />} />
            <Route path="/purchase-orders" element={<PurchaseOrders />} />
            <Route path="/ai" element={<AIInsights />} />
            <Route path="/network" element={<Network />} />
          </Route>

          {/* blood side: Hospital Admin (view / approve) + Blood Bank Staff (operate) */}
          <Route element={<Protected roles={['hospital_admin', 'blood_bank_staff']} />}>
            <Route path="/blood" element={<BloodInventory />} />
            <Route path="/blood/network" element={<Network />} />
          </Route>

          <Route element={<Protected roles={PH} />}>
            <Route path="/categories" element={<Categories />} />
            <Route path="/billing" element={<Billing />} />
          </Route>
          <Route element={<Protected roles={['pharmacist', 'blood_bank_staff']} />}>
            <Route path="/disposals" element={<Disposals />} />
            <Route path="/counts" element={<StockCounts />} />
          </Route>
          <Route element={<Protected roles={HA} />}>
            <Route path="/staff" element={<Staff />} />
            <Route path="/approvals" element={<Approvals />} />
            <Route path="/hospital" element={<HospitalProfile />} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
