import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import { PageLoader } from './components/ui';
import Login from './pages/Login';
import Register from './pages/Register';
import ResetPassword from './pages/ResetPassword';
import Dashboard from './pages/Dashboard';
import Medicines from './pages/Medicines';
import Categories from './pages/Categories';
import Inventory from './pages/Inventory';
import StockOperations from './pages/StockOperations';
import Billing from './pages/Billing';
import Sales from './pages/Sales';
import Expiry from './pages/Expiry';
import LowStock from './pages/LowStock';
import Suppliers from './pages/Suppliers';
import PurchaseOrders from './pages/PurchaseOrders';
import AIInsights from './pages/AIInsights';
import Reports from './pages/Reports';
import Staff from './pages/Staff';
import Transactions from './pages/Transactions';
import Notifications from './pages/Notifications';
import Profile from './pages/Profile';
// multi-hospital pages
import Hospitals from './pages/Hospitals';
import AdminUsers from './pages/AdminUsers';
import SystemInventory from './pages/SystemInventory';
import SystemRequests from './pages/SystemRequests';
import SystemSettings from './pages/SystemSettings';
import SystemErrors from './pages/SystemErrors';
import AuditLogs from './pages/AuditLogs';
import HospitalProfile from './pages/HospitalProfile';
import BloodInventory from './pages/BloodInventory';
import Network from './pages/Network';
import Requests from './pages/Requests';
import Exchange from './pages/Exchange';
import SystemExchange from './pages/SystemExchange';
import Approvals from './pages/Approvals';
import Disposals from './pages/Disposals';
import StockCounts from './pages/StockCounts';
import Scan from './pages/Scan';
import Tasks from './pages/Tasks';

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
