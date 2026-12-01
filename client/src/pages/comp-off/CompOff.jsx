import React, { useEffect, useState } from "react";
import api from "../../services/api.js";

export default function CompOff({ data, onReload, canManage = false }) {
  const [employeeId, setEmployeeId] = useState("");
  const [date, setDate] = useState("");
  const [month, setMonth] = useState("");
  const [kind, setKind] = useState("Present");
  const [units, setUnits] = useState("1");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (data?.today && !month) setMonth(data.today.slice(0, 7));
    if (data?.today && !date) setDate(data.today);
  }, [data?.today]);
  const entries = data?.entries || [];
  const credits = data?.credits || [];
  const employees = data?.employees || [];
  const names = new Map(employees.map((e) => [e.id, e.name]));
  const selected = credits.filter((c) => c.date.startsWith(month) &&
    (!employeeId || String(c.employeeId) === employeeId));
  const requests = selected.filter((c) => c.approvalState);
  const pending = requests.filter((c) => c.approvalState === "pending");
  const history = selected.filter((c) => c.presentCredit || c.halfDayCredit || c.used ||
    c.approvalState || entries.some((e) => e.employeeId === c.employeeId && e.date === c.date));
  const balanceFor = (id) => {
    const rows = credits.filter((c) => c.employeeId === id && c.date.startsWith(month));
    const earned = rows.reduce((n, c) => n + c.presentCredit + c.halfDayCredit * 0.5, 0);
    const used = rows.reduce((n, c) => n + c.used, 0);
    return { earned, used, available: earned - used };
  };
  async function submit(path, body, method, message) {
    setBusy(true); setError(""); setNotice("");
    try {
      await api(path, body, method);
      await onReload();
      setNotice(message);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  function edit(entry) {
    setEmployeeId(String(entry.employeeId)); setDate(entry.date);
    setMonth(entry.date.slice(0, 7)); setKind(entry.kind || "Present");
    setUnits(String(entry.units)); setNote(entry.note || "");
  }
  return <section className="card comp-off-module">
    <h2>Comp-off</h2>
    {data?.error && <p role="alert" className="error-text">Could not load comp-off: {data.error}</p>}
    <div className="table-toolbar report-controls comp-off-filters">
      <label>Employee <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
        <option value="">All employees</option>
        {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
      </select></label>
      <label>Month <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
    </div>
    <h3>Monthly balance</h3>
    <div className="table-scroll comp-off-balance"><table><thead><tr><th>Employee</th><th>Earned days</th><th>Used</th><th>Available</th></tr></thead><tbody>
      {employees.filter((e) => !employeeId || String(e.id) === employeeId).map((e) => {
        const b = balanceFor(e.id);
        return <tr key={e.id}><td>{e.name}</td><td>{b.earned}</td><td>{b.used}</td><td>{b.available}</td></tr>;
      })}
    </tbody></table></div>
    <h3>Long-hours approvals</h3>
    <div className="table-scroll comp-off-approvals"><table><thead><tr><th>Date</th><th>Employee</th><th>Worked</th><th>Threshold</th><th>Decision</th></tr></thead><tbody>
      {requests.map((c) => <tr key={`${c.employeeId}:${c.date}`}>
        <td>{c.date}</td><td>{names.get(c.employeeId)}</td>
        <td>{Math.floor(c.workedMinutes / 60)}h {c.workedMinutes % 60}m</td>
        <td>{c.thresholdHours}h</td><td><div className="comp-off-decision">{c.approvalState} {canManage ? <>
          {c.approvalState !== "approved" && <button type="button" className="button" disabled={busy} onClick={() => submit("/comp-off/decision", { employeeId: c.employeeId, date: c.date, state: "approved" }, "PUT", "Credit approved.")}>Approve +1 Present</button>}{" "}
          {c.approvalState !== "rejected" && <button type="button" className="button" disabled={busy} onClick={() => submit("/comp-off/decision", { employeeId: c.employeeId, date: c.date, state: "rejected" }, "PUT", "Credit rejected.")}>Reject</button>}
        </> : ""}</div></td>
      </tr>)}
    </tbody></table></div>
    {!requests.length && <p className="comp-off-empty">No requests</p>}
    {pending.length > 0 && <p className="comp-off-pending">{pending.length} pending approval</p>}
    {canManage && <form className="comp-off-entry-form" onSubmit={(e) => {
      e.preventDefault();
      submit("/comp-off/entry", { employeeId: Number(employeeId), date, kind, units: Number(units), note }, "PUT", "Monthly balance adjustment saved.");
    }}>
      <h3>Manually adjust balance</h3>
      <div className="form-grid">
        <label>Employee <select required value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
          <option value="">Choose employee</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select></label>
        <label>Date <input type="date" required max={data?.today} value={date} onChange={(e) => { setDate(e.target.value); setMonth(e.target.value.slice(0, 7)); }} /></label>
        <label>Credit column <select value={kind} onChange={(e) => setKind(e.target.value)}><option>Present</option><option>Half day</option></select></label>
        <label>Change in count <input type="number" required min="-9" max="9" step="1" value={units} onChange={(e) => setUnits(e.target.value)} /></label>
        <label className="comp-off-reason">Reason <input maxLength="500" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Manual correction" /></label>
      </div>
      <button className="primary" disabled={busy}>Save adjustment</button>
    </form>}
    {error && <p role="alert" className="error-text">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <h3>Credit history</h3>
    <div className="table-scroll comp-off-history"><table><thead><tr><th>Date</th><th>Employee</th><th>Worked</th><th>Threshold</th><th>Comp-off Present (days)</th><th>Half day units</th><th>Used</th><th>Source / reason</th>{canManage && <th>Manage</th>}</tr></thead><tbody>
      {history.map((c) => {
        const entry = entries.find((e) => e.employeeId === c.employeeId && e.date === c.date);
        return <tr key={`${c.employeeId}:${c.date}`}>
          <td>{c.date}</td><td>{names.get(c.employeeId)}</td>
          <td>{c.workedMinutes == null ? "—" : `${Math.floor(c.workedMinutes / 60)}h ${c.workedMinutes % 60}m`}</td>
          <td>{c.thresholdHours}h</td><td>{c.presentCredit + c.halfDayCredit * 0.5 || "—"}</td><td>{c.halfDayCredit || "—"}</td><td>{c.used || "—"}</td>
          <td>{c.source}{c.note ? ` · ${c.note}` : ""}</td>
          {canManage && <td>{entry && <><button type="button" className="button" disabled={busy} onClick={() => edit(entry)}>Edit</button>{" "}
            <button type="button" className="button" disabled={busy} onClick={() => {
              if (window.confirm(`Remove manual adjustment for ${names.get(entry.employeeId)} on ${entry.date}?`))
                submit(`/comp-off/entry/${entry.employeeId}/${entry.date}`, undefined, "DELETE", "Adjustment removed.");
            }}>Remove</button></>}</td>}
        </tr>;
      })}
    </tbody></table></div>
    {!history.length && <p className="comp-off-empty">No activity</p>}
  </section>;
}
