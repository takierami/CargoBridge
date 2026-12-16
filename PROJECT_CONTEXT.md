# CargoBridge: Project Context (working reference)

> Read this first before changing code. It is the short, verified map of the business rules and
> the technical conventions. `PROJECT_OVERVIEW.md` is older and longer; where the two disagree,
> **this file and the code win** (verified against the code on 2026-12-16).

---

## 1. What the business does

CargoBridge is a bilingual (Arabic RTL / French) multi-tenant SaaS for traders who import goods
from **China to Algeria**. One organization (company) works from two offices:

| Office | Typical work |
|---|---|
| `china` | sourcing, suppliers, purchase orders, packing, dispatch |
| `algeria` | arrival, warehouse, customs, delivery, **local stock and sales** |

Main capabilities:

1. **Goods / shipments**: lifecycle state machine with QR codes and a public tracking page (`/t/:token`).
2. **Customs** (Algeria side): its own small state machine.
3. **Suppliers**: profiles, products, POs, payments, adjustments, ledgers/statements, ratings, docs, tasks.
4. **Multi-currency finance**: every money row snapshots its FX rate to the org base currency.
5. **Agents**: the people who carry, deliver and sell goods. Reliability is auto-computed. They can be
   linked to shipments **and to sales invoices**.
6. **Stock & Factures** (added 2026-12): a product catalogue by code, a stock ledger and sales
   invoices to resellers ("sellers"), optionally linked to an agent. See §6.
7. Analytics, a calculator / currency converter, the activity history (audit), printable templates.

Vocabulary: *facture* = invoice. *Seller / revendeur* = the reseller who **buys** from our client.
*Agent* = an existing `api.Agent` record.

---

## 2. Stack

| Layer | Tech |
|---|---|
| Frontend | React 18 + TypeScript, Vite 6, React Router 7, Zustand 5, Tailwind 4, lucide icons, sonner toasts |
| Backend | Django 4.2, DRF 3.17, SimpleJWT (rotating + blacklisted refresh), PostgreSQL 16 |
| Deploy | Contabo VPS: nginx serves the SPA build and proxies `/api/` to gunicorn (unix socket). See `deploy/` |

There is **no tsconfig and no `@types/react`** in the repo, and Vite does not type-check. To type-check,
use a temporary tsconfig plus `@types/react@18` installed outside the repo (see §8).

---

## 3. Repository map

```
backend/
  cargobridge/         settings.py, urls.py (mounts api/auth/, api/ ← stock.urls + api.urls)
  accounts/            custom User, Organization (is_active), UserProfile(role, office), JWT,
                       company register, password reset, members CRUD, deactivation/suspension
  api/                 core domain: models.py (OrgModel base), serializers, views (OrgViewSet),
                       services.py (state machines, FX, balances, next_sequence), constants.py,
                       permissions.py, activity*.py (immutable audit trail), tests/
  stock/               Stock & sales module (self-contained Django app, see §6)
src/
  app/routes.tsx       route table (heavy pages lazy-loaded)
  app/components/
    layout/            Root, Sidebar (navItems), Header, BottomTabBar (phone)
    pages/             one component per screen (Stock.tsx, Agents.tsx, ...)
    stock/             Stock UI: SellPanel, ProductsPanel, InvoicesPanel, ProductForm,
                       StockMovementDialog, printInvoice.ts, format.ts
    ui/responsive.ts   shared Tailwind recipes: INPUT_TOUCH, MODAL_SHELL, PRIMARY_CTA, ...
  services/*.ts        one API module per domain (stockService.ts, agentService.ts, ...)
  lib/apiClient.ts     fetch wrapper: JWT header, auto-refresh on 401, snake⇄camel mapping
  lib/caseTransform.ts FK remaps: agent⇄agentId, supplier⇄supplierId, ...
  store/appStore.ts    global Zustand store (hydrated by GET /api/bootstrap/)
  locales/ar.ts, fr.ts nested translation objects, `t('stock.tabs.sell')`
  types/index.ts, types/stock.ts
```

---

## 4. Conventions to follow (how every module is built)

**Backend**
- Models inherit `api.models.OrgModel` → UUID `id`, `organization` FK, `created_at`, `updated_at`.
- ViewSets inherit `api.views.OrgViewSet`, which provides:
  - queryset auto-filtered to `request.user.profile.organization` (**tenant isolation**),
  - `RoleWritePermission` (reads: any member; writes: owner/admin/manager/employee; `readonly` gets 403),
  - `OrgObjectPermission`,
  - `ActivityLoggingMixin`: set `activity_module`; the module name must be in
    `BusinessActivityEvent.MODULE_CHOICES` and `api/activity.py: MODULE_ENTITY_TYPE`.
