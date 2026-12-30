/**
 * Makes the keys and the config for a RoboMesh relay (NATS with JetStream).
 *
 *   node comms/relay/setup.mjs [folder] [url] [store]     default: comms/relay/local ws://localhost:9222 5GB
 *
 * store is the most disk the messages may take. Each room sets aside 64 MB, so 5GB is about 78 rooms at once.
 * Keep it below the size of the disk.
 *
 * nats.conf holds only public keys. relay.env holds the secret that signs passes: it goes to the
 * RoboMesh server and nowhere else. The other secrets are thrown away on purpose. To change
 * anything, run this again and restart both.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createAccount, createOperator, encodeAccount, encodeOperator } from "@nats-io/jwt";

const [folder = "comms/relay/local", url = "ws://localhost:9222", store = "5GB"] = process.argv.slice(2);
if (!/^\d+[MG]B$/.test(store)) {
  console.error("store must look like 2500MB or 5GB.");
  process.exit(1);
}
if (existsSync(join(folder, "relay.env"))) {
  console.error(`${folder} already has relay keys. Delete them first if you want new ones: every open room will close.`);
  process.exit(1);
}
const operator = createOperator(), system = createAccount(), account = createAccount(), signer = createAccount();
const operatorJwt = await encodeOperator("robomesh", operator, { system_account: system.getPublicKey() });
const systemJwt = await encodeAccount("system", system, {}, { signer: operator });
const accountJwt = await encodeAccount("rooms", account, {
  signing_keys: [signer.getPublicKey()],
  limits: { subs: -1, conn: -1, leaf: 0, imports: 0, exports: 0, data: -1, payload: 1_000_000, wildcards: false, mem_storage: 0, disk_storage: -1, streams: -1, consumer: 0 },
}, { signer: operator });

mkdirSync(folder, { recursive: true });
writeFileSync(join(folder, "nats.conf"), `# Made by comms/relay/setup.mjs. No secrets in here.
server_name: robomesh-relay
# Only WebSocket is offered, for browsers and robots alike. The host puts TLS in front of it.
listen: "127.0.0.1:4222"
# Health and counts, for the host's checks. Never publish this port.
http: "0.0.0.0:8222"
max_payload: 1000000
websocket { listen: "0.0.0.0:9222", no_tls: true, compression: false }
jetstream { store_dir: "/data", max_file_store: ${store} }
operator: ${operatorJwt}
system_account: ${system.getPublicKey()}
resolver: MEMORY
resolver_preload: {
  ${system.getPublicKey()}: ${systemJwt}
  ${account.getPublicKey()}: ${accountJwt}
}
`);
writeFileSync(join(folder, "relay.env"), `RELAY_URL=${url}
RELAY_ACCOUNT=${account.getPublicKey()}
RELAY_SIGNING_SEED=${new TextDecoder().decode(signer.getSeed())}
`, { mode: 0o600 });
console.log(`Wrote ${folder}/nats.conf for the relay, and ${folder}/relay.env for the RoboMesh server.`);
