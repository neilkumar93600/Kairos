import { describe, expect, it, vi } from "vitest";
import { HttpError } from "../src/lib/errors";

vi.mock("../src/lib/flags", () => ({ getFlags: async () => ({ approvalsFrozen: false, loaded: true, pauseCloudApply: false, cloudApplierOpen: true, extensionOnly: new Set() }) }));

import { approveApplications } from "../src/services/submissions";

/** A transaction that answers the user lookup and records every other call: a refusal must make none. */
function fakeDb(name: string) {
  const calls: string[] = [];
  const tx = {
    select: () => ({ from: () => ({ where: async () => [{ name }] }) }),
    insert: () => (calls.push("insert"), {}),
    update: () => (calls.push("update"), {}),
    execute: async () => (calls.push("execute"), { rows: [] }),
  };
  return { db: { transaction: async (cb: (t: unknown) => unknown) => cb(tx) } as never, calls };
}

describe("approve needs a name (T-009.E4)", () => {
  for (const name of ["", "   ", "\t\n"]) {
    it(`refuses 422 name_required for ${JSON.stringify(name)} before any write or credit lock`, async () => {
      const { db, calls } = fakeDb(name);
      const err = await approveApplications(db, "u1", ["a1"], "extension").catch((e) => e);
      expect(err).toBeInstanceOf(HttpError);
      expect(err).toMatchObject({ status: 422, code: "name_required" });
      expect(calls).toEqual([]);
    });
  }
});