- Serializers that accept FKs use `OrgScopedSerializerMixin` with `ORG_FK_FIELDS = {'agent': Agent}`,
  so you cannot link another org's object.
- Business rules live in `services.py`, not in views. Multi-row writes use `transaction.atomic()` +
  `select_for_update()` (lock rows ordered by pk to avoid deadlocks).
- Human-readable numbers come from `api.services.next_sequence(org, key, prefix)` → `PREFIX-YYYY-0001`
  (per org, per year, race-safe). Existing prefixes: `PO`, payments, `AGT`, `FAC` (sales invoices).
- Sensitive records are **soft-deleted** (`is_deleted`, `deleted_by`, `deleted_at`); list queries filter them out.
- Money: `DecimalField(14, 2)`; amounts are computed on the server and never trusted from the client.
- DRF pagination is page-number, `PAGE_SIZE=500`. Clients must follow `next` for big lists
  (`stockService.getAllPages`).
- Server `TIME_ZONE='UTC'`. Send local dates (`YYYY-MM-DD`) from the browser when the calendar day matters.

**Frontend**
- API module in `src/services/<domain>Service.ts` using `api.get/getList/post/patch/delete`.
  Keys are camelCase in TS and converted automatically; `agentId` ⇄ `agent`.
- Every user-facing string goes through `t()` with keys in **both** `locales/ar.ts` and `locales/fr.ts`.
- Use logical CSS (`ms-`, `pe-`, `start-`, `text-start`) so RTL works. Wrap codes in `dir="ltr"` when mixed with Arabic.
- Reuse `ui/responsive.ts` class recipes; touch targets are at least `min-h-11` (44 px).
- Printing: build an HTML string, open a popup, `window.print()`. **Escape all user text** (`format.ts: escapeHtml`).

**Recipe: adding a new module**
1. Django app (or models in `api`) on top of `OrgModel` → `makemigrations`.
2. `services.py` holds the rules; ViewSet on `OrgViewSet`; register a router in the app's `urls.py`; mount it in `cargobridge/urls.py`.
3. Add the activity module name to `MODULE_CHOICES` + `MODULE_ENTITY_TYPE` (+ `related_url_for`).
4. Add it to `ResetDataView.models_to_clear` (children before parents).
5. Tests in `<app>/tests/`: happy path, rule violations, **cross-org isolation**, the `readonly` role.
6. Frontend: types → service → page/components → route in `routes.tsx` → `Sidebar.tsx` navItems → `nav.*` + module keys in ar/fr.

---

## 5. Core business rules (existing modules)

- **Goods state machine** (`api/constants.py: GOODS_STATUS_FLOW`):
  `draft → assigned → ready_for_departure → in_transit → arrived → warehouse → delivered`, plus
  `delayed`/`cancelled` branches and audited "reopen" moves. From `assigned` onward an agent is required.
  Every transition is row-locked and writes an append-only `GoodsTrackingEvent` (office-stamped).
- **Customs**: `not_started → pending → held/cleared`, only once goods are on the Algeria side.
- **Purchase orders**: `draft → sent → confirmed → in_production → ready → shipped → received` (+ cancel/reopen).
  Only `confirmed…received` count as supplier debt. `received` records the price history.
- **Supplier balance** = Σ PO totals (balance statuses) − Σ credited payments ± adjustments, in base currency, under lock.
- **Payment status** is derived from amounts, never from a stored flag.
- **Agent reliability** = (total − delayed) / total × 100, recomputed on goods status changes.
- `MoneyAuditEvent` (money) and `BusinessActivityEvent` (everything) are immutable audit logs.

---

## 6. Stock & Factures module (`backend/stock`, `src/app/components/stock`)

**Client scenario**: a shop holds about 300 shoe models. The owner opens the app, types or scans a product
code, adds it to an invoice for a reseller, optionally links an agent, prints the facture,
and later records payments or follows each agent's invoices. Regular resellers ("sellers") have an
**account**: the owner sees what each one owes, takes payments on the account and prints a statement.

### Data model
| Model | Purpose | Key rules |
|---|---|---|
| `StockItem` | product, identified by `code` (unique per org among non-deleted, stored UPPERCASE) | `quantity` is a **cached balance**, read-only through the API; DB check `quantity >= 0`; soft-delete |
| `StockMovement` | append-only ledger: `in`, `out`, `adjust` (physical count), `sale`, `return` | signed `quantity`, `balance_after`, optional `invoice`; **invariant: item.quantity == Σ movements** |
| `SalesInvoice` | facture `FAC-YYYY-NNNN` | customer name/phone (snapshot), optional `customer` FK (seller account, RESTRICT), optional `agent` FK (SET_NULL), subtotal/discount/total/amount_paid, `issued`/`cancelled` |
| `SalesInvoiceItem` | invoice line | `code`/`name` **snapshotted** so reprints never change |
| `StockCustomer` | seller account `CLT-YYYY-NNNN` | name, phone, city, address, notes, `opening_balance` (debt from before the app, **fixed after creation**), soft-delete |
| `CustomerPayment` | money received on an account, `RCP-YYYY-NNNN` | `amount > 0` (DB check), date, method `cash/transfer/cheque/other`, note; **never edited or deleted, only voided** (`is_void`, who/when/why) |

