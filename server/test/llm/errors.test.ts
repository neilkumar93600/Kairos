import { describe, expect, it } from "vitest";
import { classifyError } from "../../src/llm/errors";

const sdk = (status: number, type: string, message: string) =>
  Object.assign(new Error(message), { status, error: { type } });

describe("classifyError", () => {
  it("reads an empty prepaid balance as billing, not a bad request", () => {
    expect(classifyError(sdk(400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API."))).toBe("billing");
  });

  it("keeps other 400s as invalid_request", () => {
    expect(classifyError(sdk(400, "invalid_request_error", "max_tokens: must be at most 8192"))).toBe("invalid_request");
  });
});
