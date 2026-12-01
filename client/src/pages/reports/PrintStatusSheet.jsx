import React from "react";

const creditFor = (row) => (row.compOffPresent || 0) + (row.compOffHalfDay || 0) * 0.5;

export default function PrintStatusSheet({ title, subtitle, firstColumn, rows, firstValue }) {
  return <div className="print-sheet" aria-label={`${title} print view`}>
    <header className="print-sheet-header">
      <span className="print-sheet-kicker">Dayline · Attendance</span>
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </header>
    <table className="print-status-table">
      <colgroup><col /><col /><col /></colgroup>
      <thead><tr><th>{firstColumn}</th><th>Status</th><th>Comp-off</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.employeeId ? `${row.employeeId}:${row.date}` : row.date}>
        <td>{firstValue(row)}</td>
        <td><span className={`print-status print-status-${row.status.toLowerCase().replaceAll(" ", "-")}`}>{row.status}</span></td>
        <td>{creditFor(row) ? `+${creditFor(row)}` : "—"}</td>
      </tr>)}</tbody>
    </table>
    {!rows.length && <div className="print-empty">No attendance records</div>}
  </div>;
}
