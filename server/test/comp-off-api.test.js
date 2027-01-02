import test from "node:test";
import assert from "node:assert/strict";
import { registerCompOff } from "../src/controllers/comp-off.js";

function fixture() {
  const routes = new Map();
  const writes = [];
  const app = {
    use() {},
    get(path, fn) { routes.set("GET " + path, fn); },
    put(path, fn) { routes.set("PUT " + path, fn); },
    delete(path, fn) { routes.set("DELETE " + path, fn); },
  };
  const query = async (sql) => {
    if (sql.includes("FROM settings")) return [{ rules: { fullDayHours: 4.5, attendanceTimeZone: "UTC", weeklyOffDays: [0] } }];
    if (sql.includes("FROM employees")) return [{ id: 1, name: "One", department: "Sales", status: "Active" }];
    if (sql.includes("FROM attendance")) return [{ employeeId: 1, date: "2026-10-06", status: "Present", workedMinutes: 510, rules: { fullDayHours: 4.5 } }];
    if (sql.includes("FROM comp_off_entries")) return [];
    if (sql.includes("FROM comp_off_decisions")) return [];
    return [];
  };
  registerCompOff({ app, wrap: (fn) => fn, query, audit: async () => {},
    transaction: async (fn) => fn({ execute: async (sql, args) => {
      if (sql.includes("FROM settings")) return [[{ rules: { fullDayHours: 4.5, attendanceTimeZone: "UTC" } }]];
      if (sql.includes("FROM employees")) return [[{ id: 1, department: "Sales" }]];
      if (sql.includes("FROM attendance")) return [[{ employeeId: 1, date: "2026-10-06", status: "Present", workedMinutes: 510, rules: { fullDayHours: 4.5 } }]];
      if (sql.startsWith("SELECT")) return [[]];
      writes.push([sql, args]); return [{}];
    } }),
  });
  return { routes, writes };
}

test("eligible work is pending until admin approval and manual changes are signed", async () => {
  const { routes, writes } = fixture();
  let result;
  await routes.get("GET /api/comp-off")({ user: { role: "Admin" }, query: { month: "2026-10" } },
    { json(value) { result = value; } });
  assert.equal(result.credits[0].approvalState, "pending");
  assert.equal(result.credits[0].presentCredit, 0);
  await routes.get("PUT /api/comp-off/decision")({ user: { role: "Admin", id: 2 },
    body: { employeeId: 1, date: "2026-10-06", state: "approved" } }, { json() {} });
  assert.ok(writes.some(([sql]) => sql.startsWith("INSERT INTO comp_off_decisions")));
  await routes.get("PUT /api/comp-off/entry")({ user: { role: "Admin", id: 2 },
    body: { employeeId: 1, date: "2026-10-06", kind: "Present", units: -1, note: "Correction" } }, { json() {} });
  assert.ok(writes.some(([sql, args]) => sql.startsWith("INSERT INTO comp_off_entries") && args[3] === -1));
  await assert.rejects(routes.get("PUT /api/comp-off/entry")({ user: { role: "Staff" }, body: {} }, { json() {} }), /Administrator access required/);
});
