"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import {
  Pencil,
  PlusCircle,
  Trash2,
  Undo2,
  Loader2,
  Save,
  ShieldAlert,
  GitCompare,
  X,
  Check,
  CheckCircle2,
  ArrowRightLeft,
  BarChart3,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { formatDate } from "@/lib/utils";
import { SandboxAnalyse } from "./analyse";

type User = { id: number; name: string; employeeCode: string };
type Client = {
  id: number;
  clientCode: string;
  clientName: string;
  activities: Array<{
    id: number;
    activityId: string;
    description: string;
    typeCode: string;
    tasks: Array<{ id: number; taskId: string; taskName: string; poRef: string | null }>;
  }>;
};
type Entry = any;

// Select sentinel meaning "use the selected activity's TYPE" (Radix Select
// items can't have an empty value).
const FROM_ACTIVITY = "__from_activity__";

export function SandboxEditor({
  label,
  users,
  clients,
  canEdit,
  canDelete,
  canFinalize,
}: {
  label: string;
  users: User[];
  clients: Client[];
  canEdit: boolean;
  canDelete: boolean;
  canFinalize: boolean;
}) {
  const qc = useQueryClient();
  const router = useRouter();
  const [editing, setEditing] = useState<Entry | null>(null);
  const [adding, setAdding] = useState(false);
  const [showFinalize, setShowFinalize] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["sandbox", label],
    queryFn: async () => {
      const r = await fetch(`/api/sandbox/${encodeURIComponent(label)}`);
      const j = await r.json();
      return j.data as Entry[];
    },
  });

  const entries = (data ?? []).filter((e) => !e.isDeleted);
  const removed = (data ?? []).filter((e) => e.isDeleted);
  const added = entries.filter((e) => e.isAdded);
  const modified = entries.filter((e) => e.isModified && !e.isAdded);

  const totals = useMemo(() => {
    const total = entries.reduce((s, r) => s + Number(r.hours), 0);
    return { total, count: entries.length };
  }, [entries]);

  // No confirm: a deleted row stays in the table (red, struck through) and
  // can be restored with Undo.
  async function softDelete(id: number) {
    const r = await fetch(`/api/sandbox?id=${id}`, { method: "DELETE" });
    if (r.ok) {
      toast.success("Row deleted from sandbox", { action: { label: "Undo", onClick: () => restore(id) } });
      qc.invalidateQueries({ queryKey: ["sandbox", label] });
    } else {
      toast.error("Failed");
    }
  }

  async function restore(id: number) {
    const r = await fetch("/api/sandbox", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (r.ok) {
      toast.success("Row restored");
      qc.invalidateQueries({ queryKey: ["sandbox", label] });
    } else {
      toast.error("Failed");
    }
  }

  async function purgeAll() {
    if (!confirm(`Delete the ENTIRE sandbox "${label}"? Original timesheets stay intact.`)) return;
    const r = await fetch(`/api/sandbox?label=${encodeURIComponent(label)}`, { method: "DELETE" });
    if (r.ok) {
      toast.success("Sandbox deleted");
      router.push("/admin/sandbox");
    } else toast.error("Failed");
  }

  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-4">
        <Stat label="Active rows" value={String(entries.length)} />
        <Stat label="Total hours" value={totals.total.toFixed(2)} accent />
        <Stat label="Added" value={String(added.length)} color="emerald" />
        <Stat label="Modified" value={String(modified.length)} color="amber" />
      </div>

      <Tabs defaultValue="rows">
        <div className="flex items-center justify-between mb-2">
          <TabsList>
            <TabsTrigger value="rows">Rows ({entries.length})</TabsTrigger>
            <TabsTrigger value="analyse">
              <BarChart3 className="h-3.5 w-3.5 mr-1" /> Analyse
            </TabsTrigger>
            <TabsTrigger value="diff">
              <GitCompare className="h-3.5 w-3.5 mr-1" /> Diff
            </TabsTrigger>
          </TabsList>
          <div className="flex items-center gap-2">
            {canEdit && (
              <Button variant="outline" onClick={() => setAdding(true)}>
                <PlusCircle className="h-4 w-4" /> Add row
              </Button>
            )}
            {canFinalize && (
              <Button variant="success" onClick={() => setShowFinalize(true)}>
                <Save className="h-4 w-4" /> Finalize as MIS
              </Button>
            )}
            {canDelete && (
              <Button variant="ghost" className="text-red-600 hover:bg-red-50" onClick={purgeAll}>
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>

        <TabsContent value="rows">
          <Card className="overflow-x-auto">
            {isLoading ? (
              <div className="p-12 text-center text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin mx-auto" />
              </div>
            ) : (
              <table className="table-clean">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Employee</th>
                    <th>Client</th>
                    <th>Activity</th>
                    <th>Task</th>
                    <th>Description</th>
                    <th className="text-right">Hours</th>
                    <th>Type</th>
                    <th>Tag</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {(data ?? []).length === 0 && (
                    <tr><td colSpan={10} className="text-center py-12 text-slate-400">No rows in this sandbox.</td></tr>
                  )}
                  {(data ?? []).map((e) =>
                    e.isDeleted ? (
                      <tr key={e.id} className="bg-red-50/70 text-red-700/80 hover:bg-red-50">
                        <td className="line-through decoration-red-400">{formatDate(e.date)}</td>
                        <td className="line-through decoration-red-400">
                          <p className="font-medium">{e.user?.name}</p>
                          <p className="text-xs font-mono">{e.user?.employeeCode}</p>
                        </td>
                        <td className="line-through decoration-red-400 font-mono text-xs">{e.client?.code}</td>
                        <td className="line-through decoration-red-400 font-mono text-xs">{e.activity?.activityId}</td>
                        <td className="line-through decoration-red-400 font-mono text-xs">{e.task?.taskId}</td>
                        <td className="line-through decoration-red-400 max-w-xs truncate">{e.description}</td>
                        <td className="line-through decoration-red-400 text-right font-semibold tabular-nums">{Number(e.hours).toFixed(2)}</td>
                        <td className="line-through decoration-red-400 text-xs">{e.type}</td>
                        <td><Badge variant="danger">Deleted</Badge></td>
                        <td className="text-right">
                          {canDelete && (
                            <Button size="sm" variant="ghost" className="text-red-700 hover:bg-red-100" onClick={() => restore(e.id)} disabled={!!editing}>
                              <Undo2 className="h-3.5 w-3.5" /> Undo
                            </Button>
                          )}
                        </td>
                      </tr>
                    ) : editing?.id === e.id ? (
                      <InlineEditRow
                        key={e.id}
                        label={label}
                        entry={e}
                        users={users}
                        clients={clients}
                        onDone={(saved) => {
                          setEditing(null);
                          if (saved) qc.invalidateQueries({ queryKey: ["sandbox", label] });
                        }}
                      />
                    ) : (
                    <tr
                      key={e.id}
                      className={
                        e.isAdded
                          ? "bg-emerald-50/40 hover:bg-emerald-50/60"
                          : e.isModified
                          ? "bg-amber-50/40 hover:bg-amber-50/60"
                          : ""
                      }
                    >
                      <td>
                        {formatDate(e.date)}
                        <Was o={e.original} changed={(o) => o.date.slice(0, 10) !== e.date.slice(0, 10)} show={(o) => formatDate(o.date)} />
                      </td>
                      <td>
                        <p className="font-medium">{e.user?.name}</p>
                        <p className="text-xs text-slate-500 font-mono">{e.user?.employeeCode}</p>
                        <Was o={e.original} changed={(o) => o.userId !== e.userId} show={(o) => o.user.name} />
                      </td>
                      <td>
                        <span className="font-mono text-xs">{e.client?.code}</span>
                        <Was o={e.original} changed={(o) => o.clientId !== e.clientId} show={(o) => o.client.code} mono />
                      </td>
                      <td className="font-mono text-xs">
                        {e.activity?.activityId}
                        <Was o={e.original} changed={(o) => o.activityId !== e.activityId} show={(o) => o.activity.activityId} mono />
                      </td>
                      <td>
                        <p className="font-mono text-xs">{e.task?.taskId}</p>
                        <Was o={e.original} changed={(o) => o.taskId !== e.taskId} show={(o) => o.task.taskId} mono />
                      </td>
                      <td className="max-w-xs">
                        <p className="truncate">{e.description}</p>
                        <Was o={e.original} changed={(o) => o.description !== e.description} show={(o) => o.description} truncate />
                      </td>
                      <td className="text-right font-semibold tabular-nums">
                        {Number(e.hours).toFixed(2)}
                        <Was o={e.original} changed={(o) => Number(o.hours) !== Number(e.hours)} show={(o) => Number(o.hours).toFixed(2)} />
                      </td>
                      <td className="text-xs">
                        {e.type}
                        <Was o={e.original} changed={(o) => o.type !== e.type} show={(o) => o.type} />
                      </td>
                      <td>
                        {e.isAdded ? <Badge variant="success">Added</Badge>
                          : e.isModified ? <Badge variant="warning">Modified</Badge>
                          : <Badge>Original</Badge>}
                      </td>
                      <td className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          {canEdit && (
                            <Button size="icon" variant="ghost" title="Edit in place" onClick={() => setEditing(e)} disabled={!!editing}>
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          {canDelete && (
                            <Button size="icon" variant="ghost" className="text-red-600 hover:bg-red-50" onClick={() => softDelete(e.id)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                    )
                  )}
                </tbody>
              </table>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="analyse">
          <SandboxAnalyse label={label} />
        </TabsContent>

        <TabsContent value="diff">
          <Card>
            <CardHeader>
              <CardTitle>Sandbox vs Original</CardTitle>
              <CardDescription>
                <span className="inline-flex items-center gap-1 mr-3"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Added</span>
                <span className="inline-flex items-center gap-1 mr-3"><span className="h-2 w-2 rounded-full bg-amber-500" /> Modified</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-red-500" /> Removed</span>
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <DiffSection title="Added rows" tone="emerald" rows={added} />
              <DiffSection title="Modified rows" tone="amber" rows={modified} />
              <DiffSection title="Removed rows (soft-deleted)" tone="red" rows={removed} />
              {added.length === 0 && modified.length === 0 && removed.length === 0 && (
                <div className="text-sm text-slate-400 text-center py-8">
                  Sandbox matches the original snapshot. Make some edits to see the diff.
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {adding && (
        <EntryDialog
          label={label}
          users={users}
          clients={clients}
          onClose={() => {
            setAdding(false);
            qc.invalidateQueries({ queryKey: ["sandbox", label] });
          }}
        />
      )}

      {showFinalize && (
        <FinalizeDialog
          label={label}
          onClose={() => setShowFinalize(false)}
        />
      )}
    </>
  );
}

// Old value of a modified row's field, struck through under the new one.
// Renders nothing when there is no original or the field is unchanged.
function Was({
  o,
  changed,
  show,
  mono,
  truncate,
}: {
  o: any;
  changed: (o: any) => boolean;
  show: (o: any) => string;
  mono?: boolean;
  truncate?: boolean;
}) {
  if (!o || !changed(o)) return null;
  const old = show(o);
  return (
    <p
      title={`Was: ${old}`}
      className={`text-[11px] font-normal text-red-500/80 line-through decoration-red-400/70 ${mono ? "font-mono" : ""} ${truncate ? "truncate" : ""}`}
    >
      {old}
    </p>
  );
}

function Stat({ label, value, accent, color }: { label: string; value: string; accent?: boolean; color?: string }) {
  const colors: Record<string, string> = {
    emerald: "text-emerald-600",
    amber: "text-amber-600",
  };
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <p className="text-xs uppercase tracking-wider text-slate-500">{label}</p>
      <p
        className={`mt-1 font-display text-2xl font-bold tabular-nums ${
          accent ? "text-brand" : color ? colors[color] : "text-navy"
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function DiffSection({ title, tone, rows }: { title: string; tone: "emerald" | "amber" | "red"; rows: Entry[] }) {
  const tones: Record<string, string> = {
    emerald: "border-emerald-200 bg-emerald-50/60",
    amber: "border-amber-200 bg-amber-50/60",
    red: "border-red-200 bg-red-50/60",
  };
  if (rows.length === 0) return null;
  return (
    <div>
      <h4 className="text-sm font-semibold text-slate-700 mb-2">{title} <span className="text-slate-400">({rows.length})</span></h4>
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.id} className={`rounded-lg border p-3 ${tones[tone]}`}>
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{formatDate(r.date)} · <span className="font-mono">{r.client?.code}</span> · <span className="font-mono">{r.activity?.activityId}</span></span>
              <span className="font-semibold tabular-nums">{Number(r.hours).toFixed(2)}h</span>
            </div>
            <p className="text-sm text-slate-700 mt-1 truncate">{r.description}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

// Form state + save for one sandbox row; shared by the Add dialog and the
// inline edit row so both validate and save the same way.
function useEntryForm(label: string, clients: Client[], entry: Entry | undefined, onSaved: () => void) {
  const mode: "create" | "edit" = entry ? "edit" : "create";
  const [date, setDate] = useState<string>(entry?.date?.slice?.(0, 10) ?? new Date().toISOString().slice(0, 10));
  const [userId, setUserId] = useState<number | null>(entry?.userId ?? null);
  const [clientId, setClientId] = useState<number | null>(entry?.clientId ?? null);
  const [activitySelId, setActivitySelId] = useState<number | null>(entry?.activityId ?? null);
  const [taskId, setTaskId] = useState<number | null>(entry?.taskId ?? null);
  const [hours, setHours] = useState<number>(Number(entry?.hours ?? 0));
  const [description, setDescription] = useState<string>(entry?.description ?? "");
  // Activity TYPE code of the entry as stored, used to tell a real override
  // apart from the derived value.
  const entryActivityType = entry
    ? clients.flatMap((c) => c.activities).find((a) => a.id === entry.activityId)?.typeCode
    : undefined;
  const [type, setType] = useState<string>(
    entry?.type && entry.type !== entryActivityType ? entry.type : FROM_ACTIVITY
  );
  const { data: typeMasters } = useQuery({
    queryKey: ["masters", "TYPE"],
    queryFn: async () => {
      const r = await fetch("/api/masters?type=TYPE");
      const j = await r.json();
      return (j.data ?? []) as Array<{ id: number; code: string; description: string | null }>;
    },
  });
  const [managerNote, setManagerNote] = useState<string>(entry?.managerNote ?? "");
  const [busy, setBusy] = useState(false);

  const activities = clients.find((c) => c.id === clientId)?.activities ?? [];
  const selectedActivity = activities.find((a) => a.id === activitySelId);
  const tasks = selectedActivity?.tasks ?? [];
  const activityType = selectedActivity?.typeCode;

  async function save() {
    if (!userId || !clientId || !activitySelId || !taskId || hours <= 0 || !description.trim()) {
      toast.error("Fill all fields");
      return;
    }
    setBusy(true);
    try {
      const body: any = {
        sandboxLabel: label,
        userId, clientId, activityId: activitySelId, taskId,
        date, hours, description, managerNote,
      };
      // Only send `type` for an intentional override; otherwise the server
      // derives it from the activity. On edit, explicitly reset a previous
      // override back to the activity's type.
      if (type !== FROM_ACTIVITY && type !== activityType) body.type = type;
      else if (mode === "edit" && activityType && entry?.type !== activityType) body.type = activityType;
      if (mode === "edit") body.id = entry!.id;

      const r = await fetch("/api/sandbox", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await r.json();
      if (!r.ok) {
        toast.error(j.error || "Failed");
        return;
      }
      toast.success(mode === "create" ? "Row added to sandbox" : "Row updated");
      onSaved();
    } finally {
      setBusy(false);
    }
  }

  return {
    mode, date, setDate, userId, setUserId, clientId, activitySelId, taskId, setTaskId, hours, setHours,
    description, setDescription, type, setType, typeMasters, managerNote, setManagerNote, busy,
    activities, tasks, activityType, save,
    pickClient: (id: number) => { setClientId(id); setActivitySelId(null); setTaskId(null); },
    pickActivity: (id: number) => { setActivitySelId(id); setTaskId(null); },
  };
}

// The table row in edit mode: same columns as the read-only row.
function InlineEditRow({
  label,
  entry,
  users,
  clients,
  onDone,
}: {
  label: string;
  entry: Entry;
  users: User[];
  clients: Client[];
  onDone: (saved: boolean) => void;
}) {
  const f = useEntryForm(label, clients, entry, () => onDone(true));
  const sel = "h-8 text-xs";
  return (
    <tr
      className="bg-sky-50/60 align-top"
      onKeyDown={(e) => {
        if (e.key === "Escape") onDone(false);
        if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") f.save();
      }}
    >
      <td><DatePicker size="sm" className="w-36" value={f.date} onChange={f.setDate} /></td>
      <td>
        <Select value={f.userId?.toString() ?? ""} onValueChange={(v) => f.setUserId(parseInt(v, 10))}>
          <SelectTrigger className={`${sel} w-40`} aria-label="Employee"><SelectValue placeholder="Employee" /></SelectTrigger>
          <SelectContent>
            {users.map((u) => (
              <SelectItem key={u.id} value={u.id.toString()}>
                {u.name} <span className="font-mono text-xs ml-2 text-slate-500">{u.employeeCode}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </td>
      <td>
        <Select value={f.clientId?.toString() ?? ""} onValueChange={(v) => f.pickClient(parseInt(v, 10))}>
          <SelectTrigger className={`${sel} w-28`} aria-label="Client"><SelectValue placeholder="Client" /></SelectTrigger>
          <SelectContent>
            {clients.map((c) => (
              <SelectItem key={c.id} value={c.id.toString()}>
                <span className="font-mono text-xs mr-2">{c.clientCode}</span>{c.clientName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </td>
      <td>
        <Select value={f.activitySelId?.toString() ?? ""} onValueChange={(v) => f.pickActivity(parseInt(v, 10))} disabled={!f.clientId}>
          <SelectTrigger className={`${sel} w-44`} aria-label="Activity"><SelectValue placeholder="Activity" /></SelectTrigger>
          <SelectContent>
            {f.activities.map((a) => (
              <SelectItem key={a.id} value={a.id.toString()}>
                <span className="font-mono text-xs mr-2">{a.activityId}</span>{a.description}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </td>
      <td>
        <Select value={f.taskId?.toString() ?? ""} onValueChange={(v) => f.setTaskId(parseInt(v, 10))} disabled={!f.activitySelId}>
          <SelectTrigger className={`${sel} w-36`} aria-label="Task"><SelectValue placeholder="Task" /></SelectTrigger>
          <SelectContent>
            {f.tasks.map((t) => (
              <SelectItem key={t.id} value={t.id.toString()}>
                <span className="font-mono text-xs mr-2">{t.taskId}</span>{t.taskName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </td>
      <td className="space-y-1">
        <Input className="h-8 text-xs min-w-[200px]" aria-label="Description" value={f.description} onChange={(e) => f.setDescription(e.target.value)} />
        <Input className="h-7 text-[11px] min-w-[200px]" aria-label="Admin note (private)" placeholder="Admin note (private, optional)" value={f.managerNote} onChange={(e) => f.setManagerNote(e.target.value)} />
      </td>
      <td>
        <Input
          type="number" step="0.5" min="0" max="10" aria-label="Hours"
          className="h-8 w-20 text-right text-xs tabular-nums ml-auto"
          value={f.hours}
          onChange={(e) => f.setHours(parseFloat(e.target.value) || 0)}
        />
      </td>
      <td>
        <Select value={f.type} onValueChange={f.setType}>
          <SelectTrigger className={`${sel} w-28`} aria-label="Type"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={FROM_ACTIVITY}>
              {f.activityType ? `${f.activityType} (from activity)` : "(from activity)"}
            </SelectItem>
            {(f.typeMasters ?? []).map((t) => <SelectItem key={t.id} value={t.code}>{t.code}</SelectItem>)}
          </SelectContent>
        </Select>
      </td>
      <td><Badge variant="info">Editing</Badge></td>
      <td className="text-right">
        <div className="flex items-center justify-end gap-1">
          <Button size="icon" variant="ghost" className="text-emerald-600 hover:bg-emerald-50" title="Save (Enter)" onClick={f.save} disabled={f.busy}>
            {f.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          </Button>
          <Button size="icon" variant="ghost" title="Cancel (Esc)" onClick={() => onDone(false)} disabled={f.busy}>
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </td>
    </tr>
  );
}

function EntryDialog({
  label,
  users,
  clients,
  onClose,
}: {
  label: string;
  users: User[];
  clients: Client[];
  onClose: () => void;
}) {
  const {
    mode, date, setDate, userId, setUserId, clientId, activitySelId, taskId, setTaskId, hours, setHours,
    description, setDescription, type, setType, typeMasters, managerNote, setManagerNote, busy,
    activities, tasks, activityType, save, pickClient, pickActivity,
  } = useEntryForm(label, clients, undefined, onClose);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{mode === "create" ? "Add Sandbox Row" : "Edit Sandbox Row"}</DialogTitle>
          <DialogDescription>
            Sandbox-only — original timesheets are not modified.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>Date</Label>
            <DatePicker value={date} onChange={setDate} />
          </div>
          <div className="space-y-2">
            <Label>Hours</Label>
            <Input type="number" step="0.5" min="0" max="10" value={hours} onChange={(e) => setHours(parseFloat(e.target.value) || 0)} />
          </div>

          <div className="space-y-2">
            <Label>
              <ArrowRightLeft className="inline h-3 w-3 mr-1" /> Employee
            </Label>
            <Select value={userId?.toString() ?? ""} onValueChange={(v) => setUserId(parseInt(v, 10))}>
              <SelectTrigger><SelectValue placeholder="Pick employee" /></SelectTrigger>
              <SelectContent>
                {users.map((u) => (
                  <SelectItem key={u.id} value={u.id.toString()}>
                    {u.name} <span className="font-mono text-xs ml-2 text-slate-500">{u.employeeCode}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Type</Label>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={FROM_ACTIVITY}>
                  {activityType ? `${activityType} (from activity)` : "(from activity)"}
                </SelectItem>
                {(typeMasters ?? []).map((t) => <SelectItem key={t.id} value={t.code}>{t.code}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Client</Label>
            <Select value={clientId?.toString() ?? ""} onValueChange={(v) => pickClient(parseInt(v, 10))}>
              <SelectTrigger><SelectValue placeholder="Pick client" /></SelectTrigger>
              <SelectContent>
                {clients.map((c) => (
                  <SelectItem key={c.id} value={c.id.toString()}>
                    <span className="font-mono text-xs mr-2">{c.clientCode}</span>{c.clientName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Activity</Label>
            <Select value={activitySelId?.toString() ?? ""} onValueChange={(v) => pickActivity(parseInt(v, 10))} disabled={!clientId}>
              <SelectTrigger><SelectValue placeholder="Pick activity" /></SelectTrigger>
              <SelectContent>
                {activities.map((a) => (
                  <SelectItem key={a.id} value={a.id.toString()}>
                    <span className="font-mono text-xs mr-2">{a.activityId}</span>{a.description}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2 col-span-2">
            <Label>Task</Label>
            <Select value={taskId?.toString() ?? ""} onValueChange={(v) => setTaskId(parseInt(v, 10))} disabled={!activitySelId}>
              <SelectTrigger><SelectValue placeholder="Pick task" /></SelectTrigger>
              <SelectContent>
                {tasks.map((t) => (
                  <SelectItem key={t.id} value={t.id.toString()}>
                    <span className="font-mono text-xs mr-2">{t.taskId}</span>{t.taskName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2 col-span-2">
            <Label>Description</Label>
            <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>

          <div className="space-y-2 col-span-2">
            <Label>Admin note (private)</Label>
            <Textarea rows={2} value={managerNote} onChange={(e) => setManagerNote(e.target.value)} placeholder="Optional context for finalization..." />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === "create" ? "Add row" : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FinalizeDialog({ label, onClose }: { label: string; onClose: () => void }) {
  const [title, setTitle] = useState(`MIS — ${label}`);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function finalize() {
    if (!from || !to) return toast.error("Pick the period");
    setBusy(true);
    try {
      const r = await fetch("/api/mis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "sandbox",
          sandboxLabel: label,
          dateFrom: from,
          dateTo: to,
          finalize: true,
          title,
        }),
      });
      const j = await r.json();
      if (!r.ok) return toast.error(j.error || "Failed");
      toast.success("MIS report finalized");
      router.push(`/admin/mis/${j.data.id}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle><CheckCircle2 className="inline h-5 w-5 text-emerald-600 mr-1" /> Finalize as MIS</DialogTitle>
          <DialogDescription>
            Snapshots this sandbox into a permanent MIS report. The sandbox stays editable.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Report title</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>Period from</Label>
              <DatePicker value={from} max={to || undefined} onChange={setFrom} />
            </div>
            <div className="space-y-2">
              <Label>Period to</Label>
              <DatePicker value={to} min={from || undefined} onChange={setTo} />
            </div>
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-700 flex gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <p>Already-finalized periods may be overwritten. Verify the title and dates carefully.</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="success" onClick={finalize} disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Finalize MIS
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