FKs from the ledger and lines to items/invoices use `RESTRICT`: you cannot hard-delete a product with
history, but deleting a whole organization (cascade) works. A regression test covers this.

### Rules (in `stock/services.py`)
- `apply_movement` is the **only** code path that changes `quantity`; it refuses to go below 0.
- `issue_invoice`: one transaction; locks all items (ordered by pk), sums duplicate lines, rejects the
  **whole** invoice if any line lacks stock (the error lists every shortage), computes all money on the
  server (line price defaults to `sale_price`, can be overridden per line), validates
  `0 ≤ discount ≤ subtotal` and `0 ≤ amount_paid ≤ total`, then writes the lines and `sale` movements.
- After issue an invoice is **immutable** (lines, discount, currency, date). Only customer contact,
  agent link, notes and `amount_paid` can be PATCHed. **No DELETE (405)**: use `cancel`.
- `cancel_invoice`: returns every unit (`return` movements); a second cancel is rejected (no double restock).
- `adjust_stock(mode)`: `in` (+n), `out` (−n), `set` (physical count; the delta is computed).

**Seller accounts** (also in `services.py`):
- **Balance = opening_balance + Σ total(issued invoices) − Σ amount_paid(issued invoices) − Σ amount(non-void payments).**
  Positive = the seller owes us, negative = credit (they paid ahead). Cancelled invoices and void payments
  are ignored. It is always computed by the DB (`with_balances()` subqueries), never stored and never
  trusted from the client.
- Payments are **account-level lump sums**, not allocated to invoices. That is why the UI hides the
  per-invoice "record payment" button for invoices on an account and links to the statement instead.
- `issue_invoice` accepts `customer` (existing account; name/phone are snapshotted from it when blank) or
  `save_customer=true` (creates the account from name/phone **inside the same transaction**, so a
  rejected invoice never leaves an orphan seller). The seller cannot be changed after issue.
- A seller can be deleted (soft) only when the balance is exactly 0.
- `build_customer_statement(from, to)`: rows sorted by (date, created_at, invoice before its paid-at-sale
  row). Invoice = debit; amount paid at the counter = its own credit row; payment = credit. Each row has
  a running balance. With a period, earlier rows fold into "brought forward". Rows carry `method` and
  `units` as data so the client translates them. `closing_balance` with no period == the account balance (tested).

### API
| Method & path | Purpose |
|---|---|
| `GET/POST /api/stock-items/` | list (`?q=` code/name/category, `?low=1`) / create (`initial_quantity` = opening stock) |
| `GET/PATCH/DELETE /api/stock-items/{id}/` | detail / edit (not quantity) / soft-delete |
| `GET /api/stock-items/by-code/?code=` | exact, case-insensitive lookup (404 if missing) |
| `POST /api/stock-items/{id}/adjust/` | `{mode: in\|out\|set, quantity, note}` → `{item, movement}` |
| `GET /api/stock-items/{id}/movements/` | last 200 movements |
| `GET /api/stock-movements/` | read-only ledger (`?item=`, `?type=`) |
| `GET/POST /api/sales-invoices/` | list (`?agent=`, `?status=`, `?q=`) / issue `{customer_name, customer_phone, agent, invoice_date, currency, discount, amount_paid, notes, lines:[{item_id, quantity, unit_price?}]}` |
| `PATCH /api/sales-invoices/{id}/` | contact / agent / notes / amount_paid only |
| `POST /api/sales-invoices/{id}/cancel/` | `{reason}`, restocks |
| `GET/POST /api/stock-customers/` | list with `balance`, `invoiced_total`, `paid_total`, `last_invoice_date` (`?q=` name/phone/city/code, `?owing=1`) / create |
| `GET/PATCH/DELETE /api/stock-customers/{id}/` | detail / edit contact (not `opening_balance`) / soft-delete (400 unless balance is 0) |
| `GET /api/stock-customers/{id}/statement/?from=&to=` | statement (YYYY-MM-DD, 400 on a bad date) |
| `GET/POST /api/customer-payments/` | list (`?customer=`) / record `{customer, amount, payment_date?, method, note}`; no PATCH/DELETE (405) |
| `POST /api/customer-payments/{id}/void/` | `{reason}`; a second void is rejected |

