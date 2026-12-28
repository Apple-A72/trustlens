# TrustLens — trust inspection for the open agentic web

TrustLens is an open agentic website that inspects other open agentic
websites. Paste a site or network URL and it reads the same public files a
partner browser reads — `agent-manifest.json`, `links.json`, and each
published network definition — then checks discovery and CORS, the agent
graph, private-context (`sly_data`) rules, grounded capabilities,
irreversible-action marking, peer policy, router metadata, and secret
leakage. It scores the site, draws its agent graph, and its own agents
explain what to fix first.

Built for the **Open Agentic Web Challenge** (Cognizant / Devpost,
deadline 2027-01-11 16:00 UTC = 2027-01-12 00:00 Asia/Shanghai).
See `docs/SPEC-NOTES.md` for the verified rules and `docs/SUBMISSION.md`
for the submission checklist.

## Why this idea

The open agentic web asks sites to load and run each other's agents.
That only works if a caller can tell, before consenting, whether a peer
is discoverable, grounded, private by default, and honest about
irreversible actions. Today that means reading raw JSON by hand.
TrustLens is the missing inspection layer: a conformance-and-trust
report any visitor, site owner, or partner agent can run in the browser,
plus a badge and exportable report owners can share. It is both an
agentic website and a community tool for everyone building one.

## What's here

```
site/                     the deployable static site (publish this folder)
  index.html              inspector UI + agent chat + BYOK settings
  app.js                  page logic; buttons and agents share handlers
  inspector.js            pure analysis engine (browser + Node, tested)
  samples.js              healthy / risky fictional sample sites
  site-actions.js         actions registered with the runtime, with effects
  runtime/
    trustlens-runtime.js  original browser runtime for the MVP profile
  agent-manifest.json     public index: network, router, peer policy, actions
  trustlens.network.json  published agent network (data only, JSON)
  links.json              peer-network link map (empty: closed policy)
  agent-mcp.json          discovery metadata (no MCP facade on static hosting)
  _headers                CORS headers for Cloudflare Pages / Netlify
tools/serve.mjs           local server with CORS on the agent files
tests/                    Node tests for the inspector and the runtime
docs/                     spec notes, submission checklist, video script
```

## The agent network

Four agents, published in `site/trustlens.network.json`:

- **trustlens_assistant** (front) — inspects sites the visitor names,
  reports findings worst-first, delegates.
- **privacy_auditor** — explains `sly_data`, peer consent, BYOK key
  handling, and what a partner can see.
- **remediation_coach** — turns findings into a prioritized fix plan
  with concrete manifest/network/hosting edits.
- **records_keeper** — manages saved inspection history; the only agent
  that can reach the irreversible delete action.

Site actions (declared in the manifest with effects):

| Action | Effect | What it does |
| --- | --- | --- |
| `get_inspection_state` | read | Current target, score, findings, saved count |
| `run_inspection` | write | Fetch + analyze a visitor-named site, update the page |
| `delete_saved_inspections` | irreversible | Delete local history; runtime asks first, showing arguments |

All `sly_data` rules are `false`: no private context passes between
agents or across sites. Peer policy is closed with no pre-approved
origins; a partner is contacted only when the visitor enters its URL
and agrees on a consent card naming the origin. The partner network
then runs in the visitor's browser on the visitor's key, with no site
actions and no private context.

## Runtime

`site/runtime/trustlens-runtime.js` is an original, dependency-free
implementation of the MVP profile's observable behavior: manifest +
network loading and validation (duplicate/missing agents, invalid front
agent, unresolved references are rejected before any model call),
JavaScript agent loop with delegation, OpenAI-compatible BYOK inference
(the key goes only to the selected router), effect-based confirmation
for irreversible actions, consent before peer contact, and bounded
execution (model steps, delegation depth, peer calls per message, time).

## Run it

```sh
node tools/serve.mjs 8080
# open http://127.0.0.1:8080/
```

Try the healthy/risky samples with no key. To chat with the agents, add
your own router key in **AI model settings** (default router:
`https://api.otari.ai/api/v1`, model `alibaba/qwen3.8-flash`; any
OpenAI-compatible browser-callable router works). Use a low-limit key.

## Test it

```sh
node --test "tests/*.test.mjs"
```

13 tests: inspector scoring on healthy/risky samples, TrustLens passing
its own inspection at 100, URL resolution, cross-origin fetch behavior,
runtime instruction carriage, grounded tool calls, irreversible-action
confirmation (declined = nothing runs), missing-key setup error, and
peer consent/isolation.

## Deploy it (free static hosting)

Publish the `site/` folder over HTTPS with
`Access-Control-Allow-Origin: *` on the agent files. Options and exact
steps are in `docs/SUBMISSION.md`. The `_headers` file covers
Cloudflare Pages and Netlify; GitHub Pages serves the header by default.

## Limits, honestly

- Static hosting only: no public MCP facade, no server-side anything.
  Other agent sites load and run the published network definition.
- `write` actions (run_inspection) run without a confirmation dialog,
  matching the reference behavior; the URL always comes from the
  visitor, and only public files are fetched, with no credentials.
- Cross-origin inspection depends on the target site sending CORS
  headers — which is itself one of the checks. When a site blocks
  reading, TrustLens says so instead of guessing.
- The chat needs a visitor-supplied key (BYOK). The inspector, samples,
  graph, and report work with no key at all.
