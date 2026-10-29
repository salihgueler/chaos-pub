/** `npm run bootstrap`: create the resources and exit. */
import { createClients, installHint, resolveEmulator, EmulatorNotRunningError } from "./emulator.js";
import { bootstrap } from "./bootstrap.js";

try {
  const config = resolveEmulator();
  const resources = await bootstrap(createClients(config), (line) => process.stdout.write(`${line}\n`));
  process.stdout.write(`${resources.list.length} resources ready at ${config.endpoint}\n`);
} catch (e) {
  if (e instanceof EmulatorNotRunningError) {
    process.stderr.write(`${e.message}\n\n${installHint()}\n`);
    process.exit(2);
  }
  throw e;
}
