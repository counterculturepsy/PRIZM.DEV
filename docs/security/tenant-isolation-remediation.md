# Tenant isolation remediation

Summary of three tenant-isolation findings and their fixes. The model is that every tenant table carries a `workspace_id`, and services receive a workspace scope identifying the caller's workspace, user and role.

## F-1: CRM mutations authorized only in server actions

**Issue.** The CRM service functions accepted a caller-supplied scope without re-checking it, so only the server actions stopped read-only members from writing.

**Fix.** A shared check (`src/server/workspaces/authorize.ts`) verifies three things: the role has the required capability, the user is an active member of an active workspace, and the stored role equals the role claimed by the scope. All eight CRM mutations (create lead, change stage, update details, add contact, add note, add task, complete task, suppress contact) call it first. A refusal is reported with one generic message that names no record.

## F-2: Invitation and membership authorization

**Issue.** `createWorkspaceInvitation` did not check the inviter's capability and accepted the `owner` role at runtime.

**Fix.**
- Creating an invitation requires `manage_members` with a live membership, checked inside the transaction.
- Only `admin`, `sales`, `developer` and `viewer` are invitable; any other role is refused at runtime.
- Accepting an invitation refuses an `owner` row, even one written around the service.
- `completeOnboarding` (workspace settings) requires `manage_workspace`.

## F-3: Workspace-scoped foreign key for `company_sources`

**Issue.** `company_sources.company_id` had only a single-column foreign key, so a row in one workspace could reference another workspace's company.

**Fix.** Migration `0020_company_sources_workspace_company_fk` adds `FOREIGN KEY (workspace_id, company_id) REFERENCES companies (workspace_id, id) ON DELETE CASCADE`, matching the existing `*_workspace_company_fk` convention. The single-column key is kept, so cascade behaviour is unchanged.

### Migration 0020 compatibility requirements
- The unique constraint `companies_workspace_id_unique` on `companies (workspace_id, id)` must exist (it does from earlier migrations).
- Every existing `company_sources` row must already satisfy the new key; otherwise the migration fails atomically and changes nothing.
- The statement takes a short SHARE ROW EXCLUSIVE lock on `company_sources` and `companies` while it validates existing rows.
- The application code and the migration do not depend on each other, so they can be released in either order.

### Preflight (read-only; run before applying to any shared database)
Zero rows means the migration is safe. Any row stops the release and must be repaired by a reviewed, per-row decision, never an automatic delete or reassignment.

```sql
select cs.id, cs.workspace_id as source_workspace, c.workspace_id as company_workspace
from company_sources cs
left join companies c on c.id = cs.company_id
where c.workspace_id is distinct from cs.workspace_id;

select count(*) from company_sources; -- table size, to judge lock time
```

### Rollback and recovery
- If the migration fails, nothing is applied. Run the preflight, repair the listed rows deliberately, and re-run.
- To roll back after success: `ALTER TABLE "company_sources" DROP CONSTRAINT "company_sources_workspace_company_fk";` This touches no data, and the single-column key remains.
- Reverting the application code needs no data change.

## Regression test results
Run on a fresh local database with all migrations applied:

| Check | Result |
|---|---|
| Vitest, whole suite | 99 files, 553 tests passed |
| New security suites (service, server action, route handler, authorization, migration) | 60 tests passed, in 3 repeated runs and 10 shuffled orders |
| Type check | 0 errors |
| Lint | clean |
| Production build | succeeds |
| Playwright E2E (desktop and mobile Chromium) | 50 passed, 2 skipped by the specs on mobile only, 0 failed |

The suites cover viewer, suspended, non-member and cross-workspace callers for every CRM mutation; invitation role handling; the foreign key on fresh, upgraded and inconsistent data; cascade behaviour; and rollback and re-apply.

## Testing limitations
- Route-handler tests replace the session provider, cookie access and redirects, so framework routing and middleware are exercised only by the browser suite, which has no dedicated cross-tenant journeys.
- The in-memory database used for service tests runs a single connection, so concurrency tests show serialization, not parallel contention.
- Connection pooling and managed-database behaviour are untested.
- The CRM authorization check runs immediately before each mutation rather than inside its transaction, leaving a window of milliseconds in which a member suspended at that moment could complete one write.
- Other services still trust a caller-supplied scope; a phased row-level security layer is a recommended follow-up and is not part of this change.
