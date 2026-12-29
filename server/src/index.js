import { app, whatsapp } from "./app.js";
import { transaction, audit } from "./database/transactions.js";
import { createAutoClockOut } from "./services/auto-clockout.js";
import { createAutoAbsent } from "./services/auto-absence.js";
import { createWhatsAppWorker } from "./services/whatsapp-worker.js";
import { ensureConnector } from "./integrations/connector.js";
import { startLocalDatabaseMonitor } from "./services/local-database.js";
await startLocalDatabaseMonitor();
if (process.env.CHATERY_MANAGED_PATH)
  ensureConnector().catch((error) => console.error(error.message));
const whatsappTimer = setInterval(createWhatsAppWorker(whatsapp), 15000);
whatsappTimer.unref();
const autoClockOut = createAutoClockOut({ transaction, audit });
const runAutoClockOut = () =>
  autoClockOut().catch((error) =>
    console.error("Automatic Out time:", error.message),
  );
// Check once on startup for overdue entries, then once per minute.
runAutoClockOut();
const autoClockOutTimer = setInterval(runAutoClockOut, 60000);
autoClockOutTimer.unref();
const autoAbsent = createAutoAbsent({ transaction, audit });
const runAutoAbsent = () =>
  autoAbsent().catch((error) =>
    console.error("Automatic absence:", error.message),
  );
runAutoAbsent();
const autoAbsentTimer = setInterval(runAutoAbsent, 60000);
autoAbsentTimer.unref();
app.listen(process.env.PORT || 3001, "0.0.0.0", () =>
  console.log("Attendance API listening on port " + (process.env.PORT || 3001)),
);
