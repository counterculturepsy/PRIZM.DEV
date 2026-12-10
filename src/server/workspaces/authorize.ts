import { and, eq } from "drizzle-orm";
import { hasCapability, WorkspaceAccessError, type WorkspaceCapability, type WorkspaceScope } from "@/modules/workspaces/scope";
import type { Database } from "@/server/db";
import { workspaceMembers, workspaces } from "@/server/db/schema";

type Executor = Pick<Database, "select">;

/**
 * Service-boundary authorization. A WorkspaceScope is only a claim; this proves it against the database on every call:
 * the role grants the capability, the caller is still an active member of an active workspace, and the stored role still
 * equals the claimed one (so a demoted, suspended or removed member holding an older scope is refused).
 * Throws the generic WorkspaceAccessError so callers can map it to their own sanitized, domain-specific message.
 */
export async function assertScopeCapability(executor: Executor, scope: WorkspaceScope, capability: WorkspaceCapability): Promise<void> {
  if (!hasCapability(scope, capability)) throw new WorkspaceAccessError();
  const [member] = await executor.select({ role: workspaceMembers.role }).from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(and(
      eq(workspaceMembers.workspaceId, scope.workspaceId),
      eq(workspaceMembers.userId, scope.userId),
      eq(workspaceMembers.status, "active"),
      eq(workspaces.status, "active"),
    )).limit(1);
  if (!member || member.role !== scope.role) throw new WorkspaceAccessError();
}
