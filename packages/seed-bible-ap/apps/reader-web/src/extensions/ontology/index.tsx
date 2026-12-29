// THE ONTOLOGY EXPLORER — tap a verse, then Ontology: every ontology object the scripture agent holds at that verse, as a
// graph and as text, by box (T-box schema · C-box vocabularies · A-box individuals). For getting a feel for what the
// ontology holds and exploring it; it changes nothing and decides nothing about the text.
import { h } from "preact";
import type { ExtensionRegistration } from "../host";
import { OntologyPane, ontologyVerse } from "./OntologyPane";
import "./ontology.css";

const ontology: ExtensionRegistration = {
  id: "ontology",
  label: "Ontology",
  description:
    "Tap a verse: the ontology objects at that verse (its words, senses, people, concepts, scene, decisions and writings) and the schema behind them, as a graph and as text.",
  defaultEnabled: true,
  init: function* (ctx) {
    yield ctx.panes.register({
      id: "ontology",
      title: () => "Ontology",
      render: () => h(OntologyPane, { state: ctx.state }),
    });
    yield ctx.tools.registerVerseTool({
      id: "ontology",
      label: "Ontology",
      icon: "hub",
      priority: 10,
      onSelect: (v) => {
        ontologyVerse.value = {
          chapterRef: v.chapterRef,
          verse: Math.min(...v.verses),
        };
        ctx.panes.open("ontology");
      },
    });
  },
};

export default ontology;
