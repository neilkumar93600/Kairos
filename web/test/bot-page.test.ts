import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import BotPage from "../app/(public)/bot/page";
import { BOT_CONTACT_EMAIL, BOT_USER_AGENT } from "../lib/site";

describe("/bot page", () => {
  const html = renderToStaticMarkup(createElement(BotPage));
  it("shows the User-Agent and the no-AI-training line", () => {
    expect(html).toContain(BOT_USER_AGENT);
    expect(html).toContain("not used to train AI models");
    expect(html).toContain("one request per second per job site");
  });
  it("shows the takedown mailbox", () => {
    expect(html).toContain(`mailto:${BOT_CONTACT_EMAIL}`);
  });
});
