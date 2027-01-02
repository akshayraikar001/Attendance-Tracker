import React from "react";

const statusCode = {
  Present: "P", Absent: "A", "Half day": "½", Attended: "AT",
  "In progress": "IP", Holiday: "H", Unmarked: "—",
  "Comp off": "CO", "Half comp off": "½C",
};

export default function MonthlyGridPrint({ report, month, showAttended }) {
  const monthName = new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-GB", {
    month: "long", year: "numeric", timeZone: "UTC",
  });
  const entriesByPerson = new Map(report.people.map((person) => [
    person.id, new Map(person.entries.map((entry) => [entry.date, entry])),
  ]));
  const totalColumns = showAttended ? 6 : 5;
  const dayWidth = 76 / report.days.length;
  const totalWidth = 13 / totalColumns;

  return <div className="print-sheet print-month-grid-sheet" aria-label="Monthly calendar print view">
    <header className="print-sheet-header">
      <span className="print-sheet-kicker">Dayline · Attendance calendar</span>
      <h1>{monthName}</h1>
      <p>{report.people.length} employees · One row per employee · Purple outline marks comp-off earned</p>
    </header>
    <div className="print-month-grid-legend">
      {Object.entries(statusCode).map(([status, code]) => <span key={status} className={`print-status-${status.toLowerCase().replaceAll(" ", "-")}`}><b>{code}</b> {status}</span>)}
      <span><b>CO</b> Comp-off total</span>
    </div>
    <table className="print-full-calendar-table">
      <colgroup>
        <col style={{ width: "11%" }} />
        {report.days.map((day) => <col key={day.date} style={{ width: `${dayWidth}%` }} />)}
        {Array.from({ length: totalColumns }, (_, index) => <col key={index} style={{ width: `${totalWidth}%` }} />)}
      </colgroup>
      <thead><tr>
        <th scope="col" className="print-full-calendar-name">Employee</th>
        {report.days.map((day) => <th scope="col" key={day.date} className={day.holiday ? "print-full-calendar-holiday" : ""} title={day.date}>
          <b>{Number(day.date.slice(-2))}</b><small>{day.weekday.slice(0, 1)}</small>
        </th>)}
        <th scope="col" title="Present without comp-off">P</th>
        <th scope="col" title="Comp-off added to Present">CO</th>
        <th scope="col" title="Present including comp-off">=</th>
        <th scope="col" title="Absent">A</th>
        <th scope="col" title="Half day">½</th>
        {showAttended && <th scope="col" title="Attended">AT</th>}
      </tr></thead>
      <tbody>{report.people.map((person) => <tr key={person.id}>
        <th scope="row" className="print-full-calendar-name">{person.name}<small>{person.department}</small></th>
        {report.days.map((day) => {
          const entry = entriesByPerson.get(person.id)?.get(day.date);
          const earned = (entry?.compOffPresent || 0) + (entry?.compOffHalfDay || 0) * 0.5;
          return <td key={day.date} title={`${day.date}: ${entry?.status || "Unmarked"}${earned ? `; +${earned} comp-off` : ""}`}
            className={`print-full-calendar-day print-status-${(entry?.status || "unmarked").toLowerCase().replaceAll(" ", "-")}${earned ? " print-full-calendar-credit" : ""}`}>
            {statusCode[entry?.status] || entry?.status || "—"}
          </td>;
        })}
        <td className="print-full-calendar-total">{person.counts.Present - person.compOffPresent}</td>
        <td className="print-full-calendar-total">{person.compOffPresent ? `+${person.compOffPresent}` : "—"}</td>
        <td className="print-full-calendar-total">{person.counts.Present}</td>
        <td className="print-full-calendar-total">{person.counts.Absent}</td>
        <td className="print-full-calendar-total">{person.counts["Half day"]}</td>
        {showAttended && <td className="print-full-calendar-total">{person.counts.Attended}</td>}
      </tr>)}</tbody>
    </table>
    {!report.people.length && <div className="print-empty">No employees for this selection</div>}
  </div>;
}
