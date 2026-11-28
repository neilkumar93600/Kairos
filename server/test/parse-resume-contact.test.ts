import { describe, expect, it } from "vitest";
import { redactionContact } from "../src/jobs/parse-resume";
import { parserInput } from "../src/services/resume-parser";

const resume = "Priya Raman\npriya@example.com\n\nSoftware Engineer at Acme. Priya Raman built the billing service.";

describe("parse job redaction contact", () => {
  for (const name of ["", "   ", null]) {
    it(`redacts the resume's own name when user.name is ${JSON.stringify(name)}`, () => {
      const out = parserInput(resume, redactionContact({ name, email: "priya@example.com" }, resume));
      expect(out).not.toMatch(/Priya|Raman/);
    });
  }
  it("prefers the profile name and leaves a nameless resume unchanged", () => {
    expect(redactionContact({ name: " Pri R " }, resume).name).toBe("Pri R");
    expect(redactionContact({ name: "" }, "built things in 2020").name).toBe("");
  });
});
