import React, { useState } from "react";
import { compOffThresholdHours } from "../../../../shared/comp-off.js";

export default function CompOffSettings({ rules, employees, departments = [] }) {
  const [scope, setScope] = useState("workspace");
  const [target, setTarget] = useState("");
  const employee = employees.find((e) => String(e.id) === target);
  const selected = scope === "employee"
    ? rules.employeeRules?.[target] || rules.groupRules?.[employee?.department] || rules
    : scope === "group" ? rules.groupRules?.[target] || rules : rules;
  return (
    <section className="card settings-card comp-off-settings">
      <h2>Comp-off settings</h2>
      <div className="form-grid">
        <label>Show settings for
          <select value={scope} onChange={(e) => { setScope(e.target.value); setTarget(""); }}>
            <option value="workspace">Whole workspace</option>
            <option value="group">Department / group</option>
            <option value="employee">Individual employee</option>
          </select>
        </label>
        {scope !== "workspace" && <label>{scope === "group" ? "Department" : "Employee"}
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Choose {scope === "group" ? "department" : "employee"}</option>
            {scope === "group"
              ? [...new Set([...departments, ...employees.map((e) => e.department)])].map((name) => <option key={name} value={name}>{name}</option>)
              : employees.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.department}</option>)}
          </select>
        </label>}
      </div>
      {(scope === "workspace" || target) && <div className="form-grid">
        <label>Shift start<input readOnly value={selected.shiftStart || rules.shiftStart} /></label>
        <label>Shift end<input readOnly value={selected.shiftEnd || rules.shiftEnd} /></label>
        <label>Full-day hours<input readOnly value={selected.fullDayHours ?? rules.fullDayHours} /></label>
        <label>Get +1 Present when worked hours reach
          <input readOnly value={`${compOffThresholdHours(selected.fullDayHours ?? rules.fullDayHours)} hours`} />
        </label>
      </div>}
    </section>
  );
}
