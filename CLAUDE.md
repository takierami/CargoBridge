# CargoBridge: notes for Claude

Read `PROJECT_CONTEXT.md` before making changes. It holds the verified business rules, the module
conventions (OrgModel / OrgViewSet / services.py / i18n ar+fr), the Stock & Factures module design,
and known gotchas (frozen lockfile mismatch, VITE_API_URL required, no tsconfig).

- Never trust client-side money or stock math: compute it in `services.py` inside `transaction.atomic()`.
- Every new endpoint needs a cross-organization isolation test and a `readonly` role test.
- Every UI string needs keys in both `src/locales/ar.ts` and `src/locales/fr.ts`.
- Keep `PROJECT_CONTEXT.md` up to date when you change business logic.
