import { describe, expect, it } from "vitest";
import { redactionInput } from "../src/jobs/parse-resume";
import { parserInput } from "../src/services/resume-parser";

const input = (who: { name?: string | null; email?: string | null }, text: string) => {
  const { contact, source } = redactionInput(who, text);
  return parserInput(source, contact);
};
const resume = "Priya Raman\npriya@example.com\n\nSoftware Engineer at Acme. Priya Raman built the billing service.";

describe("parse job redaction input", () => {
  for (const name of ["", "   ", null]) {
    it(`redacts the resume's own name when user.name is ${JSON.stringify(name)}`, () => {
      expect(input({ name, email: "priya@example.com" }, resume)).not.toMatch(/Priya|Raman/);
    });
  }
  it("redacts both the profile name and the resume's different name", () => {
    expect(input({ name: "Pri R", email: "priya@example.com" }, resume + " Pri R mentored two interns.")).not.toMatch(/Priya|Raman|Pri R/);
  });
  it("redacts a real surname that contains a job word (Leadbetter, Cvetković)", () => {
    expect(input({ name: "" }, "Anna Leadbetter\nBuilt things. Anna Leadbetter shipped.")).not.toMatch(/Leadbetter/);
    expect(input({ name: "" }, "Ana Cvetković\nBuilt things. Ana Cvetković shipped.")).not.toMatch(/Cvetković/);
  });
  it("leaves a nameless resume unchanged", () => {
    expect(redactionInput({ name: "" }, "built things in 2020").contact.name).toBe("");
  });
  for (const first of ["Software Engineer", "Curriculum Vitae", "Senior Data Analyst", "Product Manager"]) {
    it(`keeps "${first}" in the parser input`, () => {
      const text = `${first}\nBuilt things.\n${first}, Acme, 2020-2023`;
      expect(input({ name: "" }, text)).toContain(`${first}, Acme`);
    });
  }
});
