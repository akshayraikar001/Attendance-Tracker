import {
  localMessageTime,
  parseAttendanceMessage,
} from "../../../../server/src/utils/whatsapp-parser.js";

export function matchedEmployee(message, employees = [], links = []) {
  const active = employees.filter((employee) => employee.status === "Active");
  if (message.employeeId)
    return active.find(
      (employee) => employee.id === Number(message.employeeId),
    );
  const identity =
    message.senderId ||
    (/^\d+@s\.whatsapp\.net$/.test(message.sender || "")
      ? `phone:${message.sender.split("@")[0]}`
      : "");
  if (!identity) return;
  const ids = new Set(
    links
      .filter((link) => link.identity === identity)
      .map((link) => Number(link.employeeId)),
  );
  if (identity.startsWith("phone:"))
    for (const employee of active)
      if (String(employee.phone || "").replace(/\D/g, "") === identity.slice(6))
        ids.add(employee.id);
  if (ids.size !== 1) return;
  return active.find((employee) => employee.id === [...ids][0]);
}

export function reviewSuggestion(event, employees, links, zone, config) {
  const original = String(event.text || "");
  const normalized = original.replace(
    /^(\s*(?:(?:clock|check)[ -]?)?)(our|ot|oout|outt|inn)(?=\b|\d)/i,
    (_match, prefix, typo) =>
      prefix + (typo.toLowerCase() === "inn" ? "in" : "out"),
  );
  const parsed = parseAttendanceMessage(
    normalized,
    Number(event.timestamp),
    zone,
    config,
  );
  const employee = matchedEmployee(event, employees, links);
  return {
    employeeId: employee?.id || "",
    date: event.date || localMessageTime(Number(event.timestamp), zone).date,
    action:
      parsed?.action ||
      (/^\s*(?:(?:clock|check)[ -]?)?(?:out|our|ot|oout|outt)\b/i.test(original)
        ? "out"
        : "in"),
    time: parsed?.time || "",
  };
}
