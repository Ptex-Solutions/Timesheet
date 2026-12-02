"use client";

import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { roleKey, type AnalysisBlock, type Cell } from "@/lib/sandbox-analysis";

const n = (v: number) => v.toFixed(2);

// Fixed grid: Task column + equal-width number columns, so every role group
// lines up. Billed above budget = red; Actual above budget = amber.
const TASK_W = 240;
const NUM_W = 92;
const th = "px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500";
const td = "px-3 py-2.5 text-sm tabular-nums text-right";

function Cells({ c, total }: { c: Cell; total?: boolean }) {
  const over = c.billed > c.budget;
  return (
    <>
      <td className={cn(td, "border-l border-slate-200 text-slate-500", !c.budget && "text-slate-300")}>{n(c.budget)}</td>
      <td className={cn(td, c.actual > c.budget && c.budget > 0 ? "text-amber-600" : "text-slate-700", !c.actual && "text-slate-300")}>
        {n(c.actual)}
      </td>
      <td
        className={cn(
          td,
          "bg-brand-50/40",
          total ? "font-bold" : "font-semibold",
          over ? "text-red-600" : "text-navy",
          !c.billed && "font-normal text-slate-300"
        )}
      >
        {n(c.billed)}
      </td>
    </>
  );
}

const SubHead = () => (
  <>
    <th className={cn(th, "text-right border-l border-slate-200")}>Budget</th>
    <th className={cn(th, "text-right")}>Actual</th>
    <th className={cn(th, "text-right bg-brand-50/60 text-brand-700")}>Billed</th>
  </>
);

const taskTh = cn(th, "sticky left-0 z-10 bg-slate-50 text-left");

function TaskCell({ code, name }: { code: string; name: string }) {
  return (
    <td className="sticky left-0 z-10 bg-white px-3 py-2.5 group-hover:bg-slate-50">
      <p className="truncate font-mono text-xs font-semibold text-navy">{code}</p>
      {name && <p className="truncate text-xs text-slate-500" title={name}>{name}</p>}
    </td>
  );
}

function Grid({ groups, children }: { groups: number; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full table-fixed border-collapse" style={{ minWidth: TASK_W + groups * 3 * NUM_W }}>
        <colgroup>
          <col style={{ width: TASK_W }} />
          {Array.from({ length: groups * 3 }, (_, i) => (
            <col key={i} />
          ))}
        </colgroup>
        {children}
      </table>
    </div>
  );
}

function Block({ b }: { b: AnalysisBlock }) {
  const rowCls = "group border-b border-slate-100 hover:bg-slate-50";
  const totalCls = "border-t-2 border-slate-200 bg-slate-50 font-semibold";
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
        <h3 className="font-display font-semibold text-navy">
          {b.contract.id === null ? "No contract" : <>Contract <span className="font-mono">{b.contract.code}</span></>}
        </h3>
        <div className="flex gap-4 text-xs tabular-nums text-slate-500">
          <span>Budget <strong className="text-slate-800">{n(b.total.budget)}</strong></span>
          <span>Actual <strong className="text-slate-800">{n(b.total.actual)}</strong></span>
          <span>
            Billed <strong className={b.total.billed > b.total.budget ? "text-red-600" : "text-navy"}>{n(b.total.billed)}</strong> h
          </span>
        </div>
      </div>

      {/* All roles together */}
      <Grid groups={1}>
        <thead className="border-b border-slate-200 bg-slate-50">
          <tr>
            <th className={taskTh}>Tasks</th>
            <SubHead />
          </tr>
        </thead>
        <tbody>
          {b.rows.map((r) => (
            <tr key={r.key} className={rowCls}>
              <TaskCell code={r.code} name={r.name} />
              <Cells c={r.total} />
            </tr>
          ))}
          <tr className={totalCls}>
            <td className="sticky left-0 z-10 bg-slate-50 px-3 py-2.5 text-sm text-navy">Total</td>
            <Cells c={b.total} total />
          </tr>
        </tbody>
      </Grid>

      {/* Role-wise */}
      {b.roles.length > 0 && (
        <div className="border-t border-slate-200">
          <p className="px-4 pb-2 pt-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500">By role</p>
          <Grid groups={b.roles.length}>
            <thead className="border-y border-slate-200 bg-slate-50">
              <tr>
                <th className={taskTh} />
                {b.roles.map((r) => (
                  <th
                    key={roleKey(r.id)}
                    colSpan={3}
                    className="border-b border-l border-slate-200 bg-slate-100 px-3 py-2 text-center text-xs font-bold tracking-wide text-navy"
                  >
                    {r.code}
                  </th>
                ))}
              </tr>
              <tr>
                <th className={taskTh}>Tasks</th>
                {b.roles.map((r) => (
                  <SubHead key={roleKey(r.id)} />
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((row) => (
                <tr key={row.key} className={rowCls}>
                  <TaskCell code={row.code} name={row.name} />
                  {b.roles.map((r) => (
                    <Cells key={roleKey(r.id)} c={row.byRole[roleKey(r.id)]} />
                  ))}
                </tr>
              ))}
              <tr className={totalCls}>
                <td className="sticky left-0 z-10 bg-slate-50 px-3 py-2.5 text-sm text-navy">Total</td>
                {b.roles.map((r) => (
                  <Cells key={roleKey(r.id)} c={b.roleTotals[roleKey(r.id)]} total />
                ))}
              </tr>
            </tbody>
          </Grid>
        </div>
      )}
    </Card>
  );
}

export function SandboxAnalyse({ label }: { label: string }) {
  // Same key prefix as the rows, so every sandbox edit refreshes it too.
  const { data, isLoading } = useQuery({
    queryKey: ["sandbox", label, "analysis"],
    queryFn: async () => {
      const r = await fetch(`/api/sandbox/${encodeURIComponent(label)}/analysis`);
      const j = await r.json();
      return (j.data ?? []) as AnalysisBlock[];
    },
  });

  if (isLoading) {
    return (
      <Card className="p-12 text-center text-slate-400">
        <Loader2 className="mx-auto h-5 w-5 animate-spin" />
      </Card>
    );
  }
  if (!data?.length) return <Card className="p-12 text-center text-sm text-slate-400">Nothing to analyse yet.</Card>;

  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">
        <strong>Budget</strong> = contract budget · <strong>Actual</strong> = hours on the employees&apos; real timesheets ·{" "}
        <strong>Billed</strong> = hours in this sandbox. <span className="text-red-600">Red</span> = billed over budget,{" "}
        <span className="text-amber-600">amber</span> = actual over budget.
      </p>
      {data.map((b) => (
        <Block key={b.contract.id ?? "none"} b={b} />
      ))}
    </div>
  );
}
