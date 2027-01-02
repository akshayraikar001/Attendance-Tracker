import test from "node:test";
import assert from "node:assert/strict";
import { createWhatsAppWorker } from "../src/services/whatsapp-worker.js";
import {
  dayBounds,
  isAttendanceCandidate,
  parseAttendanceMessage,
  senderIdentity,
} from "../src/utils/whatsapp-parser.js";
const at = Date.parse("2026-10-05T04:00:00Z") / 1000;
test("automatic WhatsApp recovery runs after each scan finishes", async () => {
  let finishScan;
  const order = [];
  const worker = createWhatsAppWorker({
    poll: () => {
      order.push("scan started");
      return new Promise((resolve) => { finishScan = resolve; });
    },
    recoverMissingOut: () => { order.push("recovery started"); },
  });
  const first = worker();
  await worker();
  assert.deepEqual(order, ["scan started"]);
  finishScan();
  await first;
  assert.deepEqual(order, ["scan started", "recovery started"]);
  const third = worker();
  finishScan();
  await third;
  assert.deepEqual(order.slice(-2), ["scan started", "recovery started"]);
});
test("WhatsApp IN/OUT uses selected timezone and explicit clock values", () => {
  assert.deepEqual(parseAttendanceMessage("IN", at, "Asia/Kolkata"), {
    action: "in",
    date: "2026-10-05",
    time: "09:30",
  });
  assert.equal(
    parseAttendanceMessage("Out 6:15 PM", at, "Asia/Kolkata").time,
    "18:15",
  );
  assert.equal(
    parseAttendanceMessage("In time: 09:30", at, "UTC").time,
    "09:30",
  );
  assert.equal(
    parseAttendanceMessage("clock out 12:00 AM", at, "UTC").time,
    "00:00",
  );
  assert.equal(
    parseAttendanceMessage("Check-in 12.00 PM", at, "UTC").time,
    "12:00",
  );
  assert.equal(
    parseAttendanceMessage("IN", at, "America/New_York").time,
    "00:00",
  );
});
test("A dated WhatsApp resend applies to the stated recent day", () => {
  const sent = Date.parse("2026-12-27T08:00:00Z") / 1000;
  assert.deepEqual(
    parseAttendanceMessage("OUT 18:30 2026-12-26", sent, "Asia/Kolkata"),
    { action: "out", date: "2026-12-26", time: "18:30" },
  );
  assert.ok(parseAttendanceMessage("OUT 18:30 2026-12-31", sent, "Asia/Kolkata").reason);
  assert.ok(parseAttendanceMessage("OUT 18:30 2026-12-01", sent, "Asia/Kolkata").reason);
  assert.ok(parseAttendanceMessage("OUT 18:30 2026-12-32", sent, "Asia/Kolkata").reason);
});
test("Unclear times are held for review and unrelated conversation is ignored", () => {
  for (const text of [
    "In 25:00",
    "In tomorrow",
    "IN 9:99 AM",
    "In 9:30 AM out 6 PM",
  ])
    assert.ok(parseAttendanceMessage(text, at, "UTC").reason, text);
  assert.equal(parseAttendanceMessage("Good morning", at, "UTC"), null);
  assert.equal(
    parseAttendanceMessage("Please check in later", at, "UTC"),
    null,
  );
  assert.equal(parseAttendanceMessage("Out 6:30", at, "UTC").time, "18:30");
});
test("Mistyped clock messages remain review candidates without being parsed as attendance", () => {
  for (const value of [
    "Our time 7:05",
    "ot 7:05",
    "outt time 6:30",
    "Clock our 7:00",
  ])
    assert.equal(isAttendanceCandidate(value), true, value);
  assert.equal(
    parseAttendanceMessage("Our time 7:05", at, "Asia/Kolkata"),
    null,
  );
  for (const value of [
    "Good morning",
    "Please check in later",
    "our meeting is at 7",
    "Our time 😂",
  ])
    assert.equal(isAttendanceCandidate(value), false, value);
});
test("Clock labels inside conversation are retained for review, not auto-applied", () => {
  const text = "Reached the site. In time 8:35; please confirm.";
  assert.equal(isAttendanceCandidate(text), true);
  assert.equal(parseAttendanceMessage(text, at, "Asia/Kolkata"), null);
});
test("Unambiguous times outside office hours and nearby early/late times are accepted", () => {
  const morning = Date.parse("2026-10-05T03:15:00Z") / 1000;
  const evening = Date.parse("2026-10-05T15:15:00Z") / 1000;
  assert.equal(parseAttendanceMessage("IN 8:40", morning, "Asia/Kolkata").time, "08:40");
  assert.equal(parseAttendanceMessage("OUT 8:40", evening, "Asia/Kolkata").time, "20:40");
  assert.equal(parseAttendanceMessage("OUT 21:25", evening, "Asia/Kolkata").time, "21:25");
  assert.equal(parseAttendanceMessage("IN 07:15 AM", morning, "Asia/Kolkata").time, "07:15");
});
test("Invalid minutes remain invalid before office-hour conversion for IN and OUT", () => {
  for (const action of ["In time", "out Time"])
    for (let hour = 1; hour <= 8; hour++)
      for (const minute of ["60", "99"])
        for (const suffix of ["", " AM", " PM"])
          for (const separator of [":", "."]) {
            const text = `${action} ${hour}${separator}${minute}${suffix}`;
            const result = parseAttendanceMessage(text, at, "Asia/Kolkata");
            assert.equal(
              result.reason,
              "Invalid time; review this message.",
              text,
            );
            assert.equal(result.time, undefined, text);
          }
});
test("Valid office-hour shorthand and explicit times keep their existing meaning", () => {
  for (const [text, time] of [
    ["In Time 10:50", "10:50"],
    ["In time 2:05", "14:05"],
    ["out Time 6:55", "18:55"],
    ["out time 7:59", "19:59"],
    ["Out time 8:00", "20:00"],
    ["IN 2.05", "14:05"],
    ["IN 09:00 AM", "09:00"],
    ["OUT 6:55 PM", "18:55"],
    ["OUT 18:55", "18:55"],
    ["OUT", "09:30"],
  ])
    assert.equal(
      parseAttendanceMessage(text, at, "Asia/Kolkata").time,
      time,
      text,
    );
});
test("Joined In/Out time labels accept case and spacing variations without matching unrelated words", () => {
  for (const [text, action, time] of [
    ["Intime 9.36", "in", "09:36"],
    ["  INTIME:9:36 AM  ", "in", "09:36"],
    ["inTime 2:05", "in", "14:05"],
    ["In   time 10:10", "in", "10:10"],
    ["Outtime 6.55", "out", "18:55"],
    ["OUTTIME:6:55 PM", "out", "18:55"],
    ["outTime = 19:00", "out", "19:00"],
    ["Out   time 7:15", "out", "19:15"],
    ["Clock-intime 09:36", "in", "09:36"],
    ["Check-outtime 6:55", "out", "18:55"],
  ])
    assert.deepEqual(
      parseAttendanceMessage(text, at, "Asia/Kolkata"),
      {
        action,
        date: "2026-10-05",
        time,
      },
      text,
    );
  for (const text of ["Intime 9:99", "Intime tomorrow"])
    assert.ok(parseAttendanceMessage(text, at, "Asia/Kolkata").reason, text);
  for (const text of [
    "Intimely response",
    "Incoming message",
    "Outside office",
    "Outtimekeeper",
    "Please send your Intime 9:36",
  ])
    assert.equal(parseAttendanceMessage(text, at, "Asia/Kolkata"), null, text);
});
test("IN and OUT accept spaced dots/colons and mixed case without weakening validation", () => {
  for (const [label, action] of [
    ["In time", "in"],
    ["iN TiMe", "in"],
    ["INTIME:", "in"],
    ["Out time", "out"],
    ["oUt TiMe", "out"],
    ["OUTTIME =", "out"],
  ]) {
    for (const separator of [".", ". ", " .", " . ", " : ", ".\t"]) {
      for (const [hour, minute, suffix, expected] of [
        ["9", "40", "", "09:40"],
        ["10", "25", "", "10:25"],
        ["6", "55", "", "18:55"],
        ["2", "05", "", "14:05"],
        ["09", "40", " aM", "09:40"],
        ["6", "55", "pM", "18:55"],
      ]) {
        const text = `  ${label}  ${hour}${separator}${minute}${suffix}  `;
        assert.deepEqual(
          parseAttendanceMessage(text, at, "Asia/Kolkata"),
          {
            action,
            date: "2026-10-05",
            time: expected,
          },
          text,
        );
      }
    }
    for (const clock of [
      "9. 60",
      "10 . 99",
      "25. 00",
      "9..40",
      "9.4",
      "9. 40 later",
      "9. 40 10.25",
    ]) {
      const result = parseAttendanceMessage(
        `${label} ${clock}`,
        at,
        "Asia/Kolkata",
      );
      assert.ok(result.reason, `${label} ${clock}`);
      assert.equal(result.time, undefined);
    }
  }
});
test("Phone identities normalize device suffixes; LIDs remain distinct", () => {
  assert.equal(
    senderIdentity({ sender: "919999999999:3@s.whatsapp.net" }),
    "phone:919999999999",
  );
  assert.equal(
    senderIdentity({ sender: "919999999999@c.us" }),
    "phone:919999999999",
  );
  assert.equal(
    senderIdentity({ sender: "123456@lid", senderPhone: "123456" }),
    "lid:123456",
  );
  assert.equal(senderIdentity({ sender: "123@g.us" }), null);
});

