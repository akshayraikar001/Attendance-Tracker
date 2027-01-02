import WorkedTime from "../../components/common/WorkedTime.jsx";
import { useTimeFormatter } from "../../components/common/TimeDisplay.jsx";
import DateNavigator from "../../components/common/DateNavigator.jsx";
import { holidayForDate } from "../../../../shared/calendar.js";
import { downloadAttendanceWorkbook } from "../../utils/exportWorkbook.js";
import React, { useState } from "react";
import { Download, Printer } from "lucide-react";
import PrintStatusSheet from "./PrintStatusSheet.jsx";
export default function DailyReport({
  employees,
  records,
  date,
  setDate,
  holidays = [],
  weeklyOffDays = [0],
  compOffCredits = [],
}) {
  const clock = useTimeFormatter();
  const [group, setGroup] = useState("All groups");
  const [sort, setSort] = useState("default");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const holiday = holidayForDate(date, holidays, weeklyOffDays);
  const daily = records.filter((r) => r.date === date);
  const rows = employees
    .filter(
      (e) => e.status === "Active" || daily.some((r) => r.employeeId === e.id),
    )
    .filter((e) => group === "All groups" || e.department === group)
    .map((e) => ({
      ...e,
      ...daily.find((r) => r.employeeId === e.id),
      employeeId: e.id,
      status:
        daily.find((r) => r.employeeId === e.id)?.status ??
        (holiday ? "Holiday" : "Unmarked"),
      extraPresent:
        compOffCredits.find((c) => c.employeeId === e.id && c.date === date)
          ?.extraPresent || 0,
      compOffPresent: compOffCredits.find((c) => c.employeeId === e.id && c.date === date)
        ?.presentCredit || 0,
      compOffHalfDay: compOffCredits.find((c) => c.employeeId === e.id && c.date === date)
        ?.halfDayCredit || 0,
    }));
  if (sort !== "default") {
    const [field, direction] = sort.split("-");
    const minutes = (row) => {
      if (!row[field]) return null;
      const [hours, mins] = row[field].split(":").map(Number);
      return (
        hours * 60 + mins + (field === "outTime" && row.overnight ? 1440 : 0)
      );
    };
    rows.sort((a, b) => {
      const left = minutes(a);
      const right = minutes(b);
      if (left == null) return right == null ? 0 : 1;
      if (right == null) return -1;
      return (left - right) * (direction === "asc" ? 1 : -1);
    });
  }
  const groups = [...new Set(employees.map((e) => e.department))];
  const fields = [
    "Name",
    "In time",
    "Out time",
    "Total hours",
    "Status",
    "Comp-off earned",
    "Notes",
  ];
  const values = (r) => [
    r.name,
    clock(r.inTime),
    clock(r.outTime) + (r.outTime && r.overnight ? " (+1 day)" : ""),
    r.workedMinutes == null
      ? "—"
      : `${Math.floor(r.workedMinutes / 60)}h ${r.workedMinutes % 60}m`,
    r.status,
    r.compOffPresent || r.compOffHalfDay ? `+${r.compOffPresent + r.compOffHalfDay * 0.5} day` : "—",
    r.notes || "—",
  ];
  async function download() {
    setExporting(true);
    setExportError("");
    try {
      await downloadAttendanceWorkbook(rows, {
        simple: true,
        filename: `daily-attendance-${date}.xlsx`,
      });
    } catch {
      setExportError("Could not export Excel. Please try again.");
    } finally {
      setExporting(false);
    }
  }
  return (
    <section className="card daily-report">
      <PrintStatusSheet
        title="Daily attendance"
        subtitle={`${date} · ${group} · ${rows.length} employees${holiday ? ` · ${holiday.name}` : ""}`}
        firstColumn="Employee"
        firstValue={(row) => row.name}
        rows={rows.map((row) => ({ ...row, date }))}
      />
      <div className="card-heading">
        <div>
          <h2>Daily report · {date}</h2>
          <p>
            {group} · {rows.length} employees
            {holiday ? ` · Holiday: ${holiday.name}` : ""}
          </p>
        </div>
        <div className="heading-actions">
          <button className="button" onClick={download} disabled={exporting}>
            <Download size={16} />
            {exporting ? "Exporting…" : "Export Excel"}
          </button>
          <button className="button" onClick={() => window.print()}>
            <Printer size={16} />
            Print
          </button>
        </div>
      </div>
      <div className="table-toolbar report-controls">
        <DateNavigator
          label="Day"
          value={date}
          onChange={(v) => v && setDate(v)}
          required
        />

        <label>
          Group
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            <option>All groups</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
        <label>
          Sort by
          <select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="default">Default order</option>
            <option value="inTime-asc">In time · Earliest first</option>
            <option value="inTime-desc">In time · Latest first</option>
            <option value="outTime-asc">Out time · Earliest first</option>
            <option value="outTime-desc">Out time · Latest first</option>
          </select>
        </label>
      </div>
      {exportError && (
        <p className="error-text" role="alert">
          {exportError}
        </p>
      )}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {fields.map((f) => (
                <th key={f} className={["In time", "Out time", "Total hours", "Notes"].includes(f) ? "print-hide-time" : undefined}>{f}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.employeeId} className={r.compOffPresent || r.compOffHalfDay ? "comp-off-earned" : ""}>
                {values(r).map((v, i) => (
                  <td key={i} className={[1, 2, 3, 6].includes(i) ? "print-hide-time" : undefined}>
                    {i === 4 ? (
                      <span
                        className={
                          "badge " + r.status.toLowerCase().replaceAll(" ", "-")
                        }
                      >
                        <i aria-hidden="true" />
                        {v}
                      </span>
                    ) : i === 3 ? (
                      <WorkedTime entry={r} />
                    ) : (
                      v
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <div className="empty">No employees in this group.</div>
        )}
      </div>
    </section>
  );
}
