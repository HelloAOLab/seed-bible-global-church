import { expect, it, vi } from "vitest";
import app from "../../../apps/reader-a2a/src/index";
it("previews only authenticated transcript text over the private binding", async () => {
  const preview = vi.fn(async (request: Request) => {
    expect(request.headers.has("authorization")).toBe(false);
    expect(await request.json()).toEqual({ question: "Who is" });
    return Response.json({ greek: "τίς ἐστιν;" });
  });
  const env = {
    DEV_STUB_SESSIONS: "1",
    DEV_READERS: JSON.stringify({
      tester: { sa: "0x" + "ab".repeat(20), name: "Tester" },
    }),
    SCRIPTURE_PREVIEW: { fetch: preview },
  };
  const send = (token: string, question: string) =>
    app.request(
      "/scripture/ask/preview",
      {
        method: "POST",
        headers: { authorization: "Bearer " + token },
        body: JSON.stringify({ question, history: ["private"] }),
      },
      env as never
    );
  expect((await send("", "Who is")).status).toBe(401);
  expect((await send("dev:tester", "q".repeat(2001))).status).toBe(400);
  expect(await (await send("dev:tester", "Who is")).json()).toEqual({
    greek: "τίς ἐστιν;",
  });
  expect(preview).toHaveBeenCalledTimes(1);
});
