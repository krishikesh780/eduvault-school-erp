import React from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { LANDING_BLOCKS } from '../lib/saasSiteDefaults';

/**
 * Editor for the landing-page sections that are not part of the legacy tabs
 * (hero / features / portfolio / pricing / reviews / faq / contact).
 *
 * Copy lives in the same `content` object that the rest of the console edits, so
 * "Save & Publish" persists it through the existing PUT endpoint. Keeping these
 * sections declarative means a new section only needs a block here.
 */

function Field({ label, value, onChange, placeholder = '' }) {
  return (
    <label className="block">
      <span className="text-xs font-semibold text-[#1D2B4F]">{label}</span>
      <input
        type="text"
        value={value ?? ''}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-sm text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
      />
    </label>
  );
}

function Area({ label, value, onChange, rows = 2 }) {
  return (
    <label className="block">
      <span className="text-xs font-semibold text-[#1D2B4F]">{label}</span>
      <textarea
        rows={rows}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full px-3 py-2 rounded-xl border border-orange-200/80 bg-white text-sm text-[#1D2B4F] focus:outline-none focus:border-[#F59E0B]"
      />
    </label>
  );
}

function Card({ title, hint, children, action = null }) {
  return (
    <div className="bg-white border border-orange-100 rounded-2xl p-5 space-y-3 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-[#1D2B4F]">{title}</h2>
          {hint ? <p className="text-[11px] text-slate-500 mt-0.5">{hint}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

const lines = (value) =>
  String(value || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

const linkRows = (value) =>
  lines(value).map((line) => {
    const [label, href = '#'] = line.split('|').map((part) => part.trim());
    return { label, href };
  });

const linkText = (links = []) => links.map((l) => `${l.label} | ${l.href}`).join('\n');

export default function AdminSaasSectionsPanel({ content, setContent }) {
  const section = (key) => content?.[key] || {};
  const patch = (key, values) =>
    setContent((prev) => ({ ...prev, [key]: { ...(prev[key] || {}), ...values } }));
  const patchList = (key, listKey, idx, values) =>
    setContent((prev) => {
      const list = [...(prev[key]?.[listKey] || [])];
      list[idx] = { ...list[idx], ...values };
      return { ...prev, [key]: { ...prev[key], [listKey]: list } };
    });
  const addRow = (key, listKey, row) =>
    setContent((prev) => ({
      ...prev,
      [key]: { ...prev[key], [listKey]: [...(prev[key]?.[listKey] || []), row] },
    }));
  const removeRow = (key, listKey, idx) =>
    setContent((prev) => ({
      ...prev,
      [key]: { ...prev[key], [listKey]: (prev[key]?.[listKey] || []).filter((_, i) => i !== idx) },
    }));

  const navSections = {
    home: true,
    features: true,
    product: true,
    designs: true,
    pricing: true,
    faq: true,
    contact: true,
    ...section('nav_sections'),
  };
  const NAV_ITEMS = [
    ['home', 'Home'],
    ['features', 'Platform'],
    ['product', 'Dashboard'],
    ['designs', 'Designs'],
    ['pricing', 'Pricing'],
    ['faq', 'FAQs'],
    ['contact', 'Contact / Book a demo'],
  ];
  const navLabel = Object.fromEntries(NAV_ITEMS);
  const defaultOrder = NAV_ITEMS.map(([key]) => key);
  const savedOrder = Array.isArray(content?.nav_order) ? content.nav_order : [];
  const navOrder = [
    ...new Set([...savedOrder.filter((key) => defaultOrder.includes(key)), ...defaultOrder]),
  ];
  const moveNav = (index, dir) => {
    const target = index + dir;
    if (target < 0 || target >= navOrder.length) return;
    const next = [...navOrder];
    const [key] = next.splice(index, 1);
    next.splice(target, 0, key);
    setContent((prev) => ({ ...prev, nav_order: next }));
  };
  const toggleNav = (key, checked) =>
    patch('nav_sections', { ...navSections, [key]: checked });
  const blockState = content?.landing_blocks || {};
  const toggleBlock = (key, checked) =>
    patch('landing_blocks', { ...blockState, [key]: checked });
  const announce = section('announce');
  const proof = section('proof');
  const product = section('product');
  const industries = section('industries');
  const integrations = section('integrations');
  const trust = section('trust');
  const siteFooter = section('site_footer');
  const sticky = section('sticky_cta');

  return (
    <div className="space-y-6">
      <Card
        title="Navbar Menu & Sections"
        hint="Turn a menu link off to hide it, or use the arrows to reorder the navbar (desktop + mobile). Save & Publish applies it live."
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {navOrder.map((key, index) => (
            <div
              key={key}
              className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs font-semibold text-[#1D2B4F] hover:bg-[#FFFDF9]"
            >
              <span className="min-w-0 truncate">{navLabel[key]}</span>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => moveNav(index, -1)}
                  disabled={index === 0}
                  aria-label={`Move ${navLabel[key]} up`}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:border-orange-200 hover:text-[#EE6330] disabled:opacity-30 disabled:hover:border-slate-200 disabled:hover:text-slate-500"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => moveNav(index, 1)}
                  disabled={index === navOrder.length - 1}
                  aria-label={`Move ${navLabel[key]} down`}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:border-orange-200 hover:text-[#EE6330] disabled:opacity-30 disabled:hover:border-slate-200 disabled:hover:text-slate-500"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <label className="ml-1 flex cursor-pointer items-center">
                  <input
                    type="checkbox"
                    checked={navSections[key] !== false}
                    onChange={(e) => toggleNav(key, e.target.checked)}
                    aria-label={`Show ${navLabel[key]}`}
                    className="h-4 w-4 rounded border-orange-200 text-[#EE6330]"
                  />
                </label>
              </div>
            </div>
          ))}
        </div>

        <div className="border-t border-slate-100 pt-4 space-y-4">
          <p className="text-xs font-bold text-[#1D2B4F]">Subsections inside each section</p>
          {LANDING_BLOCKS.map((group) => {
            const sectionOn = navSections[group.section] !== false;
            return (
              <div key={group.section} className="rounded-xl border border-slate-200 p-3 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#EE6330]">
                  {group.label}
                  {!sectionOn ? <span className="ml-2 text-slate-400 normal-case">(section is off)</span> : null}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {group.items.map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-[11px] font-semibold text-[#1D2B4F] cursor-pointer hover:bg-[#FFFDF9]"
                    >
                      <span>{item.label}</span>
                      <input
                        type="checkbox"
                        checked={blockState[item.key] !== false}
                        onChange={(e) => toggleBlock(item.key, e.target.checked)}
                        className="h-4 w-4 rounded border-orange-200 text-[#EE6330]"
                      />
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Card
        title="Announcement Bar"
        hint="Slim bar above the header on /site. Dismissal is remembered per copy string."
      >
        <label className="flex items-center gap-2 text-xs font-semibold text-[#1D2B4F]">
          <input
            type="checkbox"
            checked={announce.enabled !== false}
            onChange={(e) => patch('announce', { enabled: e.target.checked })}
            className="h-4 w-4 rounded border-orange-200 text-[#EE6330]"
          />
          Show the announcement bar
        </label>
        <Area
          label="Text"
          value={announce.text}
          onChange={(v) => patch('announce', { text: v })}
        />
        <Field
          label="Button Label"
          value={announce.cta_label}
          onChange={(v) => patch('announce', { cta_label: v })}
        />
      </Card>

      <Card
        title="Client Proof Strip"
        hint="A single trust line under the hero — names and links are live client sites, only the eyebrow is edited here."
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Eyebrow" value={proof.eyebrow} onChange={(v) => patch('proof', { eyebrow: v })} />
          <Field
            label="Fallback Label"
            value={proof.fallback_label}
            onChange={(v) => patch('proof', { fallback_label: v })}
          />
        </div>
      </Card>

      <Card
        title="Dashboard Deep-Dive Tabs"
        hint="One tab per module. Points are one per line."
        action={
          <button
            type="button"
            onClick={() => addRow('product', 'tabs', { key: 'inbox', label: 'New tab', title: 'Title', desc: '', points: [] })}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D2B4F] hover:bg-[#EE6330] text-white text-xs font-semibold transition"
          >
            <Plus className="w-3.5 h-3.5" /> Add Tab
          </button>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Eyebrow" value={product.eyebrow} onChange={(v) => patch('product', { eyebrow: v })} />
          <Field label="Heading" value={product.heading} onChange={(v) => patch('product', { heading: v })} />
        </div>
        <Area label="Subtitle" value={product.subtitle} onChange={(v) => patch('product', { subtitle: v })} />
        <div className="space-y-2.5">
          {(product.tabs || []).map((tab, i) => (
            <div key={i} className="rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="grid grid-cols-[110px_1fr_auto] gap-2 items-end">
                <Field
                  label="Key"
                  value={tab.key}
                  onChange={(v) => patchList('product', 'tabs', i, { key: v })}
                  placeholder="inbox"
                />
                <Field label="Tab label" value={tab.label} onChange={(v) => patchList('product', 'tabs', i, { label: v })} />
                <button
                  type="button"
                  onClick={() => removeRow('product', 'tabs', i)}
                  className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg"
                  aria-label="Remove tab"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <Field label="Title" value={tab.title} onChange={(v) => patchList('product', 'tabs', i, { title: v })} />
              <Area label="Description" rows={2} value={tab.desc} onChange={(v) => patchList('product', 'tabs', i, { desc: v })} />
              <Area
                label="Points (one per line)"
                rows={3}
                value={(tab.points || []).join('\n')}
                onChange={(v) => patchList('product', 'tabs', i, { points: lines(v) })}
              />
            </div>
          ))}
        </div>
      </Card>

      <Card
        title="Designs Section"
        hint="The industry chips and every design card are live data; only this copy is edited here."
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Eyebrow" value={industries.eyebrow} onChange={(v) => patch('industries', { eyebrow: v })} />
          <Field label="Heading" value={industries.heading} onChange={(v) => patch('industries', { heading: v })} />
          <Field label="CTA Label" value={industries.cta_label} onChange={(v) => patch('industries', { cta_label: v })} />
          <Field label="Note" value={industries.note} onChange={(v) => patch('industries', { note: v })} />
        </div>
        <Area label="Subtitle" value={industries.subtitle} onChange={(v) => patch('industries', { subtitle: v })} />
      </Card>

      <Card title="Trust & Integrations" hint="Two panels: platform guarantees and the tools you plug into.">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Integrations Eyebrow" value={integrations.eyebrow} onChange={(v) => patch('integrations', { eyebrow: v })} />
          <Field label="Integrations Heading" value={integrations.heading} onChange={(v) => patch('integrations', { heading: v })} />
        </div>
        <Area
          label="Integrations Subtitle"
          value={integrations.subtitle}
          onChange={(v) => patch('integrations', { subtitle: v })}
        />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          <div className="space-y-2">
            <p className="text-xs font-bold text-[#1D2B4F]">Integration items</p>
            {(integrations.items || []).map((item, i) => (
              <div key={i} className="rounded-xl border border-slate-200 p-3 space-y-2">
                <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
                  <Field label="Name" value={item.name} onChange={(v) => patchList('integrations', 'items', i, { name: v })} />
                  <button
                    type="button"
                    onClick={() => removeRow('integrations', 'items', i)}
                    className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg"
                    aria-label="Remove integration"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <Area label="Description" rows={2} value={item.desc} onChange={(v) => patchList('integrations', 'items', i, { desc: v })} />
              </div>
            ))}
            <button
              type="button"
              onClick={() => addRow('integrations', 'items', { name: 'New integration', desc: '' })}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-orange-200 text-xs font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED]"
            >
              <Plus className="w-3.5 h-3.5" /> Add integration
            </button>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold text-[#1D2B4F]">Guarantees</p>
            {(trust.items || []).map((item, i) => (
              <div key={i} className="rounded-xl border border-slate-200 p-3 space-y-2">
                <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
                  <Field label="Title" value={item.title} onChange={(v) => patchList('trust', 'items', i, { title: v })} />
                  <button
                    type="button"
                    onClick={() => removeRow('trust', 'items', i)}
                    className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg"
                    aria-label="Remove guarantee"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <Area label="Description" rows={2} value={item.desc} onChange={(v) => patchList('trust', 'items', i, { desc: v })} />
              </div>
            ))}
            <button
              type="button"
              onClick={() => addRow('trust', 'items', { title: 'New guarantee', desc: '' })}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-orange-200 text-xs font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED]"
            >
              <Plus className="w-3.5 h-3.5" /> Add guarantee
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-slate-100 pt-3">
          <Field label="Trust Eyebrow" value={trust.eyebrow} onChange={(v) => patch('trust', { eyebrow: v })} />
          <Field label="Trust Heading" value={trust.heading} onChange={(v) => patch('trust', { heading: v })} />
        </div>
        <Area label="Trust Subtitle" value={trust.subtitle} onChange={(v) => patch('trust', { subtitle: v })} />
      </Card>

      <Card
        title="Landing Footer"
        hint="Link columns are one per line as Label | href. Use #anchors or /routes."
      >
        <Area label="Tagline" value={siteFooter.tagline} onChange={(v) => patch('site_footer', { tagline: v })} />
        <Area label="Note (bottom bar)" value={siteFooter.note} onChange={(v) => patch('site_footer', { note: v })} />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          {(siteFooter.columns || []).map((col, i) => (
            <div key={i} className="rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
                <Field label="Column title" value={col.title} onChange={(v) => patchList('site_footer', 'columns', i, { title: v })} />
                <button
                  type="button"
                  onClick={() => removeRow('site_footer', 'columns', i)}
                  className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg"
                  aria-label="Remove column"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <Area
                label="Links (Label | href)"
                rows={5}
                value={linkText(col.links)}
                onChange={(v) => patchList('site_footer', 'columns', i, { links: linkRows(v) })}
              />
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() => addRow('site_footer', 'columns', { title: 'New column', links: [] })}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-orange-200 text-xs font-semibold text-[#1D2B4F] hover:bg-[#FFF7ED]"
        >
          <Plus className="w-3.5 h-3.5" /> Add column
        </button>
      </Card>

      <Card title="Sticky Mobile Bar" hint="Shown on phones after the hero; hidden while the contact form is in view.">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Primary Label" value={sticky.primary_label} onChange={(v) => patch('sticky_cta', { primary_label: v })} />
          <Field label="Secondary Label" value={sticky.secondary_label} onChange={(v) => patch('sticky_cta', { secondary_label: v })} />
        </div>
      </Card>
    </div>
  );
}
