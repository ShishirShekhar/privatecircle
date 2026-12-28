import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("gateway network isolation invariants", () => {
  it("binds only loopback host ports in local compose.yaml and isolates synapse-db", () => {
    const compose = readFileSync(resolve("compose.yaml"), "utf8");
    const publishedPorts = Array.from(compose.matchAll(/^\s*-\s*"([^"]+:\d+:\d+)"/gm), (m) => m[1]);
    expect(publishedPorts.length).toBeGreaterThan(0);
    for (const mapping of publishedPorts) {
      expect(mapping.startsWith("127.0.0.1:")).toBe(true);
    }
    expect(compose).toContain("matrix_internal:\n    internal: true");
    expect(compose).toContain("app_internal:\n    internal: true");
  });

  it("removes host ports and isolates databases and Synapse strictly to internal networks in compose.isolated.yaml", () => {
    const isolated = readFileSync(resolve("compose.isolated.yaml"), "utf8");
    expect(isolated).toMatch(/app-db:\n\s+ports: !reset \[\]\n\s+networks: !override\n\s+- app_internal/);
    expect(isolated).toMatch(/synapse-db:\n\s+ports: !reset \[\]\n\s+networks: !override\n\s+- matrix_internal/);
    expect(isolated).toMatch(/synapse:\n\s+ports: !reset \[\]\n\s+networks: !override\n\s+- matrix_internal/);
    expect(isolated).toContain("SYNAPSE_INTERNAL_URL: http://synapse:8008");
  });

  it("keeps the Matrix gateway bound to loopback by default and rejects token query params and redirects", () => {
    const gatewaySource = readFileSync(resolve("services/gateway/src/index.ts"), "utf8");
    expect(gatewaySource).toContain('process.env.GATEWAY_HOST ?? "127.0.0.1"');
    expect(gatewaySource).toContain('searchParams.has("access_token")');
    expect(gatewaySource).toContain('redirect: "manual"');
  });
});
