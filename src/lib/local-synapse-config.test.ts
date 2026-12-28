import { describe, expect, it } from "vitest";
import { patchLocalSynapseConfig } from "./local-synapse-config";

const generated = `server_name: "localhost"
listeners:
  - port: 8008
    resources:
      - compress: false
        names:
          - client
          - federation
    tls: false
    type: http
database:
  name: sqlite3
  args:
    database: /data/homeserver.db
log_config: "/data/localhost.log.config"
registration_shared_secret: "generated-secret"
macaroon_secret_key: "generated-macaroon"
form_secret: "generated-form"
report_stats: false
trusted_key_servers:
  - server_name: "matrix.org"
`;

describe("local Synapse configuration", () => {
  it("uses private Postgres, disables open registration and federation, and replaces generated secrets", () => {
    const result = patchLocalSynapseConfig(generated, {
      serverName: "localhost",
      registrationSecret: "registration-secret",
      databasePassword: "database-secret",
      macaroonSecret: "macaroon-secret",
      formSecret: "form-secret",
    });
    expect(result).toContain('registration_shared_secret: "registration-secret"');
    expect(result).toContain('password: "database-secret"');
    expect(result).toContain('macaroon_secret_key: "macaroon-secret"');
    expect(result).toContain('form_secret: "form-secret"');
    expect(result).toContain("name: psycopg2");
    expect(result).toContain("enable_registration: false");
    expect(result).toContain("federation_domain_whitelist: []");
    expect(result).toContain("trusted_key_servers: []");
    expect(result).toContain("rc_login:");
    expect(result).not.toContain("- federation");
    expect(result).not.toContain("generated-secret");
  });

  it("fails when the generated configuration lacks a database block", () => {
    expect(() => patchLocalSynapseConfig("server_name: localhost\n", {
      serverName: "localhost",
      registrationSecret: "registration-secret",
      databasePassword: "database-secret",
      macaroonSecret: "macaroon-secret",
      formSecret: "form-secret",
    })).toThrow("database block");
  });
});
