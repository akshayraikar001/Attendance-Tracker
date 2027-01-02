import { compOffEarned } from "../../../../shared/comp-off.js";
import { useTimeFormatter } from "../../components/common/TimeDisplay.jsx";
import React, { useState } from "react";
import { Download, Printer } from "lucide-react";
import DateNavigator from "../../components/common/DateNavigator.jsx";
import { monthlyData } from "../../../../shared/monthly.js";
import { downloadMonthlyWorkbook } from "../../utils/exportWorkbook.js";
import MonthlyCalendarPrint from "./MonthlyCalendarPrint.jsx";
import MonthlyGridPrint from "./MonthlyGridPrint.jsx";
const short = {
  Present: "P",
  Absent: "A",
  "Half day": "½",
  Attended: "AT",
  "In progress": "IP",
  Holiday: "H",
  Unmarked: "—",
  "Comp off": "CO",
  "Half comp off": "½CO",
};
const hours = (n) => (n == null ? "" : `${Math.floor(n / 60)}h ${n % 60}m`);
export default function MonthlyReport({
  employees,
  records,
  holidays,
  rules,
  onEdit,
  onBulkAttendance,
  compOffCredits = [],
}) {
  const clock = useTimeFormatter();
  const [month, setMonth] = useState(
      new Date().toLocaleDateString("en-CA").slice(0, 7),
    ),
    [group, setGroup] = useState("All groups"),
    [showAttended, setShowAttended] = useState(false),
    [printTemplate, setPrintTemplate] = useState("compact"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const report = monthlyData({
    employees,
    records,
    month,
    holidays,
    weeklyOffDays: rules.weeklyOffDays ?? [0],
    department: group,
    showDailyWorkingAverage: rules.showDailyWorkingAverage ?? true,
    averageIncludeHalfDays: rules.averageIncludeHalfDays ?? false,
    averageIncludeHalfDayOvertime: rules.averageIncludeHalfDayOvertime ?? false,
    halfDayHours: rules.halfDayHours,
    employeeRules: rules.employeeRules,
    groupRules: rules.groupRules,
    compOffCredits,
  });
  const compOffPresentTotal = report.people.reduce((sum, person) => sum + person.compOffPresent, 0);
  const averageClass = report.showDailyWorkingAverage ? "print-hide-time" : "average-screen-hidden print-hide-time";
  async function download(statusOnly = false) {
    setBusy(true);
    setError("");
    try {
      await downloadMonthlyWorkbook(report, month, {
        statusOnly,
        showAttended,
      });
    } catch {
      setError("Could not export the monthly report. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card monthly-report">
      {printTemplate === "weekly" ? <MonthlyCalendarPrint report={report} month={month} showAttended={showAttended} /> : printTemplate === "calendar" ? <MonthlyGridPrint report={report} month={month} showAttended={showAttended} /> : <div className="print-sheet print-monthly" aria-label="Monthly attendance print view">
        <header className="print-sheet-header">
          <span className="print-sheet-kicker">Dayline · Attendance</span>
          <h1>Monthly attendance</h1>
          <p>{month} · {group} · {report.people.length} employees</p>
        </header>
        <div className="print-month-legend">
          {Object.entries(short).map(([status, abbr]) => <span key={status}><b>{abbr}</b> {status}</span>)}
          <span className="print-credit-key">Purple outline = Comp-off earned</span>
        </div>
        {report.people.map((person) => <article className="print-month-person" key={person.id}>
          <div className="print-month-person-header">
            <div><h2>{person.name}</h2><span>{person.department}</span></div>
            <div className="print-month-counts">
              <span>Present <b>{person.counts.Present - person.compOffPresent}</b>{person.compOffPresent ? ` + ${person.compOffPresent} = ${person.counts.Present}` : ""}</span>
              <span>Absent <b>{person.counts.Absent}</b></span>
              <span>Half day <b>{person.counts["Half day"]}</b></span>
              {showAttended && <span>Attended <b>{person.counts.Attended}</b></span>}
            </div>
          </div>
          <div className="print-month-grid">
            {person.entries.map((entry) => <div
              key={entry.date}
              className={`print-month-day print-status-${entry.status.toLowerCase().replaceAll(" ", "-")}${entry.compOffPresent || entry.compOffHalfDay ? " print-month-credit" : ""}`}
            >
              <span>{Number(entry.date.slice(-2))} <small>{report.days.find((day) => day.date === entry.date)?.weekday}</small></span>
              <b>{short[entry.status] || entry.status}</b>
              {(entry.compOffPresent || entry.compOffHalfDay) ? <em>+{entry.compOffPresent + entry.compOffHalfDay * 0.5}</em> : null}
            </div>)}
          </div>
        </article>)}
        {!report.people.length && <div className="print-empty">No employees for this selection</div>}
      </div>}
      <div className="card-heading">
        <div>
          <h2>Monthly attendance · {month}</h2>
        </div>
        <div className="heading-actions">
          {onBulkAttendance && (
            <button className="button" onClick={onBulkAttendance}>
              Bulk attendance
            </button>
          )}
          <button className="button" disabled={busy} onClick={() => download()}>
            <Download size={16} />
            {busy ? "Exporting…" : "Export with time"}
          </button>
          <button
            className="button"
            disabled={busy}
            onClick={() => download(true)}
          >
            <Download size={16} /> Export P / A / H only
          </button>
          <label className="print-template-picker">
            Print template
            <select value={printTemplate} onChange={(e) => setPrintTemplate(e.target.value)}>
              <option value="compact">Compact</option>
              <option value="weekly">Weekly</option>
              <option value="calendar">Calendar</option>
            </select>
          </label>
          <button className="button" onClick={() => window.print()}>
            <Printer size={16} />
            Print
          </button>
        </div>
      </div>
      <div className="table-toolbar monthly-report-filters">
        <DateNavigator
          label="Report month"
          type="month"
          value={month}
          onChange={(value) => value && setMonth(value)}
        />
        <label>
          Department
          <select value={group} onChange={(e) => setGroup(e.target.value)}>
            <option>All groups</option>
            {[...new Set(employees.map((e) => e.department))].map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
        <label className="attended-column-toggle" title="Show Attended column">
          <input
            type="checkbox"
            aria-label="Show Attended column"
            checked={showAttended}
            onChange={(e) => setShowAttended(e.target.checked)}
          />
          <span>Attended</span>
        </label>
      </div>
      <div className="monthly-summary">
        {[
          "Present",
          "Absent",
          "Half day",
          ...(showAttended ? ["Attended"] : []),
        ].map((status) => (
          <div
            key={status}
            className={
              "month-summary " + status.toLowerCase().replace(" ", "-")
            }
          >
            <strong>{report.totals[status] - (status === "Present" ? compOffPresentTotal : 0)}</strong>
            <span>{status} days{status === "Present" && compOffPresentTotal ? ` ${compOffPresentTotal > 0 ? "+" : ""}${compOffPresentTotal}=${report.totals.Present}` : null}</span>
          </div>
        ))}
      </div>
      <div className="monthly-legend">
        {Object.entries(short).map(([status, abbr]) => (
          <span key={status}>
            <b className={"badge " + status.toLowerCase().replace(" ", "-")}>
              {abbr}
            </b>
            {status}
          </span>
        ))}
      </div>
      {error && (
        <p role="alert" className="error-text bulk-message">
          {error}
        </p>
      )}
      <div className="table-scroll">
        <table className="month-table">
          <thead>
            <tr>
              <th className="month-name">Employee</th>
              {report.days.map((day) => (
                <th
                  className={day.holiday ? "weekly-holiday" : ""}
                  key={day.date}
                  title={day.holiday?.name}
                >
                  <strong>{Number(day.date.slice(-2))}</strong>
                  <small>{day.weekday}</small>
                </th>
              ))}
              <th
                className="month-status-total present"
                title="Recorded Present days plus comp-off credit"
              >
                P
              </th>
              <th className="month-status-total absent" title="Absent days">
                A
              </th>
              <th className="month-status-total half-day" title="Recorded Half days">
                ½
              </th>
              {showAttended && (
                <th
                  className="month-status-total attended"
                  title="Records with Attended status"
                >
                  Attended
                </th>
              )}
              <th className="print-hide-time">Total hours</th>
              {report.showDailyWorkingAverage && (
                <th
                  className={averageClass}
                  title={
                    report.averageIncludeHalfDayOvertime
                      ? "Present-day hours plus half-day hours above the half-day minimum ÷ measured Present days"
                      : report.averageIncludeHalfDays
                        ? "Recorded hours on Present and Half days ÷ those measured days"
                        : "Recorded hours on Present days ÷ those measured days"
                  }
                >
                  Daily working avg
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {report.people.map((person) => (
              <tr key={person.id}>
                <td className="month-name">
                  <strong>{person.name}</strong>
                  <small>{person.department}</small>
                </td>
                {person.entries.map((entry) => (
                  <td
                    key={entry.date}
                    className={
                      "month-cell " +
                      (entry.compOffPresent || entry.compOffHalfDay ? "comp-off-earned " : "") +
                      entry.status.toLowerCase().replace(" ", "-")
                    }
                  >
                    <button
                      disabled={person.status !== "Active"}
                      aria-label={`${person.name}, ${entry.date}, ${entry.status}${entry.workedMinutes != null ? ", " + hours(entry.workedMinutes) : ""}`}
                      title={
                        entry.status +
                        (compOffEarned(
                          entry,
                          holidays,
                          rules.weeklyOffDays ?? [0],
                          new Date().toLocaleDateString("en-CA"),
                        )
                          ? ` · Comp-off earned: ${compOffEarned(entry, holidays, rules.weeklyOffDays ?? [0])} day(s)`
                          : "") +
                        (entry.inTime
                          ? ` · ${clock(entry.inTime)}–${entry.outTime ? clock(entry.outTime) : "open"}`
                          : "") +
                        (entry.extraPresent
                          ? ` · Approved long-hours Present: +${entry.extraPresent}`
                          : "") +
                        (entry.compOffPresent || entry.compOffHalfDay
                          ? ` · Comp-off balance: +${entry.compOffPresent + entry.compOffHalfDay * 0.5} day(s)`
                          : "")
                      }
                      onClick={() =>
                        onEdit({ employeeId: person.id, date: entry.date })
                      }
                    >
                      <strong>{short[entry.status]}</strong>
                      {entry.workedMinutes != null && (
                        <small className="print-hide-time">{hours(entry.workedMinutes)}</small>
                      )}
                    </button>
                  </td>
                ))}
                <td className="month-total month-status-total present">
                  {person.counts.Present - person.compOffPresent}
                  {person.compOffPresent ? <small title="Comp-off Present credit">{person.compOffPresent > 0 ? "+" : ""}{person.compOffPresent}={person.counts.Present}</small> : null}
                </td>
                <td className="month-total month-status-total absent">
                  {person.counts.Absent}
                </td>
                <td className="month-total month-status-total half-day">
                  {person.counts["Half day"]}
                </td>
                {showAttended && (
                  <td className="month-total month-status-total attended">
                    {person.counts.Attended}
                  </td>
                )}
                <td className="print-hide-time">{hours(person.totalMinutes)}</td>
                {report.showDailyWorkingAverage && (
                  <td className={averageClass}>
                    {person.averageMinutes == null
                      ? "—"
                      : hours(Math.round(person.averageMinutes))}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {!report.people.length && (
          <p className="empty">No employees for this selection.</p>
        )}
      </div>
    </section>
  );
}
