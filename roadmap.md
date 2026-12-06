# Approved architecture implementation

## Billing recovery and deployment

- [ ] Fix billing and current TypeScript errors; run the affected tests.
- [ ] Apply `20261204111556_media_storage_quota.sql` only after resolving its prohibited trigger on `storage.objects`.
- [ ] Redeploy `generate-ad-image`, `generate-ad-video`, and `generate-ideogram` after the quota migration.
- [ ] Set `SITE_URL` to `https://brand-spark-ai-10.lovable.app` and verify Starter checkout ($19/month) without completing a payment.

- [x] 1. Align canonical `ads` storage with campaign ownership and complete canvas documents.
- [x] 2. Connect Create Ad and Visual Editor to campaign creative persistence.
- [x] 3. Show canonical creatives in campaign workspaces and duplicate them atomically, including version IDs.
- [x] 4. Standardize template handoffs and redirect the duplicate library.
- [ ] 5. Finish AI context consolidation, remove the global AI Context pill, standardize recommendation views on DecisionService, and generate campaign suggestions on demand.
- [x] 6. Remove superseded routes/state; migrate existing drafts and recommendations without deleting recovery records. New application functions use owner checks and restricted grants. Existing admin security-definer functions retain required role-checked access.
- [x] Targeted tests and public/protected-route browser checks passed.
- [x] /dashboard, /campaigns and /create-ad walked signed in at phone (430px) and desktop (1280px) widths: created a real campaign through the create-ad wizard, opened its workspace, and scrolled all 11 tabs — zero content escaping its box. Remaining: visual editor save/reopen/export and campaign duplication end-to-end checks (now unblocked; run them on request).
- [ ] Hosted leaked-password protection: requires an external Supabase authentication setting change, unavailable through current tools.
# Obsidian + Orange design system

- [x] Global tokens, shadcn surfaces, all page/component purple removed, dark-on-dark and light-on-light card fixes (landing, auth, pricing, nav, dashboard cards, charts).
- [ ] Signed-in app pages (dashboard, campaigns, editor) still need a visual pass in the new theme; sandbox cannot sign in to the external Supabase — verify from preview or ask user for screenshots.
