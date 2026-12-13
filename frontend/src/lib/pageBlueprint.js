// A new page is never a blank sheet: the client picks the sections it should
// have, then the AI fills those exact sections. One catalog is shared by the
// visual editor (InlineEditLayer) and both hosts (AdminSitePagesEditor,
// ThemePreviewPage) so a page created anywhere looks the same.
import { makeBlock } from './themeControls';

/** The six-plus section shapes a page can be built from (Elementor-style). */
export const PAGE_SECTIONS = [
  { kind: 'text', label: 'Intro text', hint: 'Heading + paragraph' },
  { kind: 'split', label: 'Photo + text', hint: 'Picture beside writing' },
  { kind: 'list', label: 'Bullet points', hint: 'Key points in a list' },
  { kind: 'cards', label: 'Cards', hint: 'Three boxes side by side' },
  { kind: 'stats', label: 'Numbers', hint: 'Four numbers in a row' },
  { kind: 'table', label: 'Table', hint: 'Rows & columns of details' },
  { kind: 'links', label: 'Useful links', hint: 'Table or list of links' },
  { kind: 'gallery', label: 'Photo grid', hint: 'A block of photos' },
  { kind: 'icons', label: 'Icon row', hint: 'Icons with labels' },
  { kind: 'cta', label: 'Closing CTA', hint: 'Headline with a button' },
];

const KINDS = PAGE_SECTIONS.map((s) => s.kind);

/** Section set that matches the page name ("Fee Structure" → table…). */
export function suggestSections(label) {
  const t = String(label || '').toLowerCase();
  const pick = (rows) => rows.filter((k) => KINDS.includes(k)).slice(0, 6);
  if (/fee|fees|charge|payment|tuition|price|plan/.test(t)) return pick(['text', 'table', 'list', 'cta']);
  if (/admission|enrol|enroll|apply|registration/.test(t)) return pick(['text', 'list', 'table', 'cta']);
  if (/result|topper|achiev|award|rank/.test(t)) return pick(['stats', 'cards', 'gallery', 'cta']);
  if (/gallery|photo|event|life|campus/.test(t)) return pick(['gallery', 'text', 'cta']);
  if (/about|story|vision|mission|history/.test(t)) return pick(['split', 'cards', 'stats', 'cta']);
  if (/contact|reach|visit|location/.test(t)) return pick(['text', 'cards', 'cta']);
  if (/rule|policy|discipline|uniform|term/.test(t)) return pick(['text', 'list', 'table']);
  if (/link|refund|payment|portal|resource|download|tool|form/.test(t)) return pick(['text', 'links', 'list', 'cta']);
  if (/transport|facilit|infra|lab|library|sport/.test(t)) return pick(['text', 'list', 'gallery', 'cta']);
  if (/faq|question|help|support/.test(t)) return pick(['text', 'list', 'links', 'cta']);
  if (/faculty|teacher|staff|team|mentor/.test(t)) return pick(['split', 'cards', 'cta']);
  if (/academic|curricul|syllab|subject|program/.test(t)) return pick(['text', 'list', 'table', 'cta']);
  return pick(['text', 'cards', 'cta']);
}

/** Real blocks (theme palette, editable copy) for the chosen section kinds. */
export function buildPageBlocks(kinds, category = 'school') {
  return (Array.isArray(kinds) ? kinds : [])
    .filter((kind) => KINDS.includes(kind))
    .slice(0, 6)
    .map((kind) => ({ ...makeBlock(kind, category), before: '' }));
}

/** Fields the AI should write, one batch per block (server caps 12 per call). */
export function aiFieldBatches(blocks, label) {
  const batches = [];
  let current = [];
  const push = () => {
    if (current.length) batches.push(current);
    current = [];
  };
  (Array.isArray(blocks) ? blocks : []).forEach((block, i) => {
    const fields = fieldsForBlock(block, i, label);
    if (current.length + fields.length > 11) push();
    current.push(...fields);
  });
  push();
  return batches;
}

function fieldsForBlock(block, i, label) {
  const head = `${blockKindName(block.kind)} section`;
  const rows = [
    { key: `b${i}_title`, label: `${head} — heading`, kind: 'text', current: block.title || '' },
  ];
  if (block.kind === 'banner') {
    rows.push({ key: `b${i}_body`, label: `${head} — one-line notice`, kind: 'text', current: block.body || '' });
  } else if (block.kind === 'table') {
    rows.push(
      { key: `b${i}_headers`, label: 'Table column headings, separated by |', kind: 'text', current: (block.headers || []).join(' | ') },
      { key: `b${i}_rows`, label: 'Table rows — one line per row, cells separated by |', kind: 'longtext', current: (block.rows || []).map((r) => r.join(' | ')).join('\n') },
    );
  } else {
    const listKind = ['list', 'cards', 'stats', 'icons', 'carousel', 'slider', 'gallery'].includes(block.kind);
    rows.push({
      key: `b${i}_body`,
      label: `${head} — short intro line`,
      kind: 'longtext',
      current: block.body || '',
    });
    if (listKind) {
      rows.push({
        key: `b${i}_items`,
        label: `${head} — ${block.kind === 'stats' ? 'four numbers' : '3-6 short points'}, one per line`,
        kind: 'list',
        current: (block.items || []).join('\n'),
      });
    }
    if (block.kind === 'cta') {
      rows.push({ key: `b${i}_cta`, label: 'Button label', kind: 'text', current: block.cta_label || '' });
    }
  }
  return rows.slice(0, 3);
}

function blockKindName(kind) {
  const found = PAGE_SECTIONS.find((s) => s.kind === kind);
  return found ? found.label : 'Page';
}

const toLines = (value) =>
  String(value || '')
    .split('\n')
    .map((t) => t.replace(/^\s*(?:\d+[.)]\s*|[-–*•]\s*)/, '').trim())
    .filter(Boolean);

/** Merge the AI reply into the blocks — never blanking what already exists. */
export function applyAiValues(blocks, values) {
  const map = values && typeof values === 'object' ? values : {};
  return (Array.isArray(blocks) ? blocks : []).map((block, i) => {
    const next = { ...block };
    const title = String(map[`b${i}_title`] || '').trim();
    const body = String(map[`b${i}_body`] || '').trim();
    if (title) next.title = title.slice(0, 140);
    if (body) next.body = body.slice(0, 1200);
    const items = toLines(map[`b${i}_items`]).slice(0, 8);
    if (items.length) next.items = items;
    const cta = String(map[`b${i}_cta`] || '').trim();
    if (cta) next.cta_label = cta.slice(0, 40);
    if (block.kind === 'table') {
      const headers = String(map[`b${i}_headers`] || '')
        .split('|')
        .map((t) => t.trim())
        .filter(Boolean);
      const rows = toLines(map[`b${i}_rows`]).map((line) =>
        line.split('|').map((cell) => cell.trim())
      );
      if (headers.length) next.headers = headers.slice(0, 6);
      if (rows.length) next.rows = rows.slice(0, 8);
    }
    return next;
  });
}
