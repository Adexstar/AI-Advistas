# Approved architecture implementation

## Billing recovery and deployment

- [ ] Fix billing and current TypeScript errors; run the affected tests.
- [ ] Replace the managed-storage trigger quota with app-level checks before media uploads and generation outputs; brief concurrent-upload overshoot is accepted.
- [ ] Redeploy `generate-ad-image`, `generate-ad-video`, and `generate-ideogram` with the app-level checks.
- [x] Set `SITE_URL` to `https://brand-spark-ai-10.lovable.app`.
- [ ] Verify Starter checkout ($19/month) without completing payment; blocked until a signed-in session is available for this user-managed Supabase project.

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
