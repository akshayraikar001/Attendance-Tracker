import { holidayForDate } from "./calendar.js";

export const hasRecordedWork = (record) =>
  ["Present", "Half day", "Attended"].includes(record.status);
export const compOffUsed = (record) =>
  record.status === "Comp off" ? 1 : record.status === "Half comp off" ? 0.5 : 0;
export const isHolidayWork = (record, holidays = [], weeklyOffDays = [0]) =>
  Boolean(record && ["Present", "Half day"].includes(record.status) &&
    holidayForDate(record.date, holidays, weeklyOffDays));

export const compOffThresholdHours = (fullDayHours) =>
  Math.max(1, Math.round(Number(fullDayHours) * 1.8));

export function fullDayHoursFor(record, employee, rules = {}) {
  let snapshot = record?.rules;
  if (typeof snapshot === "string") {
    try { snapshot = JSON.parse(snapshot); } catch { snapshot = null; }
  }
  return snapshot?.fullDayHours ??
    rules.employeeRules?.[employee?.id]?.fullDayHours ??
    rules.groupRules?.[employee?.department]?.fullDayHours ??
    rules.fullDayHours ?? 8;
}

export function longHoursEligible(record, fullDayHours, today) {
  return record?.status === "Present" && (!today || record.date <= today) &&
    !(record.inTime && !record.outTime) &&
    Number.isFinite(Number(record.workedMinutes)) &&
    Number(record.workedMinutes) >= compOffThresholdHours(fullDayHours) * 60;
}

export function compOffEarned(record, holidays = [], weeklyOffDays = [0], today) {
  if (!record || (today && record.date > today) ||
      (record.inTime && !record.outTime) ||
      !holidayForDate(record.date, holidays, weeklyOffDays)) return 0;
  return record.status === "Present" ? 1 : record.status === "Half day" ? 0.5 : 0;
}

// Manual entries are signed monthly adjustments. Decisions stay tied to a work
// date; edited attendance must still qualify before an approval counts.
export function compOffCredits(records, entries = [], employees = [], rules = {},
  holidays = [], weeklyOffDays = [0], today, decisions = []) {
  const people = new Map(employees.map((e) => [Number(e.id), e]));
  const byDate = new Map(records.map((r) => [`${r.employeeId}:${r.date}`, r]));
  const manual = new Map(entries.map((e) => [`${e.employeeId}:${e.date}`, e]));
  const decided = new Map(decisions.map((d) => [`${d.employeeId}:${d.date}`, d]));
  return [...new Set([...byDate.keys(), ...manual.keys()])].map((key) => {
    const record = byDate.get(key);
    const entry = manual.get(key);
    const decision = decided.get(key);
    const [employeeId, date] = key.split(":");
    const fullDayHours = fullDayHoursFor(record, people.get(Number(employeeId)), rules);
    const holidayCredit = compOffEarned(record, holidays, weeklyOffDays, today);
    const eligible = holidayCredit === 0 && longHoursEligible(record, fullDayHours, today);
    const extraPresent = eligible && decision?.state === "approved" ? 1 : 0;
    const manualUnits = Number(entry?.units || 0);
    const manualKind = entry?.kind || "Present";
    const manualPresent = manualKind === "Present" ? manualUnits : 0;
    const manualHalfDay = manualKind === "Half day" ? manualUnits : 0;
    const holidayPresent = record?.status === "Present" ? holidayCredit : 0;
    const holidayHalfDay = record?.status === "Half day" ? holidayCredit * 2 : 0;
    return {
      employeeId: Number(employeeId), date,
      extraPresent, holidayCredit, holidayPresent, holidayHalfDay,
      manualPresent, manualHalfDay,
      presentCredit: extraPresent + holidayPresent + manualPresent,
      halfDayCredit: holidayHalfDay + manualHalfDay,
      used: record ? compOffUsed(record) : 0,
      source: entry ? "Manual adjustment" : eligible ? (decision?.state || "Pending approval") : "Holiday",
      note: entry?.note || "", workedMinutes: record?.workedMinutes ?? null,
      fullDayHours, thresholdHours: compOffThresholdHours(fullDayHours),
      approvalState: eligible ? (decision?.state || "pending") : null,
    };
  }).sort((a, b) => b.date.localeCompare(a.date));
}

export function compOffBalance(records, holidays = [], weeklyOffDays = [0], today,
  credits = [], month = today?.slice(0, 7)) {
  const selected = credits.filter((c) => !month || c.date.startsWith(month));
  const earned = selected.reduce((n, c) => n + c.presentCredit + c.halfDayCredit * 0.5, 0);
  const used = selected.reduce((n, c) => n + c.used, 0);
  return { earned, used, available: earned - used };
}

export function validateCompOff(records, dates, kind, holidays, weeklyOffDays,
  today, credits = []) {
  const units = compOffUsed({ status: kind });
  if (records.some((r) => dates.includes(r.date) &&
    (hasRecordedWork(r) || r.inTime || r.outTime || r.workedMinutes > 0 || compOffUsed(r))))
    throw new Error("Comp-off cannot replace recorded work or existing comp-off. Choose another date.");
  for (const month of new Set(dates.map((date) => date.slice(0, 7)))) {
    const count = dates.filter((date) => date.startsWith(month)).length;
    const balance = compOffBalance(records, holidays, weeklyOffDays, today, credits, month);
    if (balance.available < count * units)
      throw new Error(`Insufficient comp-off in ${month}: ${balance.available} day(s) available; ${count * units} required.`);
  }
}
