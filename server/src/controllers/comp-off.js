import { z } from "zod";
import { compOffCredits, compOffBalance } from "../../../shared/comp-off.js";
import { validLeaveDate } from "../utils/leave-parser.js";

const parse = (value) => typeof value === "string" ? JSON.parse(value) : value;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const entrySchema = z.object({
  employeeId: z.number().int().positive(),
  date: z.string().refine(validLeaveDate, "Choose a valid date."),
  kind: z.enum(["Present", "Half day"]).default("Present"),
  units: z.number().min(-9).max(9).refine(Number.isInteger, "Use whole counts."),
  note: z.string().trim().max(500).default(""),
});
const decisionSchema = z.object({
  employeeId: z.number().int().positive(),
  date: z.string().refine(validLeaveDate, "Choose a valid date."),
  state: z.enum(["approved", "rejected"]),
});

export function registerCompOff({ app, wrap, query, transaction, audit }) {
  app.use("/api/comp-off", (req, res, next) =>
    req.user.role === "Employee"
      ? res.status(403).json({ error: "Manager access required." })
      : next(),
  );
  app.get("/api/comp-off", wrap(async (req, res) => {
    const [setting] = await query("SELECT rules FROM settings WHERE id=1");
    const rules = parse(setting.rules);
    const [employees, records, entries, holidays, decisions] = await Promise.all([
      query("SELECT id,name,department,status FROM employees ORDER BY name"),
      query("SELECT employeeId,date,status,inTime,outTime,workedMinutes,rules FROM attendance"),
      query("SELECT id,employeeId,date,kind,units,note FROM comp_off_entries ORDER BY date DESC,id DESC"),
      query("SELECT date,name FROM holidays WHERE active=1"),
      query("SELECT employeeId,date,state,decidedAt FROM comp_off_decisions"),
    ]);
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: rules.attendanceTimeZone || "Asia/Kolkata",
    }).format(new Date());
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query?.month || "")
      ? req.query.month : today.slice(0, 7);
    const credits = compOffCredits(records, entries, employees, rules, holidays,
      rules.weeklyOffDays ?? [0], today, decisions);
    const balances = Object.fromEntries(employees.map((e) => [e.id,
      compOffBalance([], holidays, rules.weeklyOffDays ?? [0], today,
        credits.filter((c) => c.employeeId === e.id), month),
    ]));
    res.json({ employees, entries, credits, balances, today, month });
  }));
  app.put("/api/comp-off/entry", wrap(async (req, res) => {
    if (req.user.role !== "Admin") throw fail("Administrator access required.", 403);
    const data = entrySchema.parse(req.body);
    await transaction(async (c) => {
      const [settings] = await c.execute("SELECT rules FROM settings WHERE id=1 FOR UPDATE");
      const rules = parse(settings[0].rules);
      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: rules.attendanceTimeZone || "Asia/Kolkata",
      }).format(new Date());
      if (data.date > today) throw fail("Choose a work date up to today.");
      const [employees] = await c.execute("SELECT id FROM employees WHERE id=? FOR UPDATE", [data.employeeId]);
      if (!employees.length) throw fail("Employee not found.", 404);
      const [old] = await c.execute("SELECT * FROM comp_off_entries WHERE employeeId=? AND date=? FOR UPDATE", [data.employeeId, data.date]);
      await c.execute(
        "INSERT INTO comp_off_entries (employeeId,date,kind,units,note) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE kind=VALUES(kind),units=VALUES(units),note=VALUES(note)",
        [data.employeeId, data.date, data.kind, data.units, data.note],
      );
      await audit(c, "Comp-off balance adjusted", "employee", data.employeeId,
        { before: old[0] || null, after: data, actorId: req.user.id });
    });
    res.json({ ok: true });
  }));
  app.put("/api/comp-off/decision", wrap(async (req, res) => {
    if (req.user.role !== "Admin") throw fail("Administrator access required.", 403);
    const data = decisionSchema.parse(req.body);
    await transaction(async (c) => {
      const [settings] = await c.execute("SELECT rules FROM settings WHERE id=1 FOR UPDATE");
      const rules = parse(settings[0].rules);
      const [employee] = await c.execute("SELECT id,department FROM employees WHERE id=? FOR UPDATE", [data.employeeId]);
      if (!employee.length) throw fail("Employee not found.", 404);
      const [records] = await c.execute("SELECT employeeId,date,status,inTime,outTime,workedMinutes,rules FROM attendance WHERE employeeId=? AND date=? FOR UPDATE", [data.employeeId, data.date]);
      const [holidays] = await c.execute("SELECT date,name FROM holidays WHERE active=1 AND date=?", [data.date]);
      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: rules.attendanceTimeZone || "Asia/Kolkata",
      }).format(new Date());
      const [credit] = compOffCredits(records, [], employee, rules, holidays,
        rules.weeklyOffDays ?? [0], today);
      if (!credit || credit.approvalState !== "pending") throw fail("This work date does not qualify for long-hours approval.", 409);
      const [old] = await c.execute("SELECT * FROM comp_off_decisions WHERE employeeId=? AND date=? FOR UPDATE", [data.employeeId, data.date]);
      await c.execute("INSERT INTO comp_off_decisions (employeeId,date,state,decidedBy) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE state=VALUES(state),decidedBy=VALUES(decidedBy),decidedAt=CURRENT_TIMESTAMP", [data.employeeId, data.date, data.state, req.user.id]);
      await audit(c, "Comp-off long-hours decision", "employee", data.employeeId,
        { before: old[0] || null, after: data, actorId: req.user.id });
    });
    res.json({ ok: true });
  }));
  app.delete("/api/comp-off/entry/:employeeId/:date", wrap(async (req, res) => {
    if (req.user.role !== "Admin") throw fail("Administrator access required.", 403);
    const employeeId = z.coerce.number().int().positive().parse(req.params.employeeId);
    const date = z.string().refine(validLeaveDate).parse(req.params.date);
    await transaction(async (c) => {
      await c.execute("SELECT id FROM settings WHERE id=1 FOR UPDATE");
      const [old] = await c.execute("SELECT * FROM comp_off_entries WHERE employeeId=? AND date=? FOR UPDATE", [employeeId, date]);
      if (!old.length) throw fail("Entry not found.", 404);
      await c.execute("DELETE FROM comp_off_entries WHERE employeeId=? AND date=?", [employeeId, date]);
      await audit(c, "Comp-off adjustment removed", "employee", employeeId,
        { before: old[0], actorId: req.user.id });
    });
    res.json({ ok: true });
  }));
}
