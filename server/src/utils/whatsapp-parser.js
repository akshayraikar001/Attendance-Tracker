import { withoutMentions } from "../../../shared/message-text.js";
import { parseTime } from "../../../shared/time.js";
export function localMessageTime(timestamp, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(timestamp * 1000))
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}
export function dayBounds(date, zone) {
  const midnight = Date.parse(date + "T00:00:00Z") / 1000;
  const boundary = (target) => {
    let low = midnight - 36 * 3600,
      high = midnight + 60 * 3600;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (localMessageTime(mid, zone).date < target) low = mid + 1;
      else high = mid;
    }
    return low;
  };
  return [
    boundary(date),
    boundary(new Date((midnight + 86400) * 1000).toISOString().slice(0, 10)),
  ];
}
export function senderIdentity(message) {
  // Only author fields can identify an employee; never use a group address,
  // a quoted author, or a bare numeric LID as a phone number.
  const candidates = [
    message.sender,
    message.key?.participant,
    message.participant,
    message.key?.participantAlt,
    message.participantAlt,
  ];
  for (const value of candidates) {
    const match = String(value || "").match(
      /^(\d+)(?::\d+)?@(s\.whatsapp\.net|c\.us)$/,
    );
    if (match) return "phone:" + match[1];
  }
  for (const value of candidates) {
    const match = String(value || "").match(/^(\d+)(?::\d+)?@lid$/);
    if (match) return "lid:" + match[1];
  }
  return null;
}
export function isAttendanceCandidate(text) {
  const value = withoutMentions(String(text || "")).trim();
  // Keep likely mistyped clock messages available for manual correction.
  // This only selects for review; the strict parser still controls application.
  return (
    /^(?:(?:clock|check)[ -]?)?(?:(?:in|out|ot|oout|outt|inn)(?=\b|\d)|our(?:\s+time\s*[:=-]?\s*\d|\s+\d))/i.test(value) ||
    /\b(?:in|out)\s*time\s*[:=-]?\s*\d{1,2}(?:\s*[.:]\s*\d{1,2})?\b/i.test(value)
  );
}
export function parseAttendanceMessage(text, timestamp, timeZone, config = {}) {
  text = withoutMentions(text);
  if (!/^(?:(?:clock|check)[ -]?)?(?:in|out)(?:\s*time)?\b/i.test(text.trim()))
    return null;
  const match = text
    .trim()
    .match(
      /^(?:(?:clock|check)[ -]?)?(in|out)(?:\s*time)?\s*[:=-]?\s*(.*?)\s*$/i,
    );
  const base = localMessageTime(timestamp, timeZone);
  if (!match) return { reason: "Unrecognized attendance message" };
  let date = base.date;
  let clockValue = match[2];
  const dated = clockValue.match(/^(.*?)\s+(\d{4}-\d{2}-\d{2})$/);
  if (dated) {
    clockValue = dated[1];
    date = dated[2];
    const parsedDate = new Date(date + "T00:00:00Z");
    const oldest = new Date(base.date + "T12:00:00Z");
    oldest.setUTCDate(oldest.getUTCDate() - 7);
    if (
      !clockValue ||
      Number.isNaN(parsedDate.valueOf()) ||
      parsedDate.toISOString().slice(0, 10) !== date ||
      date > base.date ||
      date < oldest.toISOString().slice(0, 10)
    )
      return { reason: "Dated time must be within the last seven days." };
  }
  // Normalize the complete clock value only; keep unrelated text for review.
  const explicit = clockValue
    .replace(/^(\d{1,2})(\s*(?:am|pm)?)$/i, "$1:00$2")
    .replace(/^(\d{1,2})\s*[.:]\s*(\d{2})(\s*(?:am|pm)?)$/i, "$1:$2$3");
  if (explicit && !/^\d{1,2}:\d{2}\s*(?:am|pm)?$/i.test(explicit))
    return {
      reason: "Use IN / OUT, or a time such as IN 10:50 or OUT 6:55.",
    };
  let time = explicit ? parseTime(explicit) : base.time;
  if (!time) return { reason: "Invalid time; review this message." };
  if (explicit && !/[ap]m$/i.test(explicit)) {
    const [hour, minute] = explicit.split(":").map(Number);
    if (hour >= 1 && hour <= 8) {
      const morning = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
      const evening = `${String(hour + 12).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
      const start = config.attendanceWindowStart ?? "09:00";
      const end = config.attendanceWindowEnd ?? "20:00";
      const morningInWindow = morning >= start && morning <= end;
      const eveningInWindow = evening >= start && evening <= end;
      if (
        config.attendanceWindowEnabled !== false &&
        morningInWindow !== eveningInWindow
      )
        time = morningInWindow ? morning : evening;
      else {
        const sentMinutes =
          Number(base.time.slice(0, 2)) * 60 + Number(base.time.slice(3));
        const morningDistance = Math.abs(sentMinutes - hour * 60 - minute);
        const eveningDistance = Math.abs(sentMinutes - (hour + 12) * 60 - minute);
        if (Math.min(morningDistance, eveningDistance) > 4 * 60)
          return { reason: "Ambiguous time; add AM/PM or use 24-hour time." };
        time = morningDistance < eveningDistance ? morning : evening;
      }
    }
  }
  return { action: match[1].toLowerCase(), date, time };
}
