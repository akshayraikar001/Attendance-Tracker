export function createWhatsAppWorker(whatsapp, reportError = console.error) {
  let running = false;
  return async function tick() {
    if (running) return;
    running = true;
    try {
      try {
        await whatsapp.poll({ automatic: true });
      } finally {
        // Recovery checks the scan's running flag. It must run afterward.
        await whatsapp.recoverMissingOut();
      }
    } catch (error) {
      reportError("WhatsApp worker:", error);
    } finally {
      running = false;
    }
  };
}
