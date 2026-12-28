// Site actions TrustLens registers with its browser runtime.
// The page's own buttons and the agents call the same handlers, so what a
// visitor sees is exactly what an agent can do. Effects are declared in
// agent-manifest.json (actions.effects) and repeated here for the runtime:
// read = no state change, write = page state changes,
// irreversible = the runtime asks the visitor first, showing the arguments.

export function createActions(page) {
  return {
    get_inspection_state: {
      effect: "read",
      description:
        "Read the current TrustLens inspection: target site, trust score, grade, finding counts, the findings themselves (worst first), and how many inspections are saved in this browser.",
      parameters: { type: "object", properties: {} },
      handler: async () => page.getInspectionState(),
    },
    run_inspection: {
      effect: "write",
      description:
        "Inspect a published open agentic website by URL: fetch its public agent-manifest.json and network definition from the visitor's browser, analyze them, update the page, and return the score and findings. Only call this with a URL the visitor provided.",
      parameters: {
        type: "object",
        properties: {
          url: {
            type: "string",
            description: "The agent site URL, network URL, or agent-manifest.json URL to inspect.",
          },
        },
        required: ["url"],
      },
      handler: async ({ url }) => page.runInspection(url),
    },
    delete_saved_inspections: {
      effect: "irreversible",
      description:
        "Irreversibly delete every saved TrustLens inspection from this browser's local storage. The visitor is asked to confirm before it runs.",
      parameters: { type: "object", properties: {} },
      handler: async () => page.deleteSavedInspections(),
    },
  };
}
