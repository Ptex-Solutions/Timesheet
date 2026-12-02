import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentAccess } from "@/lib/authz";
import { ArrowRight, Beaker, CalendarRange, FileSignature, PlusCircle, Users } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { Topbar } from "@/components/shared/app-topbar";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";

export default async function SandboxIndexPage() {
  const access = await getCurrentAccess();
  if (!access || !access.perms.has("sandbox.view")) redirect("/admin/dashboard");
  const canEdit = access.perms.has("sandbox.edit");

  const [grouped, parts, sessions] = await Promise.all([
    prisma.sandboxEntry.groupBy({
      by: ["sandboxLabel"],
      _count: { id: true },
      _min: { date: true, createdAt: true },
      _max: { date: true, updatedAt: true },
    }),
    // Per label: which clients / activities it covers and the row tags.
    prisma.sandboxEntry.groupBy({
      by: ["sandboxLabel", "clientId", "activityId", "isDeleted", "isAdded", "isModified"],
      _count: { id: true },
      _sum: { hours: true },
    }),
    prisma.sandboxSession.findMany(),
  ]);
  const sessionByLabel = new Map(sessions.map((s) => [s.label, s]));
  const sessionContractIds = sessions.flatMap((s) => (s.contractIds as number[]) ?? []);

  // Client/contracts come from the stored setup (SandboxSession). Older
  // sandboxes have none, so theirs are read off their rows (contract = the
  // row's Activity's contract).
  const [clients, activities, pickedContracts] = await Promise.all([
    prisma.master.findMany({
      where: { id: { in: [...new Set([...parts.map((p) => p.clientId), ...sessions.map((s) => s.clientId)])] } },
      select: { id: true, code: true, description: true },
    }),
    prisma.activity.findMany({
      where: { id: { in: [...new Set(parts.map((p) => p.activityId))] } },
      select: { id: true, contract: { select: { code: true } } },
    }),
    prisma.contract.findMany({ where: { id: { in: [...new Set(sessionContractIds)] } }, select: { id: true, code: true } }),
  ]);
  const pickedCode = new Map(pickedContracts.map((c) => [c.id, c.code]));
  const clientById = new Map(clients.map((c) => [c.id, c]));
  const contractCode = new Map(activities.map((a) => [a.id, a.contract?.code ?? null]));

  const labels = grouped
    .map((g) => {
      const mine = parts.filter((p) => p.sandboxLabel === g.sandboxLabel);
      const live = mine.filter((p) => !p.isDeleted);
      const count = (f: (p: (typeof mine)[number]) => boolean) => mine.filter(f).reduce((n, p) => n + p._count.id, 0);
      const session = sessionByLabel.get(g.sandboxLabel);
      const picked = (session?.contractIds as number[] | undefined) ?? null;
      return {
        label: g.sandboxLabel,
        rows: count((p) => !p.isDeleted),
        hours: live.reduce((h, p) => h + Number(p._sum.hours ?? 0), 0),
        added: count((p) => !p.isDeleted && p.isAdded),
        modified: count((p) => !p.isDeleted && p.isModified && !p.isAdded),
        deleted: count((p) => p.isDeleted),
        clients: (session ? [session.clientId] : [...new Set(mine.map((p) => p.clientId))])
          .map((id) => clientById.get(id) ?? { id, code: "?", description: null })
          .sort((a, b) => a.code.localeCompare(b.code)),
        // null = the sandbox was created for all of the client's contracts.
        contracts: picked
          ? picked.length
            ? picked.map((id) => pickedCode.get(id) ?? `#${id}`).sort()
            : null
          : [...new Set(mine.map((p) => contractCode.get(p.activityId)).filter((c): c is string => !!c))].sort(),
        dateFrom: g._min.date,
        dateTo: g._max.date,
        createdAt: g._min.createdAt,
        updatedAt: g._max.updatedAt,
      };
    })
    .sort((a, b) => (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0));

  return (
    <>
      <Topbar title="Sandbox MIS" subtitle="Manipulate before finalizing" />
      <div className="p-6">
        <PageHeader
          title="Sandbox Sessions"
          description="Editable copies of timesheet data — invisible to employees. Reassign, add, remove, or adjust entries before finalizing into an MIS report."
          actions={
            canEdit ? (
              <Button asChild>
                <Link href="/admin/sandbox/new"><PlusCircle className="h-4 w-4" /> New Sandbox</Link>
              </Button>
            ) : undefined
          }
        />

        {labels.length === 0 && (
          <Card>
            <CardContent className="text-center py-16">
              <div className="mx-auto h-12 w-12 rounded-xl bg-brand/10 text-brand flex items-center justify-center mb-4">
                <Beaker className="h-6 w-6" />
              </div>
              <h3 className="font-display text-lg font-semibold text-navy">No sandbox sessions yet</h3>
              <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
                Clone a date range of submitted timesheets into a sandbox label to start editing.
              </p>
              {canEdit && (
                <Button asChild className="mt-6">
                  <Link href="/admin/sandbox/new"><PlusCircle className="h-4 w-4" /> Create your first sandbox</Link>
                </Button>
              )}
            </CardContent>
          </Card>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mt-2">
          {labels.map((l) => (
            <Link
              key={l.label}
              href={`/admin/sandbox/${encodeURIComponent(l.label)}`}
              className="group block rounded-xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-200"
            >
              <div className="h-1 rounded-t-xl bg-brand-gradient" />
              <div className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-display text-base font-semibold text-navy truncate" title={l.label}>{l.label}</h3>
                    <p className="text-xs text-slate-500">Updated {formatDate(l.updatedAt)}</p>
                  </div>
                  <div className="h-9 w-9 shrink-0 rounded-lg bg-brand/10 text-brand flex items-center justify-center">
                    <Beaker className="h-4 w-4" />
                  </div>
                </div>

                <dl className="space-y-2 text-sm">
                  <Info icon={Users} label="Client">
                    {l.clients.map((c) => (
                      <span key={c.id} className="flex min-w-0 items-center gap-1.5">
                        <Chip>{c.code}</Chip>
                        {c.description && <span className="truncate text-xs text-slate-600" title={c.description}>{c.description}</span>}
                      </span>
                    ))}
                  </Info>
                  <Info icon={FileSignature} label="Contracts">
                    {l.contracts === null ? (
                      <span className="text-xs text-slate-600">All contracts</span>
                    ) : l.contracts.length ? (
                      l.contracts.map((c) => <Chip key={c}>{c}</Chip>)
                    ) : (
                      <span className="text-xs text-slate-400">None</span>
                    )}
                  </Info>
                  <Info icon={CalendarRange} label="Period">
                    <span className="text-xs text-slate-600 tabular-nums">{formatDate(l.dateFrom)} – {formatDate(l.dateTo)}</span>
                  </Info>
                </dl>

                <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-slate-500">Rows</p>
                    <p className="font-display text-lg font-bold text-navy tabular-nums">{l.rows}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-slate-500">Hours</p>
                    <p className="font-display text-lg font-bold text-brand tabular-nums">{l.hours.toFixed(2)}</p>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <div className="flex flex-wrap gap-1.5">
                    {l.added > 0 && <Badge variant="success">+{l.added} added</Badge>}
                    {l.modified > 0 && <Badge variant="warning">{l.modified} modified</Badge>}
                    {l.deleted > 0 && <Badge variant="danger">−{l.deleted} deleted</Badge>}
                    {l.added + l.modified + l.deleted === 0 && <Badge>No changes</Badge>}
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand">
                    Open <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}

function Info({ icon: Icon, label, children }: { icon: typeof Users; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <dt className="flex w-24 shrink-0 items-center gap-1.5 text-xs text-slate-500">
        <Icon className="h-3.5 w-3.5" /> {label}
      </dt>
      <dd className="flex min-w-0 flex-wrap gap-1">{children}</dd>
    </div>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return <span className="rounded-md bg-navy/5 px-1.5 py-0.5 font-mono text-[11px] font-medium text-navy">{children}</span>;
}
