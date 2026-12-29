import { attendanceNotes } from "../../../shared/attendance-notes.js";
import { localMessageTime } from "../utils/whatsapp-parser.js";
import { saveEmployeePhone } from "../services/employee-phone.js";
import { recalculateAttendance } from "../services/recalculate.js";
import {
  holidayDateSchema,
  holidaySchema,
  employeeSchema,
  entrySchema,
  settingsSchema,
  resolveRules,
  calculate,
} from "../services/rules.js";
const parse = (value) =>
  typeof value === "string" ? JSON.parse(value) : value;
export function registerWorkspaceRoutes({
  app,
  wrap,
  query,
  transaction,
  audit,
}) {
  async function ensureCatalog(c, e) {
    for (const [kind, name] of [
      ["departments", e.department],
      ["roles", e.role],
    ])
      await c.execute(
        "INSERT INTO catalog (kind,name,active) VALUES (?,?,1) ON DUPLICATE KEY UPDATE active=1",
        [kind, name],
      );
  }
  app.get(
    "/api/health",
    wrap(async (req, res) => {
      await query("SELECT 1");
      res.json({ ok: true });
    }),
  );
  app.get(
    "/api/holidays",
    wrap(async (req, res) => {
      res.json(
        await query(
          "SELECT id,date,name FROM holidays WHERE active=1 ORDER BY date",
        ),
      );
    }),
  );
  app.put(
    "/api/holidays/:date",
    wrap(async (req, res) => {
      const date = holidayDateSchema.parse(req.params.date);
      const holiday = holidaySchema.parse(req.body);
      await transaction(async (c) => {
        await c.execute("SELECT id FROM settings WHERE id=1 FOR UPDATE");
        const [old] = await c.execute(
          "SELECT * FROM holidays WHERE date=? FOR UPDATE",
          [date],
        );
        const [result] = await c.execute(
          "INSERT INTO holidays (date,name,active) VALUES (?,?,?) ON DUPLICATE KEY UPDATE name=VALUES(name),active=VALUES(active)",
          [date, holiday.name, holiday.active],
        );
        await audit(
          c,
          holiday.active ? "Holiday saved" : "Holiday removed",
          "holiday",
          old[0]?.id || result.insertId,
          {
            before: old[0] || null,
            after: { date, ...holiday },
          },
        );
      });
      res.json({ ok: true });
    }),
  );
  app.get(
    "/api/employees",
    wrap(async (req, res) =>
      res.json(await query("SELECT * FROM employees ORDER BY name")),
    ),
  );
  app.post(
    "/api/employees",
    wrap(async (req, res) => {
      const e = employeeSchema.parse(req.body);
      const id = await transaction(async (c) => {
        await c.execute("SELECT id FROM settings WHERE id=1 FOR UPDATE");
        await ensureCatalog(c, e);
        const [r] = await c.execute(
          "INSERT INTO employees (name,email,department,role,status,inactiveDate) VALUES (?,?,?,?,?,?)",
          [e.name, e.email, e.department, e.role, e.status, e.inactiveDate],
        );
        e.phone = await saveEmployeePhone(c, r.insertId, e.phone ?? null);
        await audit(c, "Employee added", "employee", r.insertId, e);
        return r.insertId;
      });
      res.status(201).json({ id, ...e });
    }),
  );
  app.put(
    "/api/employees/:id",
    wrap(async (req, res) => {
      const e = employeeSchema.parse(req.body);
      await transaction(async (c) => {
        await c.execute("SELECT id FROM settings WHERE id=1 FOR UPDATE");
        await ensureCatalog(c, e);
        const [old] = await c.execute(
          "SELECT * FROM employees WHERE id=? FOR UPDATE",
          [req.params.id],
        );
        if (!old.length)
          throw Object.assign(new Error("Employee not found"), { status: 404 });
        await c.execute(
          "UPDATE employees SET name=?,email=?,department=?,role=?,status=?,inactiveDate=? WHERE id=?",
          [e.name, e.email, e.department, e.role, e.status, e.inactiveDate, req.params.id],
        );
        if (e.phone !== undefined)
          await saveEmployeePhone(c, Number(req.params.id), e.phone);
        await audit(c, "Employee updated", "employee", Number(req.params.id), {
          before: old[0],
          after: e,
        });
      });
      res.json({ ok: true });
    }),
  );
  app.get(
    "/api/settings",
    wrap(async (req, res) => {
      const [s] = await query("SELECT rules FROM settings WHERE id=1");
      const rules = parse(s.rules);
      if (!rules.attendanceTimeZone) {
        const [config] = await query(
          "SELECT config FROM whatsapp_config WHERE id=1",
        );
        rules.attendanceTimeZone =
          parse(config.config).timeZone || "Asia/Kolkata";
      }
      res.json(rules);
    }),
  );
  app.put(
    "/api/settings",
    wrap(async (req, res) => {
      const rules = settingsSchema.parse(req.body);
      await transaction(async (c) => {
        const [rows] = await c.execute(
          "SELECT rules FROM settings WHERE id=1 FOR UPDATE",
        );
        const stored = parse(rows[0].rules);
        // The activation date is owned by the scheduler, not a client request.
        if (stored.autoClockOutSince)
          rules.autoClockOutSince = stored.autoClockOutSince;
        else delete rules.autoClockOutSince;
        if (rules.autoAbsentEnabled) {
          if (stored.autoAbsentEnabled && stored.autoAbsentSince) {
            rules.autoAbsentSince = stored.autoAbsentSince;
            if (stored.autoAbsentThrough)
              rules.autoAbsentThrough = stored.autoAbsentThrough;
          } else {
            const [configs] = await c.execute(
              "SELECT config FROM whatsapp_config WHERE id=1",
            );
            const zone =
              rules.attendanceTimeZone ||
              parse(configs[0]?.config || {}).timeZone ||
              "Asia/Kolkata";
            rules.autoAbsentSince = localMessageTime(
              Math.floor(Date.now() / 1000),
              zone,
            ).date;
          }
        }
        await c.execute("UPDATE settings SET rules=? WHERE id=1", [
          JSON.stringify(rules),
        ]);
        const recalculated = await recalculateAttendance(c, rules);
        await audit(c, "Attendance rules updated", "settings", 1, {
          before: parse(rows[0].rules),
          after: rules,
          recalculated,
        });
      });
      res.json(rules);
    }),
  );
  app.get(
    "/api/attendance",
    wrap(async (req, res) => {
      const { from = "2000-01-01", to = "2100-01-01" } = req.query;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to))
        return res.status(400).json({ error: "Invalid date range" });
      res.json(
        (
          await query(
            "SELECT a.*,e.name,e.department,e.email,(aa.employeeId IS NOT NULL) AS wasAutoAbsent FROM attendance a JOIN employees e ON e.id=a.employeeId LEFT JOIN auto_absences aa ON aa.employeeId=a.employeeId AND aa.date=a.date WHERE a.date BETWEEN ? AND ? ORDER BY a.date DESC,e.name",
            [from, to],
          )
        ).map((row) => ({ ...row, notes: attendanceNotes(row.notes) })),
      );
    }),
  );
  app.post(
    "/api/attendance",
    wrap(async (req, res) => {
      const e = entrySchema.parse(req.body);
      let calc, rules;
      await transaction(async (c) => {
        const [settingsRows] = await c.execute(
          "SELECT rules FROM settings WHERE id=1 FOR UPDATE",
        );
        const settings = parse(settingsRows[0].rules);
        const [employees] = await c.execute(
          "SELECT id,status,department FROM employees WHERE id=? FOR UPDATE",
          [e.employeeId],
        );
        if (!employees.length || employees[0].status !== "Active")
          throw Object.assign(new Error("Select an active employee"), {
            status: 400,
          });
        rules = resolveRules(settings, employees[0], e.date);
        const [old] = await c.execute(
          "SELECT * FROM attendance WHERE employeeId=? AND date=? FOR UPDATE",
          [e.employeeId, e.date],
        );
        if (
          old[0]?.mode === "manual" &&
          old[0].status === "Absent" &&
          e.mode === "manual" &&
          e.status === "Absent" &&
          (e.inTime || e.outTime)
        ) {
          const [automaticAbsence] = await c.execute(
            "SELECT employeeId FROM auto_absences WHERE employeeId=? AND date=?",
            [e.employeeId, e.date],
          );
          if (automaticAbsence.length) {
            e.mode = "time";
            if (!e.inTime)
              throw Object.assign(new Error("Clock-in time is required"), {
                status: 400,
              });
            if (
              e.notes ===
              "Automatically marked Absent after day end: no attendance was recorded."
            )
              e.notes = "";
          }
        }
        if (e.mode === "manual" && old[0]) {
          for (const key of ["inTime", "outTime", "overnight"])
            if (!Object.hasOwn(req.body, key))
              e[key] = key === "overnight" ? Boolean(old[0][key]) : old[0][key];
        }
        if (e.mode === "manual" && e.inTime && !e.outTime)
          e.mode = "time";
        try {
          calc = calculate(e, rules);
        } catch (error) {
          throw Object.assign(error, { status: 400 });
        }

        await c.execute(
          `INSERT INTO attendance (employeeId,date,mode,inTime,outTime,overnight,status,workedMinutes,lateMinutes,earlyMinutes,overtimeMinutes,notes,rules) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE mode=VALUES(mode),inTime=VALUES(inTime),outTime=VALUES(outTime),overnight=VALUES(overnight),status=VALUES(status),workedMinutes=VALUES(workedMinutes),lateMinutes=VALUES(lateMinutes),earlyMinutes=VALUES(earlyMinutes),overtimeMinutes=VALUES(overtimeMinutes),notes=VALUES(notes),rules=VALUES(rules)`,
          [
            e.employeeId,
            e.date,
            e.mode,
            e.inTime,
            e.outTime,
            e.overnight,
            calc.status,
            calc.workedMinutes,
            calc.lateMinutes,
            calc.earlyMinutes,
            calc.overtimeMinutes,
            e.notes,
            JSON.stringify(rules),
          ],
        );
        await audit(
          c,
          old.length ? "Attendance updated" : "Attendance recorded",
          "attendance",
          e.employeeId,
          { before: old[0] || null, after: { ...e, ...calc, rules } },
        );
      });
      res.json({ ok: true, ...calc });
    }),
  );
  app.delete(
    "/api/attendance/:employeeId/:date",
    wrap(async (req, res) => {
      const employeeId = Number(req.params.employeeId);
      const date = req.params.date;
      if (
        !Number.isInteger(employeeId) ||
        employeeId < 1 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)
      )
        return res.status(400).json({ error: "Invalid attendance record." });
      await transaction(async (c) => {
        const [old] = await c.execute(
          "SELECT * FROM attendance WHERE employeeId=? AND date=? FOR UPDATE",
          [employeeId, date],
        );
        if (old.length) {
          await c.execute(
            "DELETE FROM attendance WHERE employeeId=? AND date=?",
            [employeeId, date],
          );
          await audit(c, "Attendance times cleared", "attendance", employeeId, {
            date,
            before: old[0],
          });
        }
      });
      res.json({ ok: true, cleared: true });
    }),
  );
  app.get(
    "/api/audit",
    wrap(async (req, res) => res.json([])),
  );
}
