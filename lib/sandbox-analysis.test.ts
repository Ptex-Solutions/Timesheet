import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSandboxAnalysis } from "./sandbox-analysis";

const TC = 1, BC = 2;

test("actual / budget / billed per task and role, with totals", () => {
  const [b] = buildSandboxAnalysis({
    roleCodes: { [TC]: "TC", [BC]: "BC" },
    contracts: [
      {
        id: 7,
        code: "SOW-1",
        roles: [{ id: TC, code: "TC" }, { id: BC, code: "BC" }],
        tasks: [
          { key: "ct:1", code: "T1", name: "Task 1", budgets: { [TC]: 10 } },
          { key: "ct:2", code: "T2", name: "Task 2", budgets: { [TC]: 10, [BC]: 5 } },
        ],
      },
    ],
    actual: [
      { contractId: 7, taskKey: "ct:1", taskCode: "T1", taskName: "Task 1", roleId: TC, hours: 2 },
      { contractId: 7, taskKey: "ct:2", taskCode: "T2", taskName: "Task 2", roleId: TC, hours: 20 },
    ],
    billed: [
      { contractId: 7, taskKey: "ct:1", taskCode: "T1", taskName: "Task 1", roleId: TC, hours: 8 },
      { contractId: 7, taskKey: "ct:2", taskCode: "T2", taskName: "Task 2", roleId: TC, hours: 0.1 },
      { contractId: 7, taskKey: "ct:2", taskCode: "T2", taskName: "Task 2", roleId: TC, hours: 11.9 },
    ],
  });
  assert.equal(b.contract.code, "SOW-1");
  assert.deepEqual(b.rows.map((r) => r.total), [
    { actual: 2, budget: 10, billed: 8 },
    { actual: 20, budget: 15, billed: 12 },
  ]);
  assert.deepEqual(b.roleTotals["1"], { actual: 22, budget: 20, billed: 20 });
  assert.deepEqual(b.roleTotals["2"], { actual: 0, budget: 5, billed: 0 });
  assert.deepEqual(b.total, { actual: 22, budget: 25, billed: 20 });
});

test("rows without a contract or role land in their own block / column", () => {
  const blocks = buildSandboxAnalysis({
    roleCodes: {},
    contracts: [],
    actual: [],
    billed: [{ contractId: null, taskKey: "t:X", taskCode: "X", taskName: "Legacy", roleId: null, hours: 3 }],
  });
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].contract.code, "No contract");
  assert.deepEqual(blocks[0].roles, [{ id: null, code: "Unassigned" }]);
  assert.deepEqual(blocks[0].total, { actual: 0, budget: 0, billed: 3 });
});
