import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/api-utils";
import { buildSandboxAnalysis, type AnalysisLine } from "@/lib/sandbox-analysis";

// Analyse tab: Actual (real timesheets the sandbox was cloned from) vs
// Budget (contract) vs Billed (sandbox rows now), per contract / task / role.
export async function GET(_req: NextRequest, ctx: { params: { label: string } }) {
  const access = await requirePermission("sandbox.view");
  if (access instanceof NextResponse) return access;
  const label = decodeURIComponent(ctx.params.label);

  const [entries, session] = await Promise.all([
    prisma.sandboxEntry.findMany({
      where: { sandboxLabel: label },
      select: { originalId: true, userId: true, activityId: true, taskId: true, hours: true, isDeleted: true },
    }),
    prisma.sandboxSession.findUnique({ where: { label } }),
  ]);

  // Actual = every cloned original (also ones deleted from the sandbox: the work happened).
  const originals = await prisma.timesheet.findMany({
    where: { id: { in: entries.map((e) => e.originalId).filter((id): id is number => id !== null) } },
    select: { id: true, userId: true, activityId: true, taskId: true, hours: true, resourceTypeId: true },
  });
  const origById = new Map(originals.map((o) => [o.id, o]));
  const billedEntries = entries.filter((e) => !e.isDeleted);

  const taskIds = [...new Set([...entries.map((e) => e.taskId), ...originals.map((o) => o.taskId)])];
  const tasks = await prisma.task.findMany({
    where: { id: { in: taskIds } },
    select: {
      id: true, taskId: true, taskName: true, contractTaskId: true,
      activity: { select: { contractId: true } },
      contractTask: { select: { taskMaster: { select: { code: true, description: true } } } },
    },
  });
  const taskById = new Map(tasks.map((t) => [t.id, t]));

  // Billing role of a sandbox row: the original's snapshot while the row still
  // has the original's employee and Activity; otherwise the employee's role on
  // the (new) Activity.
  const members = await prisma.activityMember.findMany({
    where: { activityId: { in: [...new Set(billedEntries.map((e) => e.activityId))] }, userId: { in: [...new Set(billedEntries.map((e) => e.userId))] } },
    select: { activityId: true, userId: true, resourceTypeId: true },
  });
  const memberRole = new Map(members.map((m) => [`${m.activityId}:${m.userId}`, m.resourceTypeId]));

  const line = (taskId: number, roleId: number | null, hours: number): AnalysisLine => {
    const t = taskById.get(taskId);
    return {
      contractId: t?.activity.contractId ?? null,
      taskKey: t?.contractTaskId ? `ct:${t.contractTaskId}` : `t:${t?.taskId ?? taskId}`,
      taskCode: t?.contractTask?.taskMaster.code ?? t?.taskId ?? `#${taskId}`,
      taskName: t?.contractTask?.taskMaster.description ?? t?.taskName ?? "",
      roleId,
      hours,
    };
  };

  const actual = originals.map((o) => line(o.taskId, o.resourceTypeId, Number(o.hours)));
  const billed = billedEntries.map((e) => {
    const o = e.originalId ? origById.get(e.originalId) : undefined;
    const role =
      o && o.userId === e.userId && o.activityId === e.activityId
        ? o.resourceTypeId
        : memberRole.get(`${e.activityId}:${e.userId}`) ?? null;
    return line(e.taskId, role, Number(e.hours));
  });

  const contractIds = [
    ...new Set([
      ...[...actual, ...billed].map((l) => l.contractId).filter((id): id is number => id !== null),
      ...(((session?.contractIds as number[] | null) ?? [])),
    ]),
  ];
  const contracts = await prisma.contract.findMany({
    where: { id: { in: contractIds } },
    orderBy: { code: "asc" },
    select: {
      id: true, code: true,
      rates: { orderBy: { id: "asc" }, select: { resourceType: { select: { id: true, code: true } } } },
      tasks: {
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        select: {
          id: true,
          taskMaster: { select: { code: true, description: true } },
          budgets: { select: { resourceTypeId: true, hours: true } },
        },
      },
    },
  });

  const roleIds = [...new Set([...actual, ...billed].map((l) => l.roleId).filter((id): id is number => id !== null))];
  const roleRows = await prisma.master.findMany({ where: { id: { in: roleIds } }, select: { id: true, code: true } });

  const data = buildSandboxAnalysis({
    roleCodes: Object.fromEntries(roleRows.map((r) => [r.id, r.code])),
    contracts: contracts.map((c) => ({
      id: c.id,
      code: c.code,
      roles: c.rates.map((r) => r.resourceType),
      tasks: c.tasks.map((t) => ({
        key: `ct:${t.id}`,
        code: t.taskMaster.code,
        name: t.taskMaster.description ?? "",
        budgets: Object.fromEntries(t.budgets.map((b) => [b.resourceTypeId, Number(b.hours)])),
      })),
    })),
    actual,
    billed,
  });

  return NextResponse.json({ data });
}
