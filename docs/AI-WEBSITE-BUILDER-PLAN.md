# AI Website Builder — Build Plan (next agent)

Goal: school owner builds a complete, publishable school website with **1 click**, zero confusion,
and can **preview exactly what parents will see** before submitting.

---

## 1. Current state (what already works)

| Piece | Where |
|---|---|
| Builder state + quota + lock | `backend/app/api/v1/website.py` → `/website/ai/builder` |
| Generate all pages | `POST /website/ai/builder/generate` (+`AiWebsiteBuild` model) |
| Submit → apply to `SchoolWebsite` → lock | `POST /website/ai/builder/submit` |
| Prompt/schema | `backend/app/core/ai_site.py` (`SCHEMA_HINT`, `build_prompt`) |
| Builder UI (3 steps) | `frontend/src/pages/AiWebsiteBuilderPage.jsx` |
| Public site | `frontend/src/pages/PublicSchoolWebsitePage.jsx` (`/school/:slug`) |
| Super Admin control | `frontend/src/pages/AdminAiStudioPage.jsx` |
| Platform theme | `GET /api/v1/public/app-theme` |

Gaps: no real preview of the draft, form is long for a first-timer, no quick-start,
no section-level edit, no completeness score, no share/QR, no autosave resume.

---

## 2. Target UX (zero confusion, 3 screens)

**Screen 1 — "Tell us 1 line"**
- Big input: *"Delhi mein CBSE school, 25 saal purana, STEM focus"* (Hindi/Hinglish allowed)
- Or **Quick Start cards** (3 presets: CBSE K-12 / ICSE / IB) → pre fills fields
- Logo upload (optional) → auto-detect brand hex → theme
- Advanced accordion: board, city, classes, streams, phone, email, facilities (collapsed by default)
- Sticky footer: `1 of 3 AI generations left today` + **Generate Website** button (one click)

**Screen 2 — "AI is writing…"**
- Step ticker per page (Header → Hero → About → Academics → Admissions → Gallery → FAQs → Contact → Footer)
- Real progress from backend (optional: SSE/long-poll later; v1 = timed ticker)

**Screen 3 — "Review & Preview"**
- Split: left = editable content cards (collapsible per page), right = **real preview**
- Preview toggle: **Mobile / Tablet / Desktop** + **"Open full preview ↗"** (new tab)
- Per-section **✨ Rewrite** (1 AI call, section only) with tone chips (Short / Premium / Warm)
- **Completeness score** bar: `87% ready` + missing-item hints (logo, phone, gallery, FAQs)
- Footer actions: `Save Draft` · `Back` · **`Publish My Website`** (locks + submits)

---

## 3. Backend work (file-level)

### 3.1 `backend/app/core/ai_site.py`
- Add `build_quick_prompt(one_liner: str, preset: dict)` → merges one-liner into brief.
- Extend `SCHEMA_HINT` (no breaking change): keep existing keys, add
  `seo: {title, description}` and `highlights: [string]` (used by new UI).
- Add `async def rewrite_section(section: str, current_text: str, tone: str, brief: dict)` →
  returns `{text: str}` only (cheap, ~150 tokens, small `max_tokens` via `call_ai(..., max_tokens=400)`).
- Refactor `call_ai` to accept `max_tokens` param (default 2200).

### 3.2 `backend/app/api/v1/website.py`
New models (pydantic):
- `AiQuickStartIn`: `one_liner`, `preset`, `logo_url`, `theme`, `language`, `tone`
- `AiSectionRewriteIn`: `section` (enum: tagline/hero_title/hero_subtitle/about/principal/admission_notice/faq), `text`, `tone`
- `AiPublishIn` (reuse existing `AiBuilderSubmitIn` + `publish: bool = True`)

Endpoints:
1. `POST /website/ai/builder/quick-generate`
   - builds brief from one-liner + preset (+ school record fallback)
   - same quota/lock guards as `generate` (extract shared `_guard_generation(db, current, conf)` helper — **do not duplicate**)
   - stores draft in `AiWebsiteBuild` (same row/fields), increments quota
2. `POST /website/ai/builder/rewrite-section`
   - **no quota charge** (small call); guard: only if draft exists + not locked
   - rate guard: max 20/day per school (new columns `rewrites_used`, `rewrite_date`)
   - writes back into `generated_json` only (no site write)
3. `GET /website/ai/builder/preview` → returns `{preview, site_path, theme}` from `_builder_preview`
4. `POST /website/ai/builder/preview-token` → returns short-lived signed token (`itsdangerous`/HMAC,
   10 min, `{school_id, slug}`) so the real public page can render the **draft**.
