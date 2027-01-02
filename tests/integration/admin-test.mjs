import {
  connectTestAdmin,
  testDatabaseHost,
  testDatabasePort,
} from "../helpers/database.mjs";
// Integration check against an isolated database on the optional local MariaDB.
import assert from "node:assert/strict";
import mysql from "mysql2/promise";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
const admin = await connectTestAdmin();
const database = "attendance_admin_test_" + Date.now();
const listener = createServer();
await new Promise((resolve) => listener.listen(0, "127.0.0.1", resolve));
const port = listener.address().port;
await new Promise((resolve) => listener.close(resolve));
const env = {
  ...process.env,
  DB_LOCAL_MANAGED: "false",
  CHATERY_MANAGED_PATH: "",
  DB_HOST: testDatabaseHost,
  DB_PORT: String(testDatabasePort),
  DB_NAME: database,
  DB_USER: "attendance",
  DB_PASSWORD: "attendance_dev",
  PORT: String(port),
};
let child;
try {
  await admin.query(`CREATE DATABASE \`${database}\``);
  await admin.query(
    `GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, REFERENCES ON \`${database}\`.* TO 'attendance'@'%'`,
  );
  const setup = spawnSync(process.execPath, ["server/src/database/setup.js"], {
    env,
    encoding: "utf8",
  });
  assert.equal(setup.status, 0, setup.stderr);
  child = spawn(process.execPath, ["server/src/index.js"], {
    env,
    stdio: "ignore",
  });
  const base = `http://127.0.0.1:${port}/api`;
  let healthy = false;
  for (let i = 0; i < 300; i++) {
    if (child.exitCode !== null || child.signalCode !== null) break;
    try {
      if ((await fetch(base + "/health")).ok) {
        healthy = true;
        break;
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(
    healthy,
    `Test API did not become healthy (exit: ${child.exitCode ?? child.signalCode ?? "still running"}).`,
  );
  const credentials = {
    name: "Test Admin",
    email: "owner@example.test",
    password: "test-password-12345",
    confirmPassword: "test-password-12345",
  };
  const post = (path, body) =>
    fetch(base + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "Dayline",
      },
      body: JSON.stringify(body),
    });
  assert.equal((await post("/auth/register", credentials)).status, 201);
  const auth = await post("/auth/login", credentials);
  assert.equal(auth.status, 200);
  const cookie = auth.headers.get("set-cookie").split(";")[0];
  async function api(path, body, method = "PUT", status = 200) {
    const response = await fetch(
      base + path,
      body
        ? {
            method,
            headers: {
              "Content-Type": "application/json",
              "X-Requested-With": "Dayline",
              Cookie: cookie,
            },
            body: JSON.stringify(body),
          }
        : { headers: { Cookie: cookie } },
    );
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return result;
  }
  const first = await api(
    "/employees",
    { name: "Developer Test", department: "Engineering", role: "Developer" },
    "POST",
    201,
  );
  const second = await api(
    "/employees",
    { name: "Sales Test", department: "Sales", role: "Sales" },
    "POST",
    201,
  );
  assert.equal(first.department, "Development");
  let settings = await api("/settings");
  const originalEntries = await api("/attendance");
  await api("/settings", { ...settings, timeFormat: "24h" });
  assert.equal((await api("/settings")).timeFormat, "24h");
  await api("/settings", { ...settings, timeFormat: "12h" });
  assert.equal((await api("/settings")).timeFormat, "12h");
  assert.deepEqual(await api("/attendance"), originalEntries);
  console.log(
    "PASS: time format persists across API reads and does not create attendance.",
  );
  settings = {
    ...settings,
    weeklyOffDays: [0],
    groupRules: {
      Development: { ...settings, shiftStart: "10:00", shiftEnd: "19:00" },
    },
  };
  await api("/settings", settings);
  await api(
    "/attendance",
    {
      employeeId: first.id,
      date: "2026-10-01",
      mode: "time",
      inTime: "10:00",
      outTime: "18:00",
    },
    "POST",
  );
  await api("/holidays/2026-10-05", { name: "Team holiday" });
  const payload = {
    employeeIds: [first.id, second.id],
    from: "2026-10-01",
    to: "2026-10-07",
    skipHolidays: true,
    overwrite: false,
    notes: "Range absence",
  };
  const before = await api("/attendance");
  let preview = await api("/attendance/bulk-absence/preview", payload, "POST");
  assert.equal(preview.create, 9);
  assert.equal(preview.replace, 0);
  assert.equal(preview.skippedHolidays, 4);
  assert.equal(preview.skippedExisting, 1);
  assert.deepEqual(await api("/attendance"), before);
  await api("/attendance/bulk-absence", payload, "POST", 409);
  await api(
    "/attendance",
    {
      employeeId: second.id,
      date: "2026-10-02",
      mode: "manual",
      status: "Attended",
    },
    "POST",
  );
  await api(
    "/attendance/bulk-absence",
    { ...payload, previewToken: preview.previewToken },
    "POST",
    409,
  );
  preview = await api("/attendance/bulk-absence/preview", payload, "POST");
  assert.equal(preview.create, 8);
  await api(
    "/attendance/bulk-absence",
    { ...payload, previewToken: preview.previewToken },
    "POST",
  );
  let all = await api("/attendance");
  assert.equal(all.length, 10);
  assert.equal(all.filter((r) => r.status === "Absent").length, 8);
  assert.equal(
    all.find((r) => r.employeeId === first.id && r.date === "2026-10-01")
      .status,
    "Present",
  );
  assert.ok(!all.some((r) => ["2026-10-04", "2026-10-05"].includes(r.date)));
  await api(
    "/attendance",
    {
      employeeId: first.id,
      date: "2026-10-04",
      mode: "time",
      inTime: "10:00",
      outTime: "18:00",
    },
    "POST",
  );
  assert.equal(
    (await api("/attendance")).find((r) => r.date === "2026-10-04").status,
    "Present",
  );
  const replace = {
    ...payload,
    employeeIds: [first.id],
    to: "2026-10-01",
    overwrite: true,
  };
  preview = await api("/attendance/bulk-absence/preview", replace, "POST");
  assert.equal(preview.replace, 1);
  await api(
    "/attendance/bulk-absence",
    { ...replace, previewToken: preview.previewToken },
    "POST",
  );
  const replaced = (await api("/attendance")).find(
    (r) => r.employeeId === first.id && r.date === "2026-10-01",
  );
  assert.equal(replaced.status, "Absent");
  assert.equal(replaced.inTime, "10:00");
  assert.equal(replaced.outTime, "18:00");
  assert.equal(
    replaced.workedMinutes,
    before.find((r) => r.employeeId === first.id && r.date === "2026-10-01")
      .workedMinutes,
  );
  await api(
    "/attendance",
    {
      employeeId: first.id,
      date: "2026-10-01",
      mode: "manual",
      status: "Half day",
    },
    "POST",
  );
  let preserved = (await api("/attendance")).find(
    (r) => r.employeeId === first.id && r.date === "2026-10-01",
  );
  assert.equal(preserved.inTime, "10:00");
  assert.equal(preserved.outTime, "18:00");
  assert.equal(preserved.status, "Half day");
  await api(
    "/attendance",
    {
      employeeId: first.id,
      date: "2026-10-01",
      mode: "manual",
      status: "Half day",
      outTime: null,
    },
    "POST",
  );
  preserved = (await api("/attendance")).find(
    (r) => r.employeeId === first.id && r.date === "2026-10-01",
  );
  assert.equal(preserved.inTime, "10:00");
  assert.equal(preserved.outTime, null);
  const explicitHoliday = {
    ...payload,
    employeeIds: [second.id],
    from: "2026-10-04",
    to: "2026-10-04",
    skipHolidays: false,
  };
  preview = await api(
    "/attendance/bulk-absence/preview",
    explicitHoliday,
    "POST",
  );
  assert.equal(preview.create, 1);
  await api(
    "/attendance/bulk-absence",
    { ...explicitHoliday, previewToken: preview.previewToken },
    "POST",
  );
  await api(
    "/attendance/bulk-absence/preview",
    { ...payload, from: "2026-10-08" },
    "POST",
    400,
  );
  await api(
    "/attendance/bulk-absence/preview",
    { ...payload, employeeIds: [99999] },
    "POST",
    400,
  );
  await api(
    "/attendance/bulk-absence/preview",
    { ...payload, from: "2024-01-01", to: "2026-10-07" },
    "POST",
    400,
  );
  // Reset only the chosen people and dates, including worked holidays.
  const reset = {
    employeeIds: [first.id],
    from: "2026-10-01",
    to: "2026-10-04",
  };
  const beforeReset = await api("/attendance");
  let resetPreview = await api("/attendance/bulk-reset/preview", reset, "POST");
  assert.equal(resetPreview.total, 4);
  assert.deepEqual(await api("/attendance"), beforeReset);
  await api("/attendance/bulk-reset", reset, "POST", 409);
  await api(
    "/attendance",
    {
      employeeId: first.id,
      date: "2026-10-02",
      mode: "manual",
      status: "Half day",
    },
    "POST",
  );
  const afterEdit = await api("/attendance");
  await api(
    "/attendance/bulk-reset",
    { ...reset, previewToken: resetPreview.previewToken },
    "POST",
    409,
  );
  assert.deepEqual(await api("/attendance"), afterEdit);
  resetPreview = await api("/attendance/bulk-reset/preview", reset, "POST");
  // A preview for absence must never authorize deletion.
  await api(
    "/attendance/bulk-reset",
    { ...reset, previewToken: preview.previewToken },
    "POST",
    409,
  );
  const cleared = await api(
    "/attendance/bulk-reset",
    { ...reset, previewToken: resetPreview.previewToken },
    "POST",
  );
  assert.equal(cleared.total, 4);
  assert.deepEqual(
    await api("/attendance"),
    afterEdit.filter(
      (r) =>
        !(
          r.employeeId === first.id &&
          r.date >= reset.from &&
          r.date <= reset.to
        ),
    ),
  );
  assert.equal(
    (await api("/attendance/bulk-reset/preview", reset, "POST")).total,
    0,
  );
  assert.ok((await api("/holidays")).some((h) => h.date === "2026-10-05"));
  await api(
    "/attendance/bulk-reset/preview",
    { ...reset, employeeIds: [] },
    "POST",
    400,
  );
  await api(
    "/attendance/bulk-reset/preview",
    { ...reset, from: "2026-10-08" },
    "POST",
    400,
  );
  await api(
    "/attendance/bulk-reset/preview",
    { ...reset, employeeIds: [99999] },
    "POST",
    400,
  );
  await api(
    "/attendance/bulk-reset/preview",
    { ...reset, from: "2024-01-01" },
    "POST",
    400,
  );
  console.log(
    "PASS: reset previews without writes, requires a fresh preview, clears selected date ranges including holiday work, preserves other attendance and holidays, validates input, and skips empty dates.",
  );
  for (const status of ["Present", "Half day", "Attended", "Absent"]) {
    const data = {
      employeeIds: [first.id],
      from: "2026-10-20",
      to: "2026-10-21",
      status,
      overwrite: true,
      skipHolidays: false,
    };
    const preview = await api(
      "/attendance/bulk-attendance/preview",
      data,
      "POST",
    );
    await api(
      "/attendance/bulk-attendance",
      {
        ...data,
        status: status === "Present" ? "Absent" : "Present",
        previewToken: preview.previewToken,
      },
      "POST",
      409,
    );
    await api(
      "/attendance/bulk-attendance",
      { ...data, previewToken: preview.previewToken },
      "POST",
    );
    const entries = (
      await api("/attendance?from=2026-10-20&to=2026-10-21")
    ).filter((r) => r.employeeId === first.id);
    assert.equal(entries.length, 2);
    assert.ok(
      entries.every(
        (r) =>
          r.status === status && r.inTime === null && r.workedMinutes === null,
      ),
    );
  }
  await api(
    "/attendance/bulk-attendance/preview",
    { ...payload, status: "Wrong" },
    "POST",
    400,
  );
  assert.equal((await api("/settings")).autoAbsentEnabled, false);
  const savedRules = await api("/settings");
  await api("/settings", {
    ...savedRules,
    autoAbsentEnabled: true,
    autoAbsentSince: "2000-01-01",
    autoAbsentThrough: "2099-01-01",
  });
  const activated = await api("/settings");
  assert.ok(activated.autoAbsentSince > "2026-01-01");
  assert.equal(activated.autoAbsentThrough, undefined);
  await api("/settings", { ...activated, autoAbsentSince: "2000-01-01" });
  assert.equal(
    (await api("/settings")).autoAbsentSince,
    activated.autoAbsentSince,
  );
  await api("/settings", { ...activated, autoAbsentEnabled: false });
  assert.equal((await api("/settings")).autoAbsentSince, undefined);
  console.log(
    "PASS: bulk statuses, status-change preview protection, auto-absence opt-in and server-owned activation dates.",
  );
  let catalog = await api("/catalog");
  const development = catalog.departments.find((d) => d.name === "Development");
  await api("/catalog/departments/" + development.id, {
    name: "Product Development",
  });
  assert.equal(
    (await api("/employees")).find((e) => e.id === first.id).department,
    "Product Development",
  );
  const renamedSettings = await api("/settings");
  assert.equal(
    renamedSettings.groupRules["Product Development"].shiftStart,
    "10:00",
  );
  assert.equal(renamedSettings.groupRules.Development, undefined);
  await api("/catalog/departments/" + development.id, {}, "DELETE", 400);
  await api(
    "/catalog/departments/" + development.id,
    { name: "Sales" },
    "PUT",
    409,
  );
  const empty = await api(
    "/catalog/departments",
    { name: "Empty Department" },
    "POST",
    201,
  );
  await api("/catalog/departments/" + empty.id, {}, "DELETE");
  assert.ok(
    !(await api("/catalog")).departments.some(
      (d) => d.name === "Empty Department",
    ),
  );
  await api("/catalog/departments", { name: "Empty Department" }, "POST", 201);
  const salesRole = (await api("/catalog")).roles.find(
    (r) => r.name === "Sales",
  );
  await api("/catalog/roles/" + salesRole.id, { name: "Sales Associate" });
  assert.equal(
    (await api("/employees")).find((e) => e.id === second.id).role,
    "Sales Associate",
  );
  assert.deepEqual(await api("/audit"), []);
  console.log(
    "PASS: bulk preview, guarded apply, stale-preview rejection, overwrite opt-in, weekly/custom holiday skipping, Sunday work, ranges, department/role renames, timing preservation and empty-item removal.",
  );

  const fixEmployee = await api(
    "/employees",
    { name: "Bulk Fix Example", department: "Sales", role: "Staff" },
    "POST",
    201,
  );
  const fixDate = "2026-11-12";
  const fixedPayload = {
    employeeIds: [fixEmployee.id],
    from: fixDate,
    to: fixDate,
    skipHolidays: false,
    entryMode: "time",
    inTime: "10:00",
    outTime: "19:00",
  };
  await api(
    "/attendance",
    {
      employeeId: fixEmployee.id,
      date: fixDate,
      mode: "time",
      inTime: "09:30",
      outTime: null,
    },
    "POST",
  );
  const fixPreview = await api(
    "/attendance/bulk-attendance/preview",
    fixedPayload,
    "POST",
  );
  assert.equal(fixPreview.sample[0].inTime, "09:30");
  await api(
    "/attendance/bulk-attendance",
    { ...fixedPayload, previewToken: fixPreview.previewToken },
    "POST",
  );
  let fixRow = (await api("/attendance")).find(
    (r) => r.employeeId === fixEmployee.id && r.date === fixDate,
  );
  assert.equal(fixRow.inTime, "09:30");
  assert.equal(fixRow.outTime, "19:00");
  const invalidPayload = {
    ...fixedPayload,
    from: "2026-11-11",
    to: "2026-11-11",
    inTime: null,
  };
  const invalidPreview = await api(
    "/attendance/bulk-attendance/preview",
    invalidPayload,
    "POST",
    400,
  );
  assert.match(invalidPreview.error, /Add In time before entering Out time/);
  await api("/attendance/bulk-attendance", invalidPayload, "POST", 400);
  assert.equal(
    (await api("/attendance")).some(
      (r) => r.employeeId === fixEmployee.id && r.date === "2026-11-11",
    ),
    false,
  );
  await api(
    "/attendance",
    {
      employeeId: fixEmployee.id,
      date: fixDate,
      mode: "time",
      inTime: "22:00",
      outTime: "06:00",
      overnight: true,
    },
    "POST",
  );
  const overnightPayload = {
    ...fixedPayload,
    entryMode: "status",
    inTime: null,
    outTime: null,
    status: "Half day",
    overwrite: true,
  };
  const overnightPreview = await api(
    "/attendance/bulk-attendance/preview",
    overnightPayload,
    "POST",
  );
  await api(
    "/attendance/bulk-attendance",
    { ...overnightPayload, previewToken: overnightPreview.previewToken },
    "POST",
  );
  fixRow = (await api("/attendance")).find(
    (r) => r.employeeId === fixEmployee.id && r.date === fixDate,
  );
  assert.equal(fixRow.status, "Half day");
  assert.equal(Number(fixRow.overnight), 1);
  assert.equal(fixRow.inTime, "22:00");
  assert.equal(fixRow.outTime, "06:00");
  await admin.query(
    `INSERT INTO \`${database}\`.attendance (employeeId,date,mode,inTime,outTime,status,rules) VALUES (?,'2026-11-11','time',NULL,'19:00','Present',?)`,
    [fixEmployee.id, JSON.stringify(await api("/settings"))],
  );
  await api("/settings", { ...(await api("/settings")), timeFormat: "24h" });
  assert.equal((await api("/settings")).timeFormat, "24h");
  const legacy = (await api("/attendance")).find(
    (r) => r.employeeId === fixEmployee.id && r.date === "2026-11-11",
  );
  assert.equal(legacy.inTime, null);
  assert.equal(legacy.outTime, "19:00");
  const autoAbsentDate = "2026-12-12";
  const autoAbsentNote =
    "Automatically marked Absent after day end: no attendance was recorded.";
  await admin.query(
    `INSERT INTO \`${database}\`.attendance (employeeId,date,mode,status,notes,rules) VALUES (?,?,'manual','Absent',?,?)`,
    [first.id, autoAbsentDate, autoAbsentNote, JSON.stringify(await api("/settings"))],
  );
  await admin.query(
    `INSERT INTO \`${database}\`.auto_absences (employeeId,date) VALUES (?,?)`,
    [first.id, autoAbsentDate],
  );
  await api(
    "/attendance",
    {
      employeeId: first.id,
      date: autoAbsentDate,
      mode: "manual",
      status: "Absent",
      inTime: "10:00",
      outTime: "14:00",
      notes: autoAbsentNote,
    },
    "POST",
  );
  const correctedAbsence = (await api("/attendance")).find(
    (r) => r.employeeId === first.id && r.date === autoAbsentDate,
  );
  assert.equal(correctedAbsence.mode, "time");
  assert.notEqual(correctedAbsence.status, "Absent");
  assert.equal(correctedAbsence.workedMinutes, 240);
  assert.equal(correctedAbsence.notes, "");
  assert.equal(correctedAbsence.wasAutoAbsent, 1);
  await api(
    `/employees/${second.id}`,
    { ...second, status: "Inactive", inactiveDate: null },
    "PUT",
    400,
  );
  await api(
    `/employees/${second.id}`,
    { ...second, status: "Inactive", inactiveDate: "2026-12-19" },
    "PUT",
  );
  const departed = (await api("/employees")).find((employee) => employee.id === second.id);
  assert.equal(departed.status, "Inactive");
  assert.equal(departed.inactiveDate, "2026-12-19");
  await api(
    `/employees/${second.id}`,
    { ...departed, status: "Active" },
    "PUT",
  );
  assert.equal(
    (await api("/employees")).find((employee) => employee.id === second.id)
      .inactiveDate,
    null,
  );
  console.log(
    "PASS: bulk field protection, Out-only preview/apply blocking, overnight status changes, automatic absence correction and settings save with legacy incomplete attendance.",
  );
} finally {
  if (child && child.exitCode === null) {
    child.kill();
    await once(child, "exit");
  }
  await admin.query(`DROP DATABASE IF EXISTS \`${database}\``);
  await admin.query(
    `REVOKE ALL PRIVILEGES ON \`${database}\`.* FROM 'attendance'@'%'`,
  );
  await admin.end();
}
