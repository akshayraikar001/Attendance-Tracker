import test from "node:test";
import assert from "node:assert/strict";
import {
  compOffThresholdHours, compOffCredits, compOffBalance,
  validateCompOff, compOffEarned,
} from "../../shared/comp-off.js";
import { monthlyData } from "../../shared/monthly.js";

const employee = [{ id: 1, department: "Sales", status: "Active" }];
const rules = { fullDayHours: 8.5, weeklyOffDays: [0] };
const record = (date, status, extra = {}) => ({ employeeId: 1, date, status, ...extra });
const credits = (records, entries = [], decisions = [], today = "2026-10-31") =>
  compOffCredits(records, entries, employee, rules, [], [0], today, decisions);

test("read-only threshold rounds 1.8 times full-day hours", () => {
  assert.equal(compOffThresholdHours(8.5), 15);
  assert.equal(compOffThresholdHours(4.5), 8);
});

test("holiday credits follow the saved attendance status", () => {
  const present = record("2026-10-04", "Present");
  const half = record("2026-10-11", "Half day");
  const absent = record("2026-10-18", "Absent");
  const result = credits([present, half, absent]);
  assert.equal(result.find((c) => c.date === present.date).presentCredit, 1);
  assert.equal(result.find((c) => c.date === half.date).halfDayCredit, 1);
  assert.equal(result.find((c) => c.date === absent.date).presentCredit, 0);
  assert.equal(result.find((c) => c.date === absent.date).halfDayCredit, 0);
  const report = monthlyData({ employees: employee, records: [present, half, absent],
    month: "2026-10", weeklyOffDays: [0], compOffCredits: result });
  assert.equal(report.people[0].counts.Present, 1.5);
  assert.equal(report.people[0].counts["Half day"], 0);
  assert.equal(report.people[0].compOffPresent, 1.5);
  assert.equal(report.totals.Present, 1.5);
  assert.deepEqual(compOffBalance([], [], [0], "2026-10-31", result, "2026-10"),
    { earned: 1.5, used: 0, available: 1.5 });
});

test("holiday Present earns comp-off without increasing normal Present count", () => {
  const normalDays = [1, 2, 3, 5, 6, 7, 8, 9, 10, 12, 13].map((day) =>
    record(`2026-10-${String(day).padStart(2, "0")}`, "Present"));
  const holiday = record("2026-10-04", "Present");
  const report = monthlyData({ employees: employee, records: [...normalDays, holiday],
    month: "2026-10", weeklyOffDays: [0], compOffCredits: credits([...normalDays, holiday]) });
  assert.equal(report.people[0].compOffPresent, 1);
  assert.equal(report.people[0].counts.Present - report.people[0].compOffPresent, 11);
  assert.equal(report.people[0].counts.Present, 12);
});

test("long hours stay pending until approved, and never earn multiple days", () => {
  const work = record("2026-10-06", "Present", { workedMinutes: 960, rules: { fullDayHours: 8.5 } });
  assert.equal(credits([work])[0].approvalState, "pending");
  assert.equal(credits([work])[0].presentCredit, 0);
  assert.equal(credits([work], [], [{ employeeId: 1, date: work.date, state: "approved" }])[0].presentCredit, 1);
  const approved = credits([work], [], [{ employeeId: 1, date: work.date, state: "approved" }]);
  assert.equal(monthlyData({ employees: employee, records: [work], month: "2026-10",
    weeklyOffDays: [0], compOffCredits: approved }).people[0].counts.Present, 2);
  assert.equal(credits([work], [], [{ employeeId: 1, date: work.date, state: "rejected" }])[0].presentCredit, 0);
  assert.equal(credits([{ ...work, workedMinutes: 840 }], [], [{ employeeId: 1, date: work.date, state: "approved" }])[0].presentCredit, 0);
});

test("holiday Present credit wins over long-hours approval on the same date", () => {
  const work = record("2026-10-04", "Present", { workedMinutes: 960 });
  const result = credits([work], [], [{ employeeId: 1, date: work.date, state: "approved" }]);
  assert.equal(result[0].presentCredit, 1);
  assert.equal(result[0].approvalState, null);
});

test("manual signed adjustments and usage stay in their own month", () => {
  const result = credits([
    record("2026-10-04", "Present"),
    record("2026-11-02", "Half comp off"),
  ], [{ employeeId: 1, date: "2026-10-05", kind: "Half day", units: -1 }], [], "2026-11-30");
  assert.deepEqual(compOffBalance([], [], [0], "2026-11-30", result, "2026-10"),
    { earned: 0.5, used: 0, available: 0.5 });
  assert.deepEqual(compOffBalance([], [], [0], "2026-11-30", result, "2026-11"),
    { earned: 0, used: 0.5, available: -0.5 });
  assert.throws(() => validateCompOff([], ["2026-11-03"], "Half comp off", [], [0], "2026-11-30", result), /Insufficient/);
});

test("open punches and future holiday work earn no credit", () => {
  assert.equal(compOffEarned(record("2026-10-04", "Present", { inTime: "09:00" }), [], [0], "2026-10-31"), 0);
  assert.equal(compOffEarned(record("2026-12-06", "Present"), [], [0], "2026-11-30"), 0);
});
