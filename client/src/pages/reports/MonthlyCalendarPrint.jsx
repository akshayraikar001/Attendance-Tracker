import React from "react";

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const short = {
  Present: "P", Absent: "A", "Half day": "½", Attended: "AT",
  "In progress": "IP", Holiday: "H", Unmarked: "—",
  "Comp off": "CO", "Half comp off": "½CO",
};
const creditFor = (entry) => (entry?.compOffPresent || 0) + (entry?.compOffHalfDay || 0) * 0.5;

export default function MonthlyCalendarPrint({ report, month, showAttended }) {
  const firstWeekday = (new Date(`${month}-01T12:00:00Z`).getUTCDay() + 6) % 7;
  const monthName = new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-GB", {
    month: "long", year: "numeric", timeZone: "UTC",
  });
  const slots = [...Array.from({ length: firstWeekday }, () => null), ...report.days];
  while (slots.length % 7) slots.push(null);
  const weeks = Array.from({ length: slots.length / 7 }, (_, index) => slots.slice(index * 7, index * 7 + 7))
    .filter((week) => week.some(Boolean));
  const entriesByPerson = new Map(report.people.map((person) => [
    person.id, new Map(person.entries.map((entry) => [entry.date, entry])),
  ]));

  return <div className="print-sheet print-calendar" aria-label="Monthly weekly print view">
    <header className="print-sheet-header">
      <span className="print-sheet-kicker">Dayline · Weekly attendance</span>
      <h1>{monthName}</h1>
      <p>{report.people.length} employees · Purple outline marks comp-off earned</p>
    </header>
    <div className="print-calendar-legend">
      {Object.entries(short).map(([status, code]) => <span key={status}><b>{code}</b> {status}</span>)}
    </div>
    {weeks.map((week, weekIndex) => {
      const activeDays = week.filter(Boolean);
      return <section className="print-calendar-week" key={weekIndex}>
      <h2>Week {weekIndex + 1} · {Number(activeDays[0].date.slice(-2))}–{Number(activeDays.at(-1).date.slice(-2))} {monthName}</h2>
      <table className="print-calendar-table">
        <colgroup><col className="print-calendar-name-col" />{activeDays.map((day) => <col key={day.date} style={{ width: `${75 / activeDays.length}%` }} />)}</colgroup>
        <thead><tr><th scope="col">Employee</th>{activeDays.map((day) => <th scope="col" key={day.date}>
          <span>{weekdays[(new Date(`${day.date}T12:00:00Z`).getUTCDay() + 6) % 7]}</span><strong>{Number(day.date.slice(-2))}</strong>
        </th>)}</tr></thead>
        <tbody>{report.people.map((person) => <tr key={person.id}>
          <th scope="row">{person.name}<small>{person.department}</small></th>
          {activeDays.map((day) => {
            const entry = entriesByPerson.get(person.id)?.get(day.date);
            return <td key={day.date} className={entry
              ? `print-calendar-cell print-status-${entry.status.toLowerCase().replaceAll(" ", "-")}${creditFor(entry) ? " print-calendar-credit" : ""}`
              : "print-calendar-empty"}>
              {entry && <><b>{short[entry.status] || entry.status}</b>{creditFor(entry) ? <small>+{creditFor(entry)}</small> : null}</>}
            </td>;
          })}
        </tr>)}</tbody>
      </table>
    </section>;})}
    <section className="print-calendar-totals">
      <h2>Monthly totals</h2>
      <table className="print-calendar-totals-table">
        <thead><tr><th>Employee</th><th>Present</th><th>Comp-off</th><th>Total</th><th>Absent</th><th>Half day</th>{showAttended && <th>Attended</th>}</tr></thead>
        <tbody>{report.people.map((person) => <tr key={person.id}>
          <th scope="row">{person.name}</th>
          <td>{person.counts.Present - person.compOffPresent}</td>
          <td>{person.compOffPresent ? `+${person.compOffPresent}` : "—"}</td>
          <td>{person.counts.Present}</td>
          <td>{person.counts.Absent}</td>
          <td>{person.counts["Half day"]}</td>
          {showAttended && <td>{person.counts.Attended}</td>}
        </tr>)}</tbody>
      </table>
    </section>
    {!report.people.length && <div className="print-empty">No employees for this selection</div>}
  </div>;
}
