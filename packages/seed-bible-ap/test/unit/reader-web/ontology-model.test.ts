// The ontology explorer's model, on a real dossier (Matthew 1:1 as the scripture agent served it on 2026-11-12) and the
// generated terms: every object lands in its box, the T-box behind it is drawn, and an undeclared term stays visible.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildGraph,
  expandCard,
  kbCuries,
  type Dossier,
  type Terms,
} from "../../../apps/reader-web/src/extensions/ontology/model";
import { osisOf } from "../../../apps/reader-web/src/extensions/ontology/data";

const root = join(__dirname, "../../..");
const dossier = JSON.parse(
  readFileSync(
    join(root, "test/fixtures/ontology/Matt.1.1.dossier.json"),
    "utf8"
  )
) as Dossier;
const terms = JSON.parse(
  readFileSync(join(root, "apps/reader-web/public/ontology/terms.json"), "utf8")
) as Terms;

describe("the verse as ontology", () => {
  const g = buildGraph(dossier, terms);
  const node = (id: string) => g.nodes.find((n) => n.id === id);

  it("puts the verse at the centre and each object in its box", () => {
    expect(g.center).toBe("verse:Matt.1.1");
    expect(node("verse:Matt.1.1")).toMatchObject({
      box: "A",
      classes: ["scr:Verse"],
    });
    expect(node("tokens:Matt.1.1#1")).toMatchObject({
      box: "A",
      group: "words",
    });
    expect(node("tokens:Matt.1.1#1")!.label.normalize("NFC")).toBe(
      "Βίβλος".normalize("NFC")
    );
    expect(node("skb:concept-messiah")).toMatchObject({
      box: "C",
      group: "concepts",
      declared: true,
    });
    expect(node("scr:naturalgender-male")).toMatchObject({
      box: "C",
      label: "Male",
      declared: true,
    });
    expect(
      g.nodes.filter((n) => n.group === "senses").every((n) => n.box === "C")
    ).toBe(true);
    expect(
      g.nodes
        .filter((n) => n.group === "senses")
        .every((n) => n.declared !== false)
    ).toBe(true);
    expect(node("skb:person-Jesus_Isa.7.14-Rev")).toMatchObject({
      box: "A",
      group: "people",
    });
  });

  it("draws the T-box behind the objects: their classes, the properties' domains and ranges", () => {
    expect(node("T:scr:Verse")).toMatchObject({
      box: "T",
      declared: true,
      label: "Verse",
    });
    expect(g.edges).toContainEqual(
      expect.objectContaining({
        from: "verse:Matt.1.1",
        to: "T:scr:Verse",
        prop: "rdf:type",
      })
    );
    expect(node("T:scr:refersTo")).toMatchObject({ box: "T", declared: true });
    expect(g.edges).toContainEqual(
      expect.objectContaining({
        from: "T:scr:refersTo",
        to: "T:scr:ParticipantReference",
        prop: "rdfs:domain",
      })
    );
  });

  it("never counts RDF's own vocabulary as undeclared", () => {
    expect(
      g.edges
        .filter((e) => e.prop === "rdf:type")
        .every((e) => e.declared !== false)
    ).toBe(true);
  });
  it("marks a gender or number value the record packs with a referent under scr:refersTo", () => {
    const e = g.edges.find(
      (x) => x.to === "scr:naturalgender-male" && x.prop === "scr:refersTo"
    );
    expect(e?.status).toMatch(/packed with the referent/);
  });
  it("keeps a term the data uses but no T-box declares, marked undeclared", () => {
    const hasSense = g.edges.find((e) => e.prop === "scr:hasSense");
    expect(hasSense?.declared).toBe(false);
    expect(node("T:scr:hasSense")).toMatchObject({ box: "T", declared: false });
  });

  it("names the knowledge-base entities to fetch, and expands one card into its own links", () => {
    expect(kbCuries(dossier)).toEqual(
      expect.arrayContaining([
        "skb:person-Jesus_Isa.7.14-Rev",
        "skb:person-David_Rut.4.17-Rev",
      ])
    );
    const card = {
      iri: "x",
      type: ["at:Person"],
      label: "Jesus",
      links: { "scr:hasParent": ["skb:person-Mary_Mat.1.16-Act"] },
    };
    const more = expandCard(g, "skb:person-Jesus_Isa.7.14-Rev", card, {});
    expect(more.edges).toContainEqual({
      from: "skb:person-Jesus_Isa.7.14-Rev",
      to: "skb:person-Mary_Mat.1.16-Act",
      prop: "scr:hasParent",
      box: "A",
    });
  });

  it("counts what it does not draw instead of dropping it", () => {
    expect(Object.keys(g.notDrawn).sort()).toEqual([
      "register-entry",
      "window",
    ]);
  });

  it("names a verse in OSIS from the reader's chapter reference", () => {
    expect(osisOf("MAT.1", 1)).toBe("Matt.1.1");
    expect(osisOf("1CO.13", 4)).toBe("1Cor.13.4");
    expect(osisOf("XYZ.1", 1)).toBeNull();
  });
});
