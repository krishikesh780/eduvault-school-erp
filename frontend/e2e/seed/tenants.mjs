// 100-tenant scale fixture.
//
//   node e2e/seed/tenants.mjs --count 100          # create
//   node e2e/seed/tenants.mjs --purge              # delete every E2E tenant
//
// Tenants are namespaced (`E2E Scale #n`, email `e2e.scale.n@…`) so a purge can
// never touch a real client. Idempotent: existing rows are skipped.

const API = process.env.E2E_API_URL || 'http://127.0.0.1:8020/api/v1';
const ADMIN = {
  email: process.env.E2E_ADMIN_EMAIL || 'admin@eduvault.in',
  password: process.env.E2E_ADMIN_PASSWORD || '',
};
if (!ADMIN.password) {
  console.error('E2E_ADMIN_PASSWORD is required');
  process.exit(1);
}
const PREFIX = 'E2E Scale';
const EMAIL_DOMAIN = 'e2e-scale.test';
const CATEGORIES = ['school', 'gym', 'clinic', 'tax'];

const args = process.argv.slice(2);
const count = Number(args[args.indexOf('--count') + 1]) || 100;
const purge = args.includes('--purge');

async function json(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { raw: text };
  }
  return { status: res.status, body: parsed };
}

async function adminToken() {
  const res = await json('/auth/login', { method: 'POST', body: ADMIN });
  if (res.status !== 200) throw new Error(`admin login failed: ${res.status}`);
  return res.body.access_token;
}

function mail(n) {
  return `e2e.scale.${n}@${EMAIL_DOMAIN}`;
}

async function purgeAll(token) {
  const all = await json('/website/admin/all', { token });
  const rows = (all.body.items || []).filter(
    (row) => String(row.school.email || '').endsWith(`@${EMAIL_DOMAIN}`) || String(row.school.name || '').startsWith(PREFIX),
  );
  let removed = 0;
  for (const row of rows) {
    const res = await json(`/website/admin/clients/${row.school.id}`, { method: 'DELETE', token });
    if (res.status === 200) removed += 1;
  }
  console.log(`purged ${removed}/${rows.length} E2E tenants`);
  return removed;
}

async function seed(token) {
  const all = await json('/website/admin/all', { token });
  const existing = new Set((all.body.items || []).map((r) => String(r.school.email || '').toLowerCase()));

  let created = 0;
  let skipped = 0;
  for (let i = 1; i <= count; i += 1) {
    const email = mail(i);
    if (existing.has(email)) {
      skipped += 1;
      continue;
    }
    const res = await json('/auth/register', {
      method: 'POST',
      body: {
        school_name: `${PREFIX} #${i}`,
        principal_name: `Owner ${i}`,
        email,
        password: 'e2e-demo-123',
        city: ['Delhi', 'Mumbai', 'Pune', 'Bengaluru'][i % 4],
        business_category: CATEGORIES[i % CATEGORIES.length],
      },
    });
    if (res.status === 200 || res.status === 201) created += 1;
    else skipped += 1;
  }
  console.log(`seeded ${created} new tenants (${skipped} skipped), total requested ${count}`);
}

const token = await adminToken();
if (purge) await purgeAll(token);
else await seed(token);