`sales-invoices` also accepts `?customer=<id>`, and issue accepts `customer` / `save_customer`.

### UI (`/stock`, sidebar "Stock & Factures")
Four tabs, state in the URL (`?tab=sell|sellers|products|invoices&agent=<id>&customer=<id>`):
- **Sell**: autofocused search. Type or scan a code and press Enter to add it (again = +1). The dropdown
  shows stock and price; out-of-stock and unknown codes are refused, and the text is selected so the next
  scan replaces it. Lines have qty steppers and editable prices. The seller name autocompletes from seller
  accounts (by code when two share a name) and past walk-ins. A matching account is linked automatically:
  the phone fills in, and a box shows the current balance and the balance after this invoice. Otherwise
  the buyer is a walk-in, with a "save as seller" checkbox. Optional agent, discount, paid. "Create &
  print" issues the invoice and opens the printable facture.
- **Sellers** (`SellersPanel`): search, "owing only" filter, biggest debts first, total owed. Each row shows the
  balance (red owes / blue credit / green settled), invoiced, paid, last purchase. Actions: statement,
  record payment (prefilled with the balance, shows the balance after), edit, delete (blocked unless 0).
  The statement dialog has All / This month / custom dates, brought-forward, totals, closing balance,
  void on payment rows, record payment and **print** (`printStatement.ts`, all text escaped).
  `?customer=<id>` opens that seller's statement, then the param is cleared from the URL.
- **Products**: search, low-stock filter, add/edit/delete, and a "Movement" dialog (in/out/count + history).
- **Invoices**: search, filter by agent/status, totals and outstanding (walk-ins only), print, cancel.
  Walk-in invoices get "record payment"; invoices on an account show the seller code, which opens the statement.
- The Agent profile has an **Invoices** button → `/stock?tab=invoices&agent=<id>`.
- Stats header: products, units, low stock, today's sales, **owed by sellers** (click → Sellers tab).
  On phones, tabs stack icon over label and stat values wrap rather than truncate (no cut-off money).

Known simplifications (possible next steps): one currency per invoice (taken from the first line);
size/colour variants are separate codes; payments are not allocated to specific invoices (account-level);
no partial-return flow (cancel + re-issue instead); the stock page loads its data itself, not via `/bootstrap/`.

---

## 7. Auth & roles (verified)
- JWT login `POST /api/auth/token/`; refresh rotates and blacklists; `GET/PATCH /api/auth/me/`.
- **Public company registration exists** (`POST /api/auth/register/`), plus password reset and
  members management (`/api/auth/members/`). Organizations can be suspended; users soft-deactivated.
- Roles (`UserProfile.role`): `owner`, `admin` (org admins), `manager`, `employee` (domain writers), `readonly`.
  Legacy `china_admin`/`algeria_admin` are still accepted. `office`: `china` | `algeria`.
- Mirrored on the frontend in `src/lib/roles.ts` (`isOrgAdmin`, `canWriteDomain`, `isReadonly`).

---

## 8. Running, testing, gotchas

```bash
# Backend (needs PostgreSQL)
cd backend
export DJANGO_DEBUG=True DJANGO_SECRET_KEY=dev DB_NAME=... DB_USER=... DB_PASSWORD=... DB_HOST=localhost
python manage.py migrate
python manage.py create_user --username u --email u@x.com --password '...' --role owner --office algeria --org-name "Demo" --demo
python manage.py runserver 127.0.0.1:8080       # vite dev proxies /api → 127.0.0.1:8080
python manage.py test                           # 125 tests (stock: 43) as of 2026-12-16
python manage.py create_trial_account --username X --company "Y"   # client trial login + shoe demo data (docs/trial-account.md)

# Frontend
pnpm install && pnpm dev                        # http://localhost:3025
VITE_API_URL=/api pnpm build                    # VITE_API_URL is REQUIRED for production builds
```

Gotchas observed:
- `pnpm install --frozen-lockfile` **fails**: `pnpm-lock.yaml` has react-router 7.13.0 but `package.json`
  says `^7.11.0`. Any CI that uses a frozen lockfile will break until the lockfile is regenerated and committed.
- `manage.py test` prints `database "test_..." is being accessed by other users` at teardown. This comes from
  the concurrency tests' threads; the tests themselves pass. Drop the test DB with `dropdb --force` if a rerun complains.
- Type-check recipe: temporary tsconfig (`strict`, `jsx: react-jsx`, `moduleResolution: bundler`) with
  `paths` pointing `react` to `@types/react@18` installed in a scratch folder. There are ~45 pre-existing type errors elsewhere.
- Login is throttled (10/min). Automated browser tests that log in repeatedly can hit it.
