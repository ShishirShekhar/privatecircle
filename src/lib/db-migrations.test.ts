import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const drizzleDir = path.resolve(process.cwd(), "drizzle");

describe("Drizzle migrations integrity", () => {
  it("has sequential journal entries with existing non-empty SQL files and valid snapshots", () => {
    const journalPath = path.join(drizzleDir, "meta", "_journal.json");
    expect(existsSync(journalPath)).toBe(true);
    const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
      entries: Array<{ idx: number; tag: string }>;
    };

    expect(journal.entries.length).toBeGreaterThanOrEqual(8);
    const seenTags = new Set<string>();
    for (let i = 0; i < journal.entries.length; i += 1) {
      const entry = journal.entries[i];
      expect(entry.idx).toBe(i);
      expect(seenTags.has(entry.tag)).toBe(false);
      seenTags.add(entry.tag);

      const sqlPath = path.join(drizzleDir, `${entry.tag}.sql`);
      expect(existsSync(sqlPath)).toBe(true);
      expect(readFileSync(sqlPath, "utf8").trim().length).toBeGreaterThan(0);

      const snapshotPath = path.join(drizzleDir, "meta", `${String(entry.idx).padStart(4, "0")}_snapshot.json`);
      expect(existsSync(snapshotPath)).toBe(true);
      expect(() => JSON.parse(readFileSync(snapshotPath, "utf8"))).not.toThrow();
    }
  });
});
