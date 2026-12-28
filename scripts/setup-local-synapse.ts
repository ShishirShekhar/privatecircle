import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { patchLocalSynapseConfig } from "../src/lib/local-synapse-config";

const envPath = resolve(".env.local");
const dataPath = resolve(".local/synapse");
const configPath = resolve(dataPath, "homeserver.yaml");
const image = "matrixdotorg/synapse:v1.167.1";

function readLocalEnv(source: string) {
  return Object.fromEntries(source.split(/\r?\n/).flatMap((line) => {
    const value = line.trim();
    if (!value || value.startsWith("#")) return [];
    const separator = value.indexOf("=");
    if (separator < 1) return [];
    return [[value.slice(0, separator).trim(), value.slice(separator + 1)]];
  }));
}

function setEnvValue(lines: string[], key: string, value: string) {
  const index = lines.findIndex((line) => line.startsWith(`${key}=`));
  if (index >= 0) lines[index] = `${key}=${value}`;
  else lines.push(`${key}=${value}`);
}

function generateSecret() {
  return randomBytes(48).toString("base64url");
}

function main() {
  if (!existsSync(envPath)) throw new Error("Create .env.local from .env.example first.");
  const lines = readFileSync(envPath, "utf8").split(/\r?\n/);
  const values = readLocalEnv(lines.join("\n"));
  const settings = {
    serverName: values.SYNAPSE_SERVER_NAME || "localhost",
    registrationSecret: values.SYNAPSE_REGISTRATION_SHARED_SECRET,
    databasePassword: values.SYNAPSE_DB_PASSWORD,
    macaroonSecret: values.SYNAPSE_MACAROON_SECRET,
    formSecret: values.SYNAPSE_FORM_SECRET,
  };
  if (!settings.registrationSecret || settings.registrationSecret.startsWith("replace-with-")) {
    settings.registrationSecret = generateSecret();
    setEnvValue(lines, "SYNAPSE_REGISTRATION_SHARED_SECRET", settings.registrationSecret);
  }
  if (!settings.databasePassword || settings.databasePassword.startsWith("replace-with-")) {
    settings.databasePassword = generateSecret();
    setEnvValue(lines, "SYNAPSE_DB_PASSWORD", settings.databasePassword);
  }
  if (!settings.macaroonSecret || settings.macaroonSecret.startsWith("replace-with-")) {
    settings.macaroonSecret = generateSecret();
    setEnvValue(lines, "SYNAPSE_MACAROON_SECRET", settings.macaroonSecret);
  }
  if (!settings.formSecret || settings.formSecret.startsWith("replace-with-")) {
    settings.formSecret = generateSecret();
    setEnvValue(lines, "SYNAPSE_FORM_SECRET", settings.formSecret);
  }
  if (!values.SYNAPSE_SERVER_NAME) setEnvValue(lines, "SYNAPSE_SERVER_NAME", settings.serverName);
  writeFileSync(envPath, `${lines.filter((line, index, all) => line || index < all.length - 1).join("\n")}\n`, { mode: 0o600 });
  chmodSync(envPath, 0o600);

  mkdirSync(dataPath, { recursive: true, mode: 0o700 });
  chmodSync(dataPath, 0o700);
  if (!existsSync(configPath)) {
    execFileSync("docker", ["run", "--rm", "-e", `SYNAPSE_SERVER_NAME=${settings.serverName}`, "-e", "SYNAPSE_REPORT_STATS=no", "-v", `${dataPath}:/data`, image, "generate"], { stdio: "inherit" });
  }
  const source = readFileSync(configPath, "utf8");
  writeFileSync(configPath, patchLocalSynapseConfig(source, settings), { mode: 0o600 });
  chmodSync(configPath, 0o600);
  console.log("Local Synapse config is ready. PrivateCircle secrets were written to ignored .env.local.");
}

main();
