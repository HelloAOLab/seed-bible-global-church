import { signCredential } from "@agenticprimitives/verifiable-credentials";
import { h } from "preact";
import render from "preact-render-to-string";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { describe, expect, it, vi } from "vitest";
import { chapterReviewsMatch } from "@seed/scripture/ontologyReviews";
import {
  loadChapterInterpretations,
  type ChapterInterpretations,
  type InterpretedVerse,
} from "../../../apps/reader-web/src/extensions/interpretations";
import { OntologyReviews } from "../../../apps/reader-web/src/extensions/interpretations/InterpretationsPane";
import {
  SCRIPTURE_AGENT_SA,
  checkScriptureAttestation,
} from "../../../apps/reader-web/src/state/reading/scriptureCheck";
import type { TranslationVerification } from "@seed/scripture/verify";

const { testIssuer } = vi.hoisted(() => ({
  testIssuer: "0x1111111111111111111111111111111111111111" as const,
}));
vi.mock(
  import("../../../apps/reader-web/src/state/reading/scriptureCheck"),
  async (original) => ({
    ...(await original()),
    SCRIPTURE_AGENT_SA: testIssuer,
  })
);

// Same UTF-8 digest checked by the Python publisher test, with both current and historical receipt shapes.
const digest =
  "42908edeb3dee0eafef1dd6fc8f63061649ebf82db7ef53b25cbca7335c85983";
const reviewKey = "ontologyReviews/John.10.json";
const option = {
  questionId: "urn:q:1",
  question: "What does ἀκούω mean here?",
};
const verse: InterpretedVerse = {
  osis: "John.10.3",
  chapter: 10,
  verse: 3,
  usfm: "JHN",
  text: "The flock heard his voice.",
  status: null,
  interpretation: {
    questions: [],
    paths: [],
    sourceProposal: {
      textDigest:
        "0x7bf0b1d4d0c01ddb8fbe650255e9a549650592d84a2e4d15dbf2dacdf6d758a8",
      ontologyReviews: [
        {
          ...option,
          optionId: "urn:option:1",
          reading: "hear one's voice",
          verdict: "supported",
          reviewedBy: {
            model: "gpt-6.2-sol",
            effort: "medium",
            method: "greek-screen/sol/2",
            receiptSHA256: "a".repeat(64),
            batchSHA256: "b".repeat(64),
            optionId: "19.3",
          },
        },
        {
          ...option,
          optionId: "urn:option:2",
          reading: "obey",
          verdict: "plausible",
          reviewedBy: {
            model: "claude-fable-5-2",
            receiptSHA256: "c".repeat(64),
            batchSHA256: "d".repeat(64),
            optionId: "19.4",
          },
        },
      ],
    },
  },
};
const root = "0x" + "3".repeat(64);
async function signedDocument() {
  const delegate = privateKeyToAccount(generatePrivateKey());
  const attestation = await signCredential(
    {
      "@context": ["https://www.w3.org/ns/credentials/v2"],
      type: ["VerifiableCredential", "CorpusAttestation"],
      issuer: `eip155:1:${testIssuer}`,
      validFrom: "2025-01-01T00:00:00Z",
      credentialSubject: {
        id: "urn:test:review-release",
        translationId: "rbs-1",
        corpusRoot: root,
        receivedSha256: { [reviewKey]: digest },
      },
    },
    {
      issuerAddress: testIssuer,
      verifyingContract: testIssuer,
      chainId: 1,
      signDigest: (hash) => delegate.sign({ hash }),
    },
    {
      delegatingSigner: {
        delegateKey: delegate.address,
        delegatorIssuer: testIssuer,
        delegationLeaf: {},
      },
    }
  );
  return { translationId: "rbs-1", corpus: { root }, attestation };
}
async function open(v: InterpretedVerse, verification: unknown) {
  const data: ChapterInterpretations = {
    edition: "rbs-1",
    book: "JHN",
    chapter: 10,
    count: 1,
    verses: [v],
  };
  const fetchImpl = vi.fn(async (input: RequestInfo | URL) =>
    Response.json(
      String(input).includes("verification.json") ? verification : data
    )
  );
  const cache = { get: async () => undefined, set: async () => {} };
  const answer = await loadChapterInterpretations(
    "rbs-1",
    "JHN",
    10,
    cache,
    fetchImpl
  );
  return {
    html: render(h(OntologyReviews, { verse: answer!.verses[0]! })),
    fetchImpl,
  };
}
describe("the ordinary verse detail and its signed Greek screening receipts", () => {
  it("verifies the publisher’s bytes and displays the actual model, effort and verdict per option", async () => {
    expect(await chapterReviewsMatch([verse], "John.10", digest)).toBe(true);
    const document = await signedDocument();
    expect(
      (
        await checkScriptureAttestation(
          document as unknown as TranslationVerification,
          "rbs-1",
          root,
          testIssuer
        )
      ).ok
    ).toBe(true);
    expect(SCRIPTURE_AGENT_SA).toBe(testIssuer);
    const { html, fetchImpl } = await open(verse, document);
    for (const value of [
      option.question,
      "gpt-6.2-sol",
      "medium effort",
      "claude-fable-5-2",
      "Effort unrecorded",
      "plausible",
      "supported",
      "urn:option:2",
      "19.3",
      "a".repeat(64),
    ])
      expect(html).toContain(value);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it("withholds an identity if either the signed document or its reading or English was changed", async () => {
    const document = await signedDocument();
    const changed = structuredClone(verse);
    changed.ontologyReviewsVerified = true; // Untrusted transport cannot claim that the device checked it.
    changed.interpretation.sourceProposal!.ontologyReviews![0]!.reviewedBy.model =
      "unverified-model";
    for (const [suspect, proof] of [
      [changed, document],
      [{ ...verse, text: "Different English" }, document],
      [
        verse,
        {
          ...document,
          attestation: {
            ...document.attestation,
            credentialSubject: {
              ...document.attestation.credentialSubject,
              receivedSha256: { [reviewKey]: "1".repeat(64) },
            },
          },
        },
      ],
    ] as const) {
      const { html } = await open(suspect, proof);
      expect(html).toContain("could not verify");
      expect(html).not.toContain("unverified-model");
      expect(html).not.toContain("claude-fable-5-2");
    }
  });
  it("historical verses keep their original detail and make no receipt requests", async () => {
    const old = structuredClone(verse);
    delete old.interpretation.sourceProposal!.ontologyReviews;
    const { html, fetchImpl } = await open(old, null);
    expect(html).toBe("");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