test("History participants recover missing senders without interpreting groups or LIDs as phones", () => {
  assert.equal(
    senderIdentity({
      sender: "123@g.us",
      participant: "919000000001@s.whatsapp.net",
    }),
    "phone:919000000001",
  );
  assert.equal(
    senderIdentity({ sender: "123@g.us", participant: "180281420083257@lid" }),
    "lid:180281420083257",
  );
  assert.equal(
    senderIdentity({
      key: { participant: "919000000001:3@s.whatsapp.net" },
      senderPhone: "9190000000013",
    }),
    "phone:919000000001",
  );
  assert.equal(
    senderIdentity({
      sender: "123:4@lid",
      participantAlt: "919000000001@s.whatsapp.net",
    }),
    "phone:919000000001",
  );
  assert.equal(senderIdentity({ sender: "123:4@lid" }), "lid:123");
  for (const sender of [
    "unresolved",
    "solved@lid",
    "123@g.us",
    "123@sXwhatsappYnet",
  ])
    assert.equal(senderIdentity({ sender, senderPhone: "919000000001" }), null);
});

test("hour-only IN/OUT and mentions retain office-time interpretation", () => {
  for (const [text, time] of [
    ["In time 10", "10:00"],
    ["OUT TIME 7", "19:00"],
    ["IN 9 am", "09:00"],
    ["OUT 8PM", "20:00"],
    ["@919999999999 In time 10 @all", "10:00"],
    ["@Bharat: out time 6", "18:00"],
  ])
    assert.equal(
      parseAttendanceMessage(text, at, "Asia/Kolkata").time,
      time,
      text,
    );
  for (const text of [
    "IN 25",
    "IN 9.4",
    "IN 10 people",
    "IN 10 or 11",
  ])
    assert.ok(parseAttendanceMessage(text, at, "UTC").reason, text);
});

