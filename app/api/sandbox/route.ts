import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { audit, badRequest, parseId, readJsonBody, requirePermission } from "@/lib/api-utils";
import { sandboxCreateSchema, sandboxEntrySchema } from "@/lib/validations";
import { resolveTimesheetRefs } from "@/lib/timesheet-refs";
import { dayCount, isoYearWeek, weekLabelForDate, weekdayKey } from "@/lib/utils";

// GET: list distinct sandbox labels with counts
export async function GET(_req: NextRequest) {
  const access = await requirePermission("sandbox.view");
  if (access instanceof NextResponse) return access;

  const grouped = await prisma.sandboxEntry.groupBy({
    by: ["sandboxLabel"],
    _count: { id: true },
    _min: { date: true, createdAt: true },
    _max: { date: true, updatedAt: true },
  });

  const data = grouped.map((g) => ({
    label: g.sandboxLabel,
    count: g._count.id,
    dateFrom: g._min.date,
    dateTo: g._max.date,
    createdAt: g._min.createdAt,
    updatedAt: g._max.updatedAt,
  }));

  return NextResponse.json({ data });
}

// POST: clone real timesheets into a new sandbox label.
// Scope: client + date range (required), optionally narrowed to a contract,
// an activity and/or a SOW task (TASK master, across activities). Only
// SUBMITTED/APPROVED rows: drafts are the employee's unsubmitted work.
// { dryRun: true } returns the match count without creating anything.
export async function POST(req: NextRequest) {
  const access = await requirePermission("sandbox.edit");
  if (access instanceof NextResponse) return access;
  const { user } = access;

  const json = await readJsonBody(req);
  if (json instanceof NextResponse) return json;
  const parsed = sandboxCreateSchema.safeParse(json.body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid input", details: parsed.error.flatten() }, { status: 400 });
  const { sandboxLabel, clientId, dateFrom, dateTo, activityId, taskMasterId, dryRun } = parsed.data;
  const contractIds = [...new Set(parsed.data.contractIds ?? [])];

  // The optional filters must agree with the client (and each other), so a
  // stale form can't silently produce an empty or unrelated sandbox.
  const [client, contracts, activity] = await Promise.all([
    prisma.master.findUnique({ where: { id: clientId } }),
    contractIds.length ? prisma.contract.findMany({ where: { id: { in: contractIds } }, select: { clientId: true } }) : [],
    activityId ? prisma.activity.findUnique({ where: { id: activityId } }) : null,
  ]);
  if (!client || client.type !== "CLIENT") return badRequest("Unknown client");
  if (contracts.length !== contractIds.length || contracts.some((c) => c.clientId !== clientId)) {
    return badRequest("A selected contract does not belong to the selected client");
  }
  if (activityId) {
    if (!activity || activity.clientId !== clientId) return badRequest("Activity does not belong to the selected client");
    if (contractIds.length && !contractIds.includes(activity.contractId ?? -1)) {
      return badRequest("Activity does not belong to the selected contracts");
    }
  }
  if (taskMasterId) {
    const m = await prisma.master.findUnique({ where: { id: taskMasterId } });
    if (!m || m.type !== "TASK") return badRequest("Unknown task");
  }

  const where: Prisma.TimesheetWhereInput = {
    date: { gte: new Date(dateFrom), lte: new Date(dateTo) },
    status: { in: ["SUBMITTED", "APPROVED"] },
    clientId,
    ...(activityId ? { activityId } : {}),
    ...(contractIds.length ? { activity: { contractId: { in: contractIds } } } : {}),
    ...(taskMasterId ? { task: { contractTask: { taskMasterId } } } : {}),
  };

  if (dryRun) {
    const [count, hours] = await Promise.all([
      prisma.timesheet.count({ where }),
      prisma.timesheet.aggregate({ where, _sum: { hours: true } }),
    ]);
    return NextResponse.json({ data: { count, hours: Number(hours._sum.hours ?? 0) } });
  }

  if (!sandboxLabel) return badRequest("Sandbox label is required");
  const existing =
    (await prisma.sandboxEntry.findFirst({ where: { sandboxLabel } })) ??
    (await prisma.sandboxSession.findUnique({ where: { label: sandboxLabel } }));
  if (existing) return NextResponse.json({ error: "Sandbox label already exists" }, { status: 409 });

  const source = await prisma.timesheet.findMany({ where });
  if (!source.length) return badRequest("No submitted or approved timesheets match these filters");

  const created = await prisma.$transaction(async (tx) => {
    await tx.sandboxSession.create({
      data: {
        label: sandboxLabel, clientId, contractIds, activityId: activityId ?? null, taskMasterId: taskMasterId ?? null,
        dateFrom: new Date(dateFrom), dateTo: new Date(dateTo), createdById: user.id,
      },
    });
    return tx.sandboxEntry.createMany({
    data: source.map((t) => ({
      originalId: t.id,
      userId: t.userId,
      clientId: t.clientId,
      activityId: t.activityId,
      taskId: t.taskId,
      date: t.date,
      weekNo: t.weekNo,
      weekLabel: t.weekLabel,
      description: t.description,
      hours: t.hours,
      minutes: t.minutes,
      type: t.type,
      sat: t.sat, sun: t.sun, mon: t.mon, tue: t.tue, wed: t.wed, thu: t.thu, fri: t.fri,
      sandboxLabel,
    })),
    });
  });

  await audit({
    userId: user.id,
    action: "create",
    entity: "Sandbox",
    entityId: sandboxLabel,
    meta: { rowsCloned: created.count, dateFrom, dateTo, clientId, contractIds, activityId, taskMasterId },
  });

  return NextResponse.json({ data: { sandboxLabel, rows: created.count } }, { status: 201 });
}

// PUT: add or update a single sandbox entry (in-sandbox edit)
export async function PUT(req: NextRequest) {
  const access = await requirePermission("sandbox.edit");
  if (access instanceof NextResponse) return access;
  const { user } = access;
  const json = await readJsonBody(req);
  if (json instanceof NextResponse) return json;
  const body = json.body;
  const hasId = body?.id !== undefined && body?.id !== null && body?.id !== "";
  const id = hasId ? parseId(body.id) : null;
  if (hasId && !id) return badRequest("Invalid id");

  if (id) {
    // update existing
    const existing = await prisma.sandboxEntry.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const v = body;
    const data: any = {
      description: v.description ?? existing.description,
      hours: v.hours ?? Number(existing.hours),
      minutes: Math.round((v.hours ?? Number(existing.hours)) * 60),
      type: v.type ?? existing.type,
      managerNote: v.managerNote ?? existing.managerNote,
    };
    if (v.userId) data.userId = Number(v.userId);
    if (v.clientId != null || v.activityId != null || v.taskId != null) {
      // Task must belong to the Activity; clientId is derived from it.
      // Unchanged ids may reference since-deactivated rows.
      const activityId = v.activityId != null ? parseId(v.activityId) : existing.activityId;
      const taskId = v.taskId != null ? parseId(v.taskId) : existing.taskId;
      if (!activityId || !taskId) return badRequest("Invalid activityId or taskId");
      const resolved = await resolveTimesheetRefs(activityId, taskId, {
        activityId: existing.activityId,
        taskId: existing.taskId,
      });
      if (!resolved.ok) return badRequest(resolved.error);
      data.clientId = resolved.refs.clientId;
      data.activityId = resolved.refs.activityId;
      data.taskId = resolved.refs.taskId;
      // Follow the new activity's type unless the manager overrode it.
      if (v.type == null && resolved.refs.activityId !== existing.activityId) data.type = resolved.refs.type;
    }
    if (v.date) {
      const d = new Date(v.date);
      data.date = d;
      data.weekNo = isoYearWeek(d).week;
      data.weekLabel = weekLabelForDate(d);
    }
    // Day columns follow the final date and hours (also when only hours change).
    const finalDate: Date = data.date ?? existing.date;
    data.sat = 0; data.sun = 0; data.mon = 0; data.tue = 0; data.wed = 0; data.thu = 0; data.fri = 0;
    (data as any)[weekdayKey(finalDate)] = data.hours;

    // "Modified" = differs from the real timesheet it was cloned from, so
    // editing a row back to its original values clears the flag. The admin
    // note is sandbox-only and doesn't count. Added rows / rows whose original
    // is gone stay modified.
    const original = existing.originalId && !existing.isAdded
      ? await prisma.timesheet.findUnique({ where: { id: existing.originalId } })
      : null;
    const next = { ...existing, ...data };
    data.isModified = original
      ? next.userId !== original.userId ||
        next.clientId !== original.clientId ||
        next.activityId !== original.activityId ||
        next.taskId !== original.taskId ||
        finalDate.toISOString().slice(0, 10) !== original.date.toISOString().slice(0, 10) ||
        Number(next.hours) !== Number(original.hours) ||
        next.description !== original.description ||
        next.type !== original.type
      : true;
    const updated = await prisma.sandboxEntry.update({ where: { id }, data });
    await audit({ userId: user.id, action: "update", entity: "SandboxEntry", entityId: id });
    return NextResponse.json({ data: updated });
  }

  // create new
  const parsed = sandboxEntrySchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid input", details: parsed.error.flatten() }, { status: 400 });
  const v = parsed.data;
  const resolved = await resolveTimesheetRefs(v.activityId, v.taskId);
  if (!resolved.ok) return badRequest(resolved.error);
  const refs = resolved.refs;
  const d = new Date(v.date);
  const dayKey = weekdayKey(d);
  const dayHours: Record<string, number> = { sat:0, sun:0, mon:0, tue:0, wed:0, thu:0, fri:0 };
  dayHours[dayKey] = v.hours;

  const created = await prisma.sandboxEntry.create({
    data: {
      sandboxLabel: v.sandboxLabel,
      userId: v.userId,
      clientId: refs.clientId,
      activityId: refs.activityId,
      taskId: refs.taskId,
      date: d,
      weekNo: isoYearWeek(d).week,
      weekLabel: weekLabelForDate(d),
      description: v.description,
      hours: v.hours,
      minutes: Math.round(v.hours * 60),
      type: v.type ?? refs.type,
      sat: dayHours.sat, sun: dayHours.sun, mon: dayHours.mon,
      tue: dayHours.tue, wed: dayHours.wed, thu: dayHours.thu, fri: dayHours.fri,
      managerNote: v.managerNote ?? null,
      isAdded: true,
    },
  });
  await audit({ userId: user.id, action: "create", entity: "SandboxEntry", entityId: created.id });
  return NextResponse.json({ data: created }, { status: 201 });
}

// Undo a soft-delete: { id } → the row is active in the sandbox again.
export async function PATCH(req: NextRequest) {
  const access = await requirePermission("sandbox.delete");
  if (access instanceof NextResponse) return access;
  const json = await readJsonBody(req);
  if (json instanceof NextResponse) return json;
  const id = parseId(json.body?.id);
  if (!id) return badRequest("Invalid id");
  const row = await prisma.sandboxEntry.findUnique({ where: { id }, select: { isDeleted: true } });
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await prisma.sandboxEntry.update({ where: { id }, data: { isDeleted: false } });
  await audit({ userId: access.user.id, action: "restore", entity: "SandboxEntry", entityId: id });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const access = await requirePermission("sandbox.delete");
  if (access instanceof NextResponse) return access;
  const { user } = access;
  const id = Number(req.nextUrl.searchParams.get("id"));
  const label = req.nextUrl.searchParams.get("label");

  if (id) {
    await prisma.sandboxEntry.update({ where: { id }, data: { isDeleted: true } });
    await audit({ userId: user.id, action: "soft-delete", entity: "SandboxEntry", entityId: id });
    return NextResponse.json({ ok: true });
  }
  if (label) {
    const [result] = await prisma.$transaction([
      prisma.sandboxEntry.deleteMany({ where: { sandboxLabel: label } }),
      prisma.sandboxSession.deleteMany({ where: { label } }),
    ]);
    await audit({ userId: user.id, action: "purge", entity: "Sandbox", entityId: label, meta: { rows: result.count } });
    return NextResponse.json({ ok: true, removed: result.count });
  }
  return NextResponse.json({ error: "Missing id or label" }, { status: 400 });
}
