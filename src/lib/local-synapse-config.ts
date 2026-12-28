export type LocalSynapseConfig = {
  serverName: string;
  registrationSecret: string;
  databasePassword: string;
  macaroonSecret: string;
  formSecret: string;
};

export function patchLocalSynapseConfig(source: string, settings: LocalSynapseConfig): string {
  if (!settings.serverName || !settings.registrationSecret || !settings.databasePassword || !settings.macaroonSecret || !settings.formSecret) {
    throw new Error("Local Synapse settings must not be empty.");
  }

  let config = source.replace(/^server_name:.*$/m, `server_name: ${JSON.stringify(settings.serverName)}`);
  if (config === source && !/^server_name:/m.test(source)) throw new Error("Generated Synapse config has no server_name setting.");

  const databaseBlock = [
    "database:",
    "  name: psycopg2",
    "  args:",
    "    user: synapse",
    `    password: ${JSON.stringify(settings.databasePassword)}`,
    "    database: synapse",
    "    host: synapse-db",
    "    port: 5432",
    "    cp_min: 5",
    "    cp_max: 10",
  ].join("\n") + "\n";
  if (/^database:\n[\s\S]*?(?=^log_config:)/m.test(config)) {
    config = config.replace(/^database:\n[\s\S]*?(?=^log_config:)/m, databaseBlock);
  } else {
    throw new Error("Generated Synapse config has no supported database block.");
  }

  config = config.replace(/^registration_shared_secret:.*$/m, `registration_shared_secret: ${JSON.stringify(settings.registrationSecret)}`);
  if (!/^registration_shared_secret:/m.test(config)) throw new Error("Generated Synapse config has no registration secret setting.");
  config = config.replace(/^macaroon_secret_key:.*$/m, `macaroon_secret_key: ${JSON.stringify(settings.macaroonSecret)}`);
  if (!/^macaroon_secret_key:/m.test(config)) throw new Error("Generated Synapse config has no macaroon secret setting.");
  config = config.replace(/^form_secret:.*$/m, `form_secret: ${JSON.stringify(settings.formSecret)}`);
  if (!/^form_secret:/m.test(config)) throw new Error("Generated Synapse config has no form secret setting.");
  if (/^enable_registration:/m.test(config)) config = config.replace(/^enable_registration:.*$/m, "enable_registration: false");
  else config = config.replace(/^(registration_shared_secret:.*)$/m, "$1\nenable_registration: false");
  if (/^federation_domain_whitelist:/m.test(config)) config = config.replace(/^federation_domain_whitelist:.*$/m, "federation_domain_whitelist: []");
  else config += "\nfederation_domain_whitelist: []\n";
  config = config.replace(/^([ \t]*- client\r?\n)[ \t]*- federation\r?\n/m, "$1");
  if (/^trusted_key_servers:/m.test(config)) config = config.replace(/^trusted_key_servers:\n(?:[ \t]+.*\n)*/m, "trusted_key_servers: []\n");

  if (!/^public_baseurl:/m.test(config)) config = config.replace(/^(server_name:.*)$/m, "$1\npublic_baseurl: \"http://localhost:8008/\"");

  // Local Synapse is loopback-only and /_matrix/client/v3/login is blocked at the gateway.
  // Backend device provisioning originates from one IP, so avoid Synapse's default 0.17/s login throttle.
  const rcLoginBlock = [
    "rc_login:",
    "  address:",
    "    per_second: 10",
    "    burst_count: 30",
    "  account:",
    "    per_second: 10",
    "    burst_count: 30",
    "  failed_attempts:",
    "    per_second: 10",
    "    burst_count: 30",
  ].join("\n") + "\n";
  if (/^rc_login:\n(?:[ \t]+.*\n)*/m.test(config)) {
    config = config.replace(/^rc_login:\n(?:[ \t]+.*\n)*/m, rcLoginBlock);
  } else {
    config += `\n${rcLoginBlock}`;
  }
  return config;
}
