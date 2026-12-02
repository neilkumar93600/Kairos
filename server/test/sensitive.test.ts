import { describe, expect, it } from "vitest";
import { classifySensitive } from "../src/services/sensitive";

describe("classifySensitive", () => {
  const cases: [string, ReturnType<typeof classifySensitive>][] = [
    ["Will you now or in the future require sponsorship?", "sponsorship"],
    ["Are you legally authorized to work in the United States?", "work_authorization"],
    ["Desired salary", "salary"],
    ["Veteran status", "eeo"],
    ["Why this team?", null],
    ["Disability status", "eeo"],
    ["What is your gender?", "eeo"],
    ["Race / Ethnicity", "eeo"],
    ["Sexual orientation", "eeo"],
    ["Preferred pronouns", "eeo"],
    ["Are you Hispanic/Latino?", "eeo"],
    ["Do you need a visa to work here?", "sponsorship"],
    ["Expected salary", "salary"],
    ["Compensation expectations", "salary"],
    ["What is your desired pay?", "salary"],
    ["Describe a time you raised the bar", null],
    ["Tell us about a project you are proud of", null],
    ["What interests you about our mission?", null],
    // Review findings: these reached the model before.
    ["Are you a U.S. citizen or permanent resident?", "work_authorization"],
    ["Can you legally work in the United States?", "work_authorization"],
    ["Are you legally able to work in the US?", "work_authorization"],
    ["expected CTC?", "salary"],
    ["What pay are you looking for?", "salary"],
    ["Do you identify as LGBTQ+?", "eeo"],
    ["green card", "work_authorization"],
    ["Immigration status", "work_authorization"],
    ["Will you require green card sponsorship?", "sponsorship"],
    ["Monthly stipend expected", "salary"],
    ["Do you have experience with PayPal integrations?", null],
    // Appsec T-015.7 M1: visa-status, health and origin phrasings OPT and other users type reached the model before.
    ["Will these companies hire me on STEM OPT?", "work_authorization"],
    ["Can I work here on an EAD?", "work_authorization"],
    ["Do I need an H1-B for this?", "sponsorship"],
    ["Is my F-1 status a problem for Acme?", "work_authorization"],
    ["Are you currently on F-1 OPT?", "work_authorization"],
    ["Should I mention my green-card application?", "work_authorization"],
    ["Am I allowed to work in the US as an OPT student?", "work_authorization"],
    ["Should I disclose my ADHD?", "eeo"],
    ["Should I tell them I am pregnant?", "eeo"],
    ["What should I put for my sexuality?", "eeo"],
    ["Can Indians apply to this role?", "eeo"],
    ["Do you have a medical condition we should know about?", "eeo"],
    ["Why do you want to work on our options trading desk?", null],
    // WP-06 gateway spy: personal details reached the model before.
    ["Date of birth", "personal"],
    ["What is your age?", "personal"],
    ["Passport number", "personal"],
    ["Social Security Number", "personal"],
    ["Aadhaar number", "personal"],
    ["Marital status", "personal"],
    ["Religion", "personal"],
    ["Nationality", "personal"],
    ["Describe a project you managed on average budget", null],
  ];
  it.each(cases)("%s", (label, expected) => {
    expect(classifySensitive(label)).toBe(expected);
  });
});