5. Modify `GET /public/school/{slug}` (existing): if `preview_token` query is present and valid for that
   school + draft not locked-as-published, overlay draft content instead of DB site. Read-only, no PII leak.
6. `POST /website/ai/builder/draft` → autosave `brief_json`/edited `generated_json` (debounced from UI).
7. Keep `submit` as-is but add `publish` flag: when `True` also set `is_published=True`,
   `request_status="published"`; when `False` keep current "requested/locked" behaviour.

Shared helpers to add: `_guard_generation`, `_save_draft`, `_preview_token/ verify_preview_token`.

### 3.3 `backend/app/models/models.py`
`AiWebsiteBuild` new columns: `rewrites_used INTEGER 0`, `rewrite_date VARCHAR(10) ''`,
`completeness INTEGER 0`, `language VARCHAR(20) 'English'`, `tone VARCHAR(20) 'warm'`.
Add additive migration in `backend/app/db/database.py` `init_db()` (same pattern as existing `faqs_json`).

### 3.4 `backend/app/api/v1/website.py` — completeness
`def _completeness(preview) -> int` — weighted: brand/hero 20, about 15, programs 15, admissions 10,
gallery 10, faqs 10, contact phone+email 10, logo 5, theme 5. Return list of missing hints.

---

## 4. Frontend work (file-level)

### 4.1 `frontend/src/pages/AiWebsiteBuilderPage.jsx` (rewrite of step 1 + 3)
- Step 1: hero one-liner input + 3 Quick Start preset cards + collapsible "More details".
- Step 2: per-page ticker (reuse `Loader2` + list, animate).
- Step 3: left editable cards / right `<iframe src={previewUrl}>` (real public page with token),
  device width switcher, `Open full preview` new tab, ✨ Rewrite buttons per section,
  completeness bar, `Save Draft`, `Publish My Website`.
- Persist unsaved edits in `sessionStorage` so refresh doesn't lose work.
- Keep existing quota badge + lock banners.

### 4.2 `frontend/src/components/AiWebsitePreviewFrame.jsx` (new, small)
Props: `url`, `device` → responsive iframe with browser chrome mock (reuse idea from `ThemeLivePreview`).

### 4.3 `frontend/src/pages/PreviewPage.jsx` (new route `/ai-website-builder/preview`)
- Full-screen wrapper of `PublicSchoolWebsitePage` with draft token; back bar "← Back to Review".

### 4.4 `frontend/src/App.jsx`
- Add `/ai-website-builder/preview` (protected).

### 4.5 `frontend/src/components/Layout.jsx`
- Keep top-bar AI pill; add `Preview` sub-action when a draft exists (optional).

### 4.6 `frontend/src/pages/AdminAiStudioPage.jsx`
- Show new columns: completeness %, rewrites used, language/tone; keep unlock/lock/reset.

---

## 5. Guardrails (must keep)

- Tenant guard everywhere: school_id from token, never request body.
- Quota: client limit `ai_provider_configs.daily_limit`; rewrite limit separate (20/day).
- Lock: submitted/unlocked logic unchanged; `preview_token` works **only** for the owning school.
- AI never invents phone/email/address — `_apply_ai_content` already preserves brief values.
- Super Admin can disable builder (`builder_enabled`) and set limits.
- No `npm run build`.

---

## 6. Order of work (PR-sized tasks)

1. **BE-1** shared `_guard_generation` + quick-generate + preset map.
2. **BE-2** rewrite-section + rewrite quota + model/migration columns.
3. **BE-3** preview + preview-token + public overlay + draft autosave.
4. **FE-1** step 1 redesign (one-liner + presets + collapsed details).
5. **FE-2** step 3 preview iframe + device switcher + full preview route.
6. **FE-3** section rewrite UI + completeness bar + autosave.
7. **ADMIN** AI Studio columns.
8. **QA** script + browser E2E.

---

## 7. Acceptance criteria

- First-time owner reaches a publishable site in **≤ 3 clicks + 1 line of text**.
- Draft preview opens in a new tab and renders the **real public layout** with draft content.
- Section rewrite changes only that field, quota unchanged, result visible in preview instantly.
- Reload mid-review restores the draft; quota badge accurate; locked schools cannot generate.
- Existing flows (super-admin generate, submit/lock, DNS) still pass.
- Cross-tenant access to preview token returns 403/404.

## 8. Out of scope (later)

Voice input, URL/PDF import, multilingual public site, SEO/OG auto-images, QR code share,
A/B theme variants, SSE streaming progress.