test("mention display removes address tokens without changing email or ordinary words", async () => {
  const { withoutMentions } = await import("../../shared/message-text.js");
  assert.equal(
    withoutMentions("@919999999999 @Bharat Leave Friday and Saturday"),
    "Leave Friday and Saturday",
  );
  assert.equal(
    withoutMentions("Email staff@example.com about leave"),
    "Email staff@example.com about leave",
  );
  assert.equal(withoutMentions("@123456789012345@lid IN 10"), "IN 10");
});

test("WhatsApp calendar boundaries include entire yesterday across daylight saving changes", () => {
  for (const [date, hours] of [
    ["2026-03-08", 23],
    ["2026-11-01", 25],
  ]) {
    const [start, end] = dayBounds(date, "America/New_York");
    assert.equal(end - start, hours * 3600);
    assert.equal(
      parseAttendanceMessage("IN", start, "America/New_York").date,
      date,
    );
    assert.equal(
      parseAttendanceMessage("OUT", end - 1, "America/New_York").date,
      date,
    );
    assert.notEqual(
      parseAttendanceMessage("IN", end, "America/New_York").date,
      date,
    );
  }
});

test("WhatsApp time window guides ambiguous shorthand without rejecting 24-hour clocks", () => {
  const parse = (text, config) =>
    parseAttendanceMessage(text, at, "UTC", config);
  assert.equal(parse("OUT 20:01").time, "20:01");
  assert.equal(parse("OUT 20:00").time, "20:00");
  const config = {
    attendanceWindowStart: "00:30",
    attendanceWindowEnd: "22:00",
  };
  assert.equal(parse("OUT 21:30", config).time, "21:30");
  assert.equal(parse("IN 00:30", config).time, "00:30");
  assert.equal(parse("OUT 22:01", config).time, "22:01");
  assert.equal(parse("IN 00:29", config).time, "00:29");
  assert.equal(
    parse("OUT 23:00", { attendanceWindowEnabled: false }).time,
    "23:00",
  );
  assert.equal(parse("OUT 10:30 PM", config).time, "22:30");
  assert.equal(parse("OUT", config).time, parse("OUT").time);
});

test("WhatsApp settings validate and retain the time window", async () => {
  const { configSchema } = await import("../src/services/whatsapp.js");
  const base = { enabled: false, sessionId: "test", groupId: "" };
  assert.equal(configSchema.parse(base).attendanceWindowEnd, "20:00");
  assert.equal(
    configSchema.parse({ ...base, attendanceWindowEnd: "23:00" })
      .attendanceWindowEnd,
    "23:00",
  );
  assert.equal(
    configSchema.safeParse({ ...base, attendanceWindowEnd: "25:00" }).success,
    false,
  );
  assert.equal(
    configSchema.safeParse({
      ...base,
      attendanceWindowStart: "22:00",
      attendanceWindowEnd: "20:00",
    }).success,
    false,
  );
});
