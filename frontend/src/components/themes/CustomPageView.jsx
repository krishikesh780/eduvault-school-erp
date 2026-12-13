import React from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import { postToParent } from '../../lib/inlineEditor';
import CustomBlocks, { AutoPhoto } from './CustomBlocks';
import useSiteInlineEdit from './useSiteInlineEdit';

// One client-added page (Add → Page). Rendered by every theme family, so a page
// looks native in school / coaching / clinic / any category: theme palette,
// theme font, same inline editor as the rest of the site. Pages own their own
// repeatable highlights list, so "Add / Remove item" works inside the page too.
export default function CustomPageView({ page, controls = {}, pal = {}, index = 0, backHref = '', backLabel = 'Home', category = 'school' }) {
  const { ed, edImg, editMode } = useSiteInlineEdit({ theme_controls: controls });
  const ink = pal.s600 || '#1e3a8a';
  const accent = pal.accent || pal.s700 || ink;
  const path = `theme_controls.pages.${index}`;
  const listPath = `${path}.items`;
  const title = page?.title?.trim() || page?.label || 'Page';
  const body = String(page?.body || '');
  const items = Array.isArray(page?.items) ? page.items.map((v) => String(v)) : [];

  const saveItems = (rows) => postToParent({ action: 'update', key: listPath, value: rows });
  const addItem = () => saveItems([...items, 'New highlight']);
  const removeItem = (i) => saveItems(items.filter((_v, idx) => idx !== i));

  const listAttrs = editMode
    ? { 'data-edit-list': listPath, 'data-edit-list-label': 'Page highlights', 'data-edit-list-items': JSON.stringify(items) }
    : {};

  return (
    <main className="min-h-[60vh] bg-white">
      <header className="px-5 sm:px-8 py-12 sm:py-16 border-b border-slate-100" style={{ backgroundColor: `${ink}0f` }}>
        <div className="max-w-4xl mx-auto">
          {backHref && (
            <a href={backHref} className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-widest mb-3" style={{ color: ink }}>
              ‹ {backLabel}
            </a>
          )}
          <h1 className="text-2xl sm:text-4xl font-black leading-tight" style={{ color: ink }}>
            {ed(`${path}.title`, title)}
          </h1>
          {page?.label && (
            <p className="mt-2 text-[11px] font-bold uppercase tracking-widest" style={{ color: accent }}>
              {ed(`${path}.label`, page.label)}
            </p>
          )}
        </div>
      </header>

      <div className="max-w-4xl mx-auto px-5 sm:px-8 py-12 sm:py-16 space-y-6">
        {page?.image ? (
          <AutoPhoto
            src={page.image}
            alt={title}
            ratio="aspect-[16/9]"
            maxH="max-h-[380px]"
            className="rounded-2xl border border-slate-100"
            editAttrs={edImg(`${path}.image`)}
          />
        ) : (
          editMode && (
            <div
              {...edImg(`${path}.image`)}
              className="flex aspect-[16/9] w-full max-h-[380px] items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 text-[11px] font-semibold text-slate-400"
            >
              Click to add a page image
            </div>
          )
        )}

        {body.trim() ? (
          <div className="text-sm sm:text-[15px] leading-relaxed text-slate-700 whitespace-pre-line">
            {ed(`${path}.body`, body, 'longtext')}
          </div>
        ) : (
          editMode && (
            <div
              className="text-sm italic text-slate-400"
              {...{ 'data-edit-key': `${path}.body`, 'data-edit-kind': 'longtext', 'data-edit-value': '' }}
            >
              Click to write this page's content…
            </div>
          )
        )}

        {(items.length > 0 || editMode) && (
          <div {...listAttrs} className="rounded-2xl border border-slate-100 bg-slate-50/60 px-5 py-5">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Highlights</p>
            <ul className="mt-3 space-y-2">
              {items.map((item, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-slate-700">
                  <Check className="mt-0.5 w-4 h-4 shrink-0" style={{ color: ink }} />
                  <span className="flex-1">{ed(`${listPath}.${i}`, item, 'text')}</span>
                  {editMode && (
                    <button
                      type="button"
                      title="Remove this item"
                      onClick={() => removeItem(i)}
                      className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {editMode && (
              <button
                type="button"
                onClick={addItem}
                className="mt-3 inline-flex items-center gap-1 rounded-lg border-2 border-dashed border-orange-300 px-3 py-1.5 text-[11px] font-bold text-orange-600 hover:bg-orange-50"
              >
                <Plus className="w-3 h-3" /> Add item
              </button>
            )}
          </div>
        )}
      </div>

      {/* Sections that belong to this page only (Add → Section while on the page). */}
      <CustomBlocks
        w={{ theme_controls: controls, theme_category: category }}
        pal={pal}
        rows={Array.isArray(page?.blocks) ? page.blocks : []}
        path={`theme_controls.pages.${index}.blocks`}
      />
    </main>
  );
}
