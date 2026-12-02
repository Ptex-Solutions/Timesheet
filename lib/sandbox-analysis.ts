// Sandbox "Analyse" tab: per contract, per SOW task (and per billing role),
// Actual = hours on the real timesheets the sandbox was cloned from,
// Budget = the contract's budgeted hours, Billed = hours in the sandbox now.
// Pure (no prisma) so it can be unit-tested; sums in hundredths of an hour.

export type AnalysisLine = {
  contractId: number | null;
  taskKey: string; // "ct:<contractTaskId>" for SOW tasks, "t:<taskCode>" otherwise
  taskCode: string;
  taskName: string;
  roleId: number | null;
  hours: number;
};

export type AnalysisContract = {
  id: number;
  code: string;
  roles: { id: number; code: string }[];
  tasks: { key: string; code: string; name: string; budgets: Record<number, number> }[];
};

export type Cell = { actual: number; budget: number; billed: number };
export type AnalysisBlock = {
  contract: { id: number | null; code: string };
  roles: { id: number | null; code: string }[];
  rows: { key: string; code: string; name: string; byRole: Record<string, Cell>; total: Cell }[];
  roleTotals: Record<string, Cell>;
  total: Cell;
};

const h100 = (h: number) => Math.round(h * 100);
const zero = (): Cell => ({ actual: 0, budget: 0, billed: 0 });
const rk = (roleId: number | null) => (roleId === null ? "none" : String(roleId));

export function buildSandboxAnalysis(input: {
  contracts: AnalysisContract[];
  actual: AnalysisLine[];
  billed: AnalysisLine[];
  roleCodes: Record<number, string>;
}): AnalysisBlock[] {
  type Acc = {
    code: string;
    roles: Map<string, { id: number | null; code: string }>;
    rows: Map<string, { code: string; name: string; byRole: Map<string, Cell> }>;
  };
  const blocks = new Map<string, Acc>();
  const block = (id: number | null, code: string) => {
    const k = id === null ? "none" : String(id);
    let b = blocks.get(k);
    if (!b) blocks.set(k, (b = { code, roles: new Map(), rows: new Map() }));
    return b;
  };
  const cell = (b: Acc, key: string, code: string, name: string, roleId: number | null) => {
    let row = b.rows.get(key);
    if (!row) b.rows.set(key, (row = { code, name, byRole: new Map() }));
    if (!b.roles.has(rk(roleId))) {
      b.roles.set(rk(roleId), { id: roleId, code: roleId === null ? "Unassigned" : input.roleCodes[roleId] ?? `#${roleId}` });
    }
    let c = row.byRole.get(rk(roleId));
    if (!c) row.byRole.set(rk(roleId), (c = zero()));
    return c;
  };

  // Contract tasks and roles first, so budgeted-but-unused tasks still show.
  for (const c of input.contracts) {
    const b = block(c.id, c.code);
    for (const r of c.roles) b.roles.set(rk(r.id), { id: r.id, code: r.code });
    for (const t of c.tasks) {
      for (const r of c.roles) cell(b, t.key, t.code, t.name, r.id).budget += h100(t.budgets[r.id] ?? 0);
    }
  }
  const codeOf = new Map(input.contracts.map((c) => [c.id, c.code]));
  const add = (lines: AnalysisLine[], field: "actual" | "billed") => {
    for (const l of lines) {
      const b = block(l.contractId, l.contractId === null ? "No contract" : codeOf.get(l.contractId) ?? `#${l.contractId}`);
      cell(b, l.taskKey, l.taskCode, l.taskName, l.roleId)[field] += h100(l.hours);
    }
  };
  add(input.actual, "actual");
  add(input.billed, "billed");

  const out = (c: Cell): Cell => ({ actual: c.actual / 100, budget: c.budget / 100, billed: c.billed / 100 });
  const plus = (a: Cell, b: Cell) => {
    a.actual += b.actual;
    a.budget += b.budget;
    a.billed += b.billed;
  };

  return [...blocks.entries()].map(([id, b]) => {
    const roles = [...b.roles.values()];
    const roleTotals = new Map<string, Cell>(roles.map((r) => [rk(r.id), zero()]));
    const total = zero();
    const rows = [...b.rows.entries()].map(([key, r]) => {
      const rowTotal = zero();
      const byRole: Record<string, Cell> = {};
      for (const role of roles) {
        const c = r.byRole.get(rk(role.id)) ?? zero();
        plus(rowTotal, c);
        plus(roleTotals.get(rk(role.id))!, c);
        byRole[rk(role.id)] = out(c);
      }
      plus(total, rowTotal);
      return { key, code: r.code, name: r.name, byRole, total: out(rowTotal) };
    });
    return {
      contract: { id: id === "none" ? null : Number(id), code: b.code },
      roles,
      rows,
      roleTotals: Object.fromEntries([...roleTotals].map(([k, c]) => [k, out(c)])),
      total: out(total),
    };
  });
}

export const roleKey = rk;
