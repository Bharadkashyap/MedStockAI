import {
  AlertTriangle, ArrowLeftRight, Bell, BarChart3, Boxes, Building2, CalendarClock, ClipboardCheck, ClipboardList, Droplets, HeartPulse, History,
  LayoutDashboard, ListChecks, PackagePlus, Pill, ReceiptText, ScanLine, ScrollText, Search, Settings, Share2, ShieldCheck, ShieldAlert, Sparkles, Tags, Trash2, Truck, UserCog, Users,
  Cross,
} from 'lucide-react';

// Sidebar menu per role. Every `to` must exist as a route in App.jsx and be allowed for that role there.
// This is only navigation: the API (server/routes/index.js) and the route guards in App.jsx enforce access.
// Shared sections keep the wording identical across roles so the same feature always has the same name.

const dashboard = (label) => ({ title: 'Overview', items: [{ to: '/', label, icon: LayoutDashboard, end: true }] });
const account = (extra = []) => ({
  title: 'Account',
  items: [...extra, { to: '/notifications', label: 'Notifications', icon: Bell }, { to: '/audit', label: 'Audit Logs', icon: ScrollText }, { to: '/profile', label: 'Profile & Settings', icon: UserCog }],
});
// Items every hospital role shares for its own medicine or blood work
const EMERGENCY_EXCHANGE = { to: '/exchange', label: 'Emergency Resource Exchange', icon: HeartPulse };

export const NAV_BY_ROLE = {
  super_admin: [
    dashboard('Platform Dashboard'),
    { title: 'Organisation', items: [{ to: '/hospitals', label: 'Hospitals', icon: Building2 }, { to: '/admin-users', label: 'Users & Roles', icon: ShieldCheck }] },
    { title: 'Monitoring', items: [{ to: '/system-exchange', label: 'Resource Exchange', icon: HeartPulse }, { to: '/system-errors', label: 'System Health & Errors', icon: ShieldAlert }] },
    { title: 'System', items: [{ to: '/system-settings', label: 'System Settings', icon: Settings }, { to: '/audit', label: 'Audit Logs', icon: ScrollText }] },
  ],

  hospital_admin: [
    dashboard('Dashboard'),
    { title: 'Approvals', items: [
      { to: '/approvals', label: 'Approvals', icon: ClipboardCheck },
      { to: '/requests', label: 'Direct Requests', icon: Share2 },
    ] },
    { title: 'Resource sharing', items: [EMERGENCY_EXCHANGE] },
    { title: 'Medicine inventory', items: [
      { to: '/medicines', label: 'Medicines', icon: Pill },
      { to: '/inventory', label: 'Batch Inventory', icon: Boxes },
      { to: '/expiry', label: 'Expiry Tracking', icon: CalendarClock },
      { to: '/low-stock', label: 'Low Stock', icon: AlertTriangle },
      { to: '/transactions', label: 'Stock Transactions', icon: ArrowLeftRight },
      { to: '/scan', label: 'Scan QR / Barcode', icon: ScanLine },
    ] },
    { title: 'Blood bank', items: [{ to: '/blood', label: 'Blood Inventory', icon: Droplets }] },
    { title: 'Procurement & sales', items: [
      { to: '/suppliers', label: 'Suppliers', icon: Truck },
      { to: '/purchase-orders', label: 'Purchase Orders', icon: ClipboardList },
      { to: '/sales', label: 'Sales History', icon: History },
    ] },
    { title: 'Insights & reports', items: [
      { to: '/ai', label: 'AI Insights', icon: Sparkles, badge: 'AI' },
      { to: '/reports', label: 'Reports & Analytics', icon: BarChart3 },
    ] },
    { title: 'Hospital', items: [
      { to: '/staff', label: 'Staff Management', icon: Users },
      { to: '/tasks', label: 'Tasks', icon: ListChecks },
      { to: '/hospital', label: 'Hospital Profile', icon: Cross },
    ] },
    account(),
  ],

  pharmacist: [
    dashboard('Dashboard'),
    { title: 'Medicine inventory', items: [
      { to: '/medicines', label: 'Medicines', icon: Pill },
      { to: '/inventory', label: 'Batch Inventory', icon: Boxes },
      { to: '/categories', label: 'Categories', icon: Tags },
      { to: '/expiry', label: 'Expiry Tracking', icon: CalendarClock },
      { to: '/low-stock', label: 'Low Stock', icon: AlertTriangle },
      { to: '/transactions', label: 'Stock Transactions', icon: ArrowLeftRight },
    ] },
    { title: 'Stock operations', items: [
      { to: '/stock', label: 'Stock In', icon: PackagePlus },
      { to: '/counts', label: 'Physical Stock Count', icon: ClipboardCheck },
      { to: '/disposals', label: 'Disposals & Write-offs', icon: Trash2 },
      { to: '/scan', label: 'Scan QR / Barcode', icon: ScanLine },
    ] },
    { title: 'Billing & sales', items: [
      { to: '/billing', label: 'New Bill', icon: ReceiptText },
      { to: '/sales', label: 'Sales History', icon: History },
    ] },
    { title: 'Procurement', items: [
      { to: '/suppliers', label: 'Suppliers', icon: Truck },
      { to: '/purchase-orders', label: 'Purchase Orders', icon: ClipboardList },
      { to: '/ai', label: 'AI Insights', icon: Sparkles, badge: 'AI' },
    ] },
    { title: 'Resource sharing', items: [
      { to: '/network', label: 'Find Medicine', icon: Search },
      EMERGENCY_EXCHANGE,
      { to: '/requests', label: 'My Requests', icon: Share2 },
    ] },
    { title: 'Workspace', items: [
      { to: '/tasks', label: 'My Tasks', icon: ListChecks },
      { to: '/reports', label: 'Reports', icon: BarChart3 },
    ] },
    account(),
  ],

  blood_bank_staff: [
    dashboard('Dashboard'),
    { title: 'Blood bank', items: [
      { to: '/blood', label: 'Blood Inventory', icon: Droplets },
      { to: '/scan', label: 'Scan Unit', icon: ScanLine },
      { to: '/counts', label: 'Physical Count', icon: ClipboardCheck },
      { to: '/disposals', label: 'Quarantine & Disposal', icon: Trash2 },
    ] },
    { title: 'Resource sharing', items: [
      { to: '/blood/network', label: 'Find Blood', icon: Search },
      EMERGENCY_EXCHANGE,
      { to: '/requests', label: 'Blood Requests', icon: Share2 },
    ] },
    { title: 'Workspace', items: [
      { to: '/tasks', label: 'My Tasks', icon: ListChecks },
      { to: '/reports', label: 'Reports', icon: BarChart3 },
    ] },
    account(),
  ],
};

export const navForRole = (role) => NAV_BY_ROLE[role] || [];
