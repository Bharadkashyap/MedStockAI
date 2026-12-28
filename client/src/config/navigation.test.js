// Checks the sidebar configuration against the route table in App.jsx (run: npm test in /client).
// It confirms that every menu link exists, that the role guards on that route allow the role, and that each
// role sees exactly the agreed set of links. The API enforces the same rules; these tests keep the menu honest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NAV_BY_ROLE } from './navigation.js';

const APP = readFileSync(fileURLToPath(new URL('../App.jsx', import.meta.url)), 'utf8').split('\n');
const ALL_ROLES = ['super_admin', 'hospital_admin', 'pharmacist', 'blood_bank_staff'];

// Role arrays declared at the top of App.jsx, e.g. `const SA = ['super_admin'], HA = [...]`
const constants = {};
for (const line of APP) {
  if (!line.startsWith('const ') || !line.includes('[')) continue;
  for (const [, name, list] of line.matchAll(/(\w+) = (\[[^\]]*\])/g)) constants[name] = JSON.parse(list.replace(/'/g, '"'));
}

// Walk the nested <Route> tree and record the roles that may reach each path (null = any signed-in user).
function routeTable() {
  const stack = [];
  const table = {};
  for (const raw of APP) {
    const line = raw.trim();
    if (line.startsWith('</Route>')) { stack.pop(); continue; }
    if (!line.startsWith('<Route')) continue;
    const roleMatch = line.match(/<Protected roles=\{([^}]+)\}/);
    let roles = null;
    if (roleMatch) {
      const expr = roleMatch[1].trim();
      roles = expr.startsWith('[') ? JSON.parse(expr.replace(/'/g, '"')) : constants[expr];
    }
    const selfClosing = line.endsWith('/>');
    const pathMatch = line.match(/path="([^"]+)"/);
    const inherited = stack.map((s) => s).filter(Boolean);
    const effective = [...inherited, roles].filter(Boolean).reduce((acc, r) => (acc === null ? r : acc.filter((x) => r.includes(x))), null);
    if (pathMatch && selfClosing) table[pathMatch[1]] = effective;
    if (!selfClosing) stack.push(roles);
  }
  return table;
}
const ROUTES = routeTable();
const visible = (role) => NAV_BY_ROLE[role].flatMap((g) => g.items.map((i) => i.to));

test('route table was parsed from App.jsx', () => {
  assert.deepEqual(ROUTES['/system-inventory'], ['super_admin']); // still a working page, now a tab of /system-exchange
  assert.ok(ROUTES['/medicines'], 'medicines route found');
  assert.deepEqual(ROUTES['/medicines'], ['hospital_admin', 'pharmacist']);
  assert.deepEqual(ROUTES['/hospitals'], ['super_admin']);
  assert.deepEqual(ROUTES['/blood'], ['hospital_admin', 'blood_bank_staff']);
  assert.equal(ROUTES['/exchange'].length, 3);
});

test('each role sees exactly the agreed menu links', () => {
  const expected = {
    super_admin: ['/', '/hospitals', '/admin-users', '/system-exchange', '/system-errors', '/system-settings', '/audit'],
    hospital_admin: ['/', '/approvals', '/requests', '/exchange', '/medicines', '/inventory', '/expiry', '/low-stock', '/transactions', '/scan', '/blood', '/suppliers', '/purchase-orders', '/sales', '/ai', '/reports', '/staff', '/tasks', '/hospital', '/notifications', '/audit', '/profile'],
    pharmacist: ['/', '/medicines', '/inventory', '/categories', '/expiry', '/low-stock', '/transactions', '/stock', '/counts', '/disposals', '/scan', '/billing', '/sales', '/suppliers', '/purchase-orders', '/ai', '/network', '/exchange', '/requests', '/tasks', '/reports', '/notifications', '/audit', '/profile'],
    blood_bank_staff: ['/', '/blood', '/scan', '/counts', '/disposals', '/blood/network', '/exchange', '/requests', '/tasks', '/reports', '/notifications', '/audit', '/profile'],
  };
  for (const role of ALL_ROLES) assert.deepEqual(visible(role), expected[role], `menu for ${role}`);
});

test('no role has a duplicate link, a group title repeated, or an empty group', () => {
  for (const role of ALL_ROLES) {
    const links = visible(role);
    assert.equal(new Set(links).size, links.length, `duplicate link for ${role}`);
    const titles = NAV_BY_ROLE[role].map((g) => g.title);
    assert.equal(new Set(titles).size, titles.length, `repeated group title for ${role}`);
    for (const g of NAV_BY_ROLE[role]) assert.ok(g.items.length > 0, `empty group ${g.title} for ${role}`);
  }
});

test('every menu link points to a real route that allows that role', () => {
  for (const role of ALL_ROLES) {
    for (const to of visible(role)) {
      assert.ok(to in ROUTES, `${role}: ${to} has no route in App.jsx`);
      const allowed = ROUTES[to];
      assert.ok(allowed === null || allowed.includes(role), `${role}: ${to} is not allowed for this role by App.jsx guards`);
    }
  }
});

test('restricted pages are never shown to roles outside their remit', () => {
  const forbidden = {
    super_admin: ['/exchange', '/requests', '/medicines', '/blood', '/billing', '/notifications', '/system-inventory', '/system-requests'],
    hospital_admin: ['/billing', '/network', '/categories', '/stock', '/counts', '/disposals', '/blood/network'],
    pharmacist: ['/admin-users', '/staff', '/approvals', '/hospital', '/blood', '/hospitals', '/system-exchange'],
    blood_bank_staff: ['/billing', '/medicines', '/sales', '/categories', '/stock', '/inventory', '/network', '/ai', '/suppliers', '/purchase-orders', '/staff', '/admin-users', '/approvals'],
  };
  for (const [role, paths] of Object.entries(forbidden)) {
    for (const p of paths) assert.ok(!visible(role).includes(p), `${role} must not see ${p}`);
  }
});

test('Profile, Notifications and Audit Logs keep one entry per role; Profile is never a Super Admin sidebar link', () => {
  assert.ok(!visible('super_admin').includes('/profile'), 'Super Admin reaches Profile from the account menu');
  assert.ok(!visible('super_admin').includes('/notifications'), 'Super Admin has no notifications');
  for (const role of ['hospital_admin', 'pharmacist', 'blood_bank_staff']) {
    assert.equal(visible(role).filter((p) => p === '/profile').length, 1);
    assert.equal(visible(role).filter((p) => p === '/audit').length, 1);
  }
});
