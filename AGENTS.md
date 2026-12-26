\# DealKarta Repository Rules



Always read `docs/SPEC.md`, `docs/API.md`, and `db/schema.sql` before planning or writing code for any milestone. Follow `docs/PROMPTS.md` one milestone at a time.



Internal package, database, cookie and code identifiers intentionally remain `propnexa` / `pnx` / `PNX-` for stability.



\## Locked Stack

\- Monorepo: pnpm workspaces (`apps/api`, `apps/web`, `packages/shared`)

\- Backend: NestJS 12 modular monolith (`/api/v1/...`), Drizzle ORM pinned to `0.45.4`, `drizzle-kit@0.31.11`, `node-postgres` (`pg`), PostgreSQL 17+

\- Do NOT install Prisma, TypeORM, or `drizzle-orm@1.0.0-rc.\*`.

\- Frontend: Next.js 16 App Router (one app with `(public)`, `(auth)`, `(partner)`, `(builder)`, `(admin)` route groups), Tailwind CSS v4 + shadcn/ui (`tw-animate-css`, not `tailwindcss-animate`).

\- Local dev stubs only: `LocalDiskStorageAdapter` (`./var/uploads`) and console `OtpSender`. Zero paid API keys required.



\## Non-Negotiable Invariants

\- All money is `BIGINT` paise (`1 INR = 100 paise`). All rates are integer `bps` (`7.5% = 750`). Never use JS floats for currency math; use shared `BigInt` `mulBps()`.

\- No mutable `wallet\_balance` column anywhere. Balances derive strictly from append-only `commission\_ledger\_entries`.

\- Never write `UPDATE`/`DELETE` queries against `lead\_commercial\_terms`, `commission\_ledger\_entries`, `lead\_status\_history`, or `audit\_logs`.

\- Duplicate-lead check is per project (`uq\_active\_lead\_per\_project\_buyer`), with 48h builder SLA and 60d protection from acceptance.

\- Partner tier locks immutably at `BOOKING\_VERIFIED` onto `bookings.locked\_\*`.

\- Zero business logic in Next.js Server Actions. All auth, RBAC, tenant scoping, dedupe, and commission logic lives in NestJS.

\- Public `/api/v1/public/projects\*` endpoints must strip commission/mandate fields server-side.

\- `OPS\_ADMIN` / `SUPER\_ADMIN` routes require TOTP MFA (`mfa\_verified: true`).

\- Do NOT hardcode a single RERA regex across HR, DL, UP, and GJ.

\- Never generate fake testimonials or fabricated platform stats on public pages.



\## Verification \& Workflow

\- Design tokens: Navy `#10243A`, Emerald `#16A078`, Background `#F5F7FA`, `tabular-nums` on every INR amount, ID, and bps value.

\- After code changes, run relevant tests and `pnpm build` for affected packages. Report exact pass/fail output—never claim a command passed without running it.

\- Work in Windows PowerShell-compatible commands (do not assume bash-only syntax like `rm -rf` or `export`).



