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

describe("header block (blank profile name)", () => {
  const body = "Experience\nBuilt the billing service at Acme.";
  const cases: Record<string, [string, RegExp]> = {
    "RESUME heading": [`RESUME\nPriya Raman\npriya@example.com\n${body}`, /Priya|Raman/],
    "Name | Title": [`Priya Raman | Software Engineer\npriya@example.com\n${body}`, /Priya|Raman/],
    "Name, PhD": [`Priya Raman, PhD\npriya@example.com\n${body}`, /Priya|Raman/],
    "name and contact split only by spaces": [`Priya Raman  priya@example.com  +1 555 123 4567\n${body}`, /Priya|Raman/],
    "5-word name": [`Maria Del Carmen Lopez Ruiz\nmaria@example.com\n${body}`, /Maria|Carmen|Lopez|Ruiz/],
    "lowercase": [`priya raman\npriya@example.com\n${body}`, /priya raman/i],
    "name on contact line": [`Priya Raman | priya@example.com | +1 415 555 0134\n${body}`, /Priya|Raman/],
    "name repeated in body": [`RESUME\nPriya Raman, PhD\npriya@example.com\n${body} Priya Raman led it.`, /Priya|Raman/],
  };
  for (const [label, [text, leak]] of Object.entries(cases)) {
    it(`redacts the name: ${label}`, () => {
      expect(input({ name: "" }, text)).not.toMatch(leak);
    });
  }
  it("keeps a job-title line before the contact line, and the title in 'Name | Title'", () => {
    const out = input({ name: "" }, "Priya Raman\nSoftware Engineer\npriya@example.com\nWorked at Acme.");
    expect(out).toContain("Software Engineer");
    expect(out).not.toMatch(/Priya|Raman/);
    expect(input({ name: "" }, "Priya Raman | Software Engineer\npriya@example.com\nx")).toContain("Software Engineer");
  });
  it("hides a header city only in the header, the name everywhere", () => {
    const out = input({ name: "" }, "Priya Raman\nSan Francisco, CA\npriya@example.com\nBackend Engineer, Stripe, San Francisco, 2021. Priya Raman led it.");
    expect(out).not.toMatch(/Priya|Raman/);
    expect(out).toContain("Stripe, San Francisco, 2021");
  });
  it("leaves the text alone with no contact line in the first 5 lines, or with a profile name", () => {
    const t = "A B\nC D\nE F\nG H\nI J\nK L\npriya@example.com";
    expect(redactionInput({ name: "" }, t).source).toBe(t);
    expect(redactionInput({ name: "Xx Yy" }, "Xx Yy\nz@e.com").source).toBe("Xx Yy\nz@e.com");
  });
});

describe("more job words are never a name", () => {
  for (const w of ["Account Executive", "Registered Nurse", "Technical Writer", "Sales Representative", "Research Assistant", "Office Administrator", "Lab Technician", "Staff Accountant", "Operations Coordinator", "High School Teacher", "Technical Recruiter", "Compliance Officer"]) {
    it(`keeps "${w}" in the parser input`, () => {
      const text = `${w}\nBuilt things.\n${w}, Acme, 2020-2023`;
      expect(input({ name: "Pri R" }, text)).toContain(`${w}, Acme`);
      expect(input({ name: "" }, text)).toContain(`${w}, Acme`);
    });
  }
});
