# User administration and moderation implementation plan

> For agentic workers: use subagent-driven development with separate backend, frontend and integration ownership.

Goal: give the verified owner account administrative access, add ordinary-user moderation controls, add direct work removal, and verify email account flows.

Architecture: extend the existing admin review page and API. Keep provider identity and role rules unchanged. A separate user_bans table gates every local session; ban/unban retain accounts and works. No new remote services or dependencies.

Tech stack: TypeScript API, SQLite/D1, vanilla JS frontend, Node tests, isolated Playwright and existing workerd harness.

Spec: the user approved this sequence on 2026-11-07 and identified the main Google account by its stable site ID; the private operational receipt records the verified target. This plan records the bounded implementation proposal below.

## Constraints and scope

- Bootstrap only the verified owner Google account; keep an audit entry. Do not infer account ownership from matching display names or email.
- User management means search/pagination, active/banned filtering, ban/unban and session revocation. Protect self and trusted administrators from destructive moderation. Do not add other-account deletion or role-edit APIs.
- Ban retains identity/content, invalidates existing native/email sessions and prevents new sessions. Unban permits a fresh sign-in; old sessions remain invalid.
- Existing administrator checks remain authoritative. Public profiles never confer permissions. No provider subject, credentials, email tokens or session hashes in admin lists.
- Reuse the existing work remove/restore APIs and audit. Direct removal is shown only for community works and administrators, with an explicit reason and reviewable dialog.
- Names use provider display names, with the existing generated handle as fallback. PR19 is the independently verified prerequisite.
- Email delivery and clicked verification/reset links require the owner to perform the inbox steps; fake API/runtime checks must be labelled separately from real delivery.

## API contract and ownership

Backend owns user-admin.ts, schema.ts, auth-service.ts, user-admin.test.ts and auth-service/firebase tests. Export createUserAdmin({db,now,isAdmin}). Methods: list(actor,{q,status,limit,offset}), ban(actor,id,body), unban(actor,id,body), revokeSessions(actor,id,body).

GET /api/admin/users returns {items,total,limit,offset}. Each item: {id,login,name,nickname,avatarUrl,providers,createdAt,lastLoginAt,admin,protected,banned,banReason,bannedAt,activeSessionCount}. q is a literal bounded search; status is all/active/banned; pagination is bounded.

POST /api/admin/users/:id/ban accepts {reason}; unban accepts {} or {reason}; revoke-sessions accepts {}. Reject unexpected fields. Success returns {ok:true,changed?}. IDs must be positive safe integers. Reasons are trimmed and bounded 2..500 characters.

Root owns app.ts integration, API integration tests, scripts/check-community.mjs, operational bootstrap/deployment and task records.

Frontend owns review.js, a focused user-admin.js panel, detail.js, corresponding HTML/CSS only as needed, and English translations. Reuse existing controls, material and modal/focus conventions. Add search/filter, protected labels, active-session count and contextual actions. Ordinary users never see these controls.

## Review focus

- Concurrent ban vs session creation cannot leave a valid session; email bindings cannot survive without their session.
- Both explicit-role and configured GitHub administrators are protected by the server, not only by disabled buttons.
- Admin endpoints reject anonymous, ordinary and cross-origin mutation requests and unknown fields.
- SQL and DOM searches treat user input as data; new audit detail is escaped in all views.
- Official static works do not receive unsupported community-moderation buttons.

## Tasks

- [x] Verify the owner Google account and bootstrap guarded role update with audit, verify admin role and one audit row.
- [x] Publish prerequisite provider-name UI; verify deployed files match the tested source.
- [x] Backend RED tests, bans/session gate/admin service, GREEN unit and concurrency tests.
- [x] Root API routes and boundary tests; frontend user panel and direct removal.
- [x] Isolated browser regression for list/search/actions/permissions and direct removal/restoration; inspect screenshots.
- [x] Full npm test, TypeScript, static site, translations, workerd auth checks, diff checks and independent review.
- [ ] Deploy guarded changes preserving D1/R2/credentials, verify owner and ordinary permissions, document exact outcomes.
- [ ] Owner real email registration, verification and password-reset checks; record outcomes without collecting passwords or action links.

## Verified results before publication

435 Node tests passed with zero failures/skips; 181 website checks; 25 browser groups with zero page errors; both TypeScript projects; 652 translation keys with none missing. The local real workerd+D1 harness caught trigger-count semantics (first ban returned changed=false); using positive change counts fixed it, and repeat transitions still return false. Native authentication runtime regression remains 5/5. Independent security review found no remaining blocking issue. Real inbox delivery and link activation are still owner-performed acceptance steps.
