// /api/scripture-members — the Scripture agent's members' service, for a person whose estate's credentials it trusts:
//   POST /ask                       ask my agent (they decide at their Home)
//   GET  /?access=…                 what came of it
//   POST /compare {access, reference, editions?}
// Who the person is comes from their verified token, never from the page. What they may use is the Scripture agent's rule.
import { Hono, type Context } from "hono";
import { estateById } from "../../../../estate/faithnet";
import {
  askMembers,
  type MemberSkill,
  type MembersEnv,
} from "../clients/scripture-members";
import { bearerOf, personFromToken, type SessionEnv } from "../session";
import { WireRefusal } from "../wires";

type Env = SessionEnv & MembersEnv;
export const memberRoutes = new Hono<{ Bindings: Env }>();
const STATUS: Record<string, number> = {
  bad_request: 400,
  not_open: 403,
  app_not_known: 403,
  name_not_theirs: 403,
  not_found: 404,
  too_many: 429,
  agent_unreached: 502,
  not_read: 502,
  not_offered: 503,
};

async function forPerson(
  c: Context<{ Bindings: Env }>,
  skill: MemberSkill,
  args: Record<string, unknown>
): Promise<Response> {
  const no = (status: number, code: string, error: string) =>
    Response.json({ ok: false, code, error }, { status });
  const person = await personFromToken(c.env, bearerOf(c.req.raw));
  if (!person || person.via !== "home")
    return no(401, "signed_out", "Sign in with your Home first.");
  if (!estateById(person.estate)?.memberAccess)
    return no(
      403,
      "not_for_this_home",
      "The Scripture agent does not take credentials from your Home yet."
    );
  if (skill === "request-member-access") {
    if (!person.publicName)
      return no(
        409,
        "no_name",
        "Your Home did not say your name, which is how your agent is found. Choose a name at your Home, then sign in again."
      );
    args = { name: person.publicName };
  }
  try {
    const out = await askMembers(c.env, person, skill, args);
    return Response.json(out, {
      status: out["ok"] === true ? 200 : (STATUS[String(out["code"])] ?? 502),
      headers: { "cache-control": "private, no-store" },
    });
  } catch (e) {
    if (e instanceof WireRefusal) return no(e.status, "unreachable", e.message);
    throw e;
  }
}

memberRoutes.post("/api/scripture-members/ask", (c) =>
  forPerson(c, "request-member-access", {})
);
memberRoutes.get("/api/scripture-members", (c) =>
  forPerson(c, "member-access-status", { access: c.req.query("access") ?? "" })
);
memberRoutes.post("/api/scripture-members/compare", async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  return forPerson(c, "compare-editions", {
    access: b["access"],
    reference: b["reference"],
    ...(b["editions"] ? { editions: b["editions"] } : {}),
  });
});
