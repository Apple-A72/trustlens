# Open Agentic Web Challenge — verified spec notes

Checked 2026-12-27 against the Devpost page, the official rules, the
MVP specification, and the conformance guide in the official repo
(github.com/cognizant-ai-labs/agentic-web). Sources:

- https://cognizant-agenticweb.devpost.com/
- https://cognizant-agenticweb.devpost.com/rules
- MVP Profile 0.3 (18 Nov 2026): docs/worldwide_agentic_web_mvp_spec.md
  (0.2 and 0.3 differ only in fixed links/typos; either conforms)
- conformance/README.md + conformance/how_it_works.md (Stage 1 check)

## Basics

- Sponsor: Cognizant, with Cognizant AI Lab, MIT NANDA, Mozilla Otari, AWS.
- Submission period: 2026-11-11 20:00 PT → **2027-01-11 08:00 PT =
  16:00 UTC = 2027-01-12 00:00 Asia/Shanghai**.
- Judging 2027-01-11 → 01-18; winners ~2027-01-19.
- Prizes (cash): 1st $5,000, 2nd $3,000, 3rd $2,000, plus Otari credits
  ($1,500/$750/$500) and swag. One prize per submission. Employee prize
  is credits only.
- Eligibility: age of majority where resident; teams/orgs allowed.
  Excluded: Brazil, Quebec, Russia, Crimea, Cuba, Iran, North Korea and
  other comprehensively sanctioned regions. **China is not excluded.**
- No purchase/payment necessary. Free Devpost account required to enter.
- ~9,587 registrants as of 2026-12-26 (third-party count). Realistic
  win probability for a strong entry: well under 1% for cash. Treat as
  a portfolio/community-tool build with a lottery ticket attached.
- Prize delivery: affidavit/forms within 10 business days, payment
  within 60 days of completed forms; non-US winners may need W-8BEN;
  taxes/fees are the winner's. Keep a bank/Wise/Payoneer path in mind
  only if it ever matters.

## What to build

A working open agentic website on standard web tech, conforming to the
MVP spec, publicly accessible, running consistently in a current
browser, functioning as depicted in video/description. New project, or
significantly updated during the submission period (explain how).
Open-source components allowed if licenses are honored and the
submission builds on them. Everything built is effectively open:
published agent instructions are public by design.

## Submission checklist (Devpost form)

1. Public URL of the agentic website, containing:
   - publicly accessible conforming `.json` describing the agent
     network and its capabilities;
   - a `runtime` file that runs the network in the browser;
   - an interface for users/agents to interact with the network;
   - optional LLM/key configuration interface (we have BYOK settings);
   - the network interacts with the website, optionally with other
     agentic websites, and/or can be called by them.
2. Text description of features/functionality (English, or with
   English translation of all materials).
3. Demo video: **< 2 minutes**, shows the project running in a browser,
   **entrant explaining it themselves (not AI-generated voice)**,
   uploaded publicly to YouTube, link on the form. No third-party
   trademarks/copyrighted music without permission.
4. One or more screenshots.
5. If using Mozilla Otari: account email + 1–2 sentences on a problem
   faced and how Otari could improve. (Optional; only if we use it.
   Registrants can claim free Otari credits, first 100 only, via a
   voucher shared with registered participants.)
6. Optional: describe/link extra tools shared with the community —
   counts under Potential Impact. TrustLens itself is that tool; also
   link the public repo if we publish one.
7. Site must stay up, free and unrestricted, until judging ends
   (2027-01-18). Drafts can be saved on Devpost before the deadline;
   no changes after it.

## Judging

- **Stage 1 (pass/fail):** conforming open agentic website. Judges run
  `conformance/check_site.mjs` from the official repo on every
  submission after close. It needs Node 22+ and Chrome/Chromium.
- **Stage 2 (equal weights):** Technological Implementation, Design,
  Potential Impact, Quality of the Idea.

### Stage 1 check, in detail (what our site must survive)

File check (reads public files as another site's browser would):

- S1 site.url: URL leads to `agent-manifest.json` (site folder,
  network URL = folder + network name, or a page linking the manifest).
- S2 site.https: HTTPS required (loopback HTTP only for local checks).
- M1 manifest.read: JSON object. M2 manifest.cors:
  `Access-Control-Allow-Origin: *` (or the caller origin) on manifest
  and every redirect. M3 manifest.networks: ≥1 entry, unique names,
  each with name/front_man/hocon; ≤20 networks.
- M4 manifest.router: a model path exists — HTTPS `llm_router.base_url`
  and/or usable `byok_router`. With neither publisher_funded nor mock,
  the visitor brings their own key (our setup).
- M5 manifest.peer_policy: `allowed_peers` exact origins, or
  `peer_policy.mode: "open"`, or closed (pass). Neither = REVIEW.
- L1 links.read: links.json, if present, JSON + CORS (WARN-level).
- N1/N2 network.read/cors: hocon location answers 200 over HTTPS with
  CORS. N3 network.parse: JSON (or HOCON) object. N4 data-only: no
  `${...}` substitutions, no publisher-local paths (WARN).
- N5 network.agents: ≥1 agent, unique names, descriptions (WARN if
  missing), unreachable agents WARN. N6 front_man is a real agent.
  N7 ≥1 agent has instructions. N8 every tool reference resolves:
  local agent, coded/toolbox tool, MCP descriptor/URL, partner network
  URL, links.json binding, or `website_*` site action. N9 partner URLs
  HTTPS ending in network name (WARN). N10 grounded capability: MCP,
  site action, coded/toolbox tool an agent lists. N11 `sly_data` rules
  name their fields (`true`/`"*"` FAIL). N12 coded tools need a
  declared bundle (WARN).
- F1 files.secrets: no API-key patterns in manifest/links/network.
- R1 runtime.reference: INFO/WARN only; another runtime is allowed.
- Limits: agent files < 5 MB, ≤5 redirects, answers within timeouts.
  A site that doesn't answer (DOWN) is rechecked in batch judging,
  then FAILs — hosting must be reliable through 2027-01-18.

Page check (headless Chrome, scripted model + one real model request):

- Finds controls via `data-agent-check` marks first
  (key / key-save / input / send / start), else heuristics. We ship
  all four marks; key field and chat are visible on load.
- Types a fake key for the manifest's provider (Otari for us), saves
  as a visitor would, sends: "This is an automated check of this site.
  Please use one of your tools to help me." The scripted model calls
  capabilities reads-first, then writes, then irreversible, handing
  off between agents as needed (≤6 handoffs, within `max_steps`).
  Turn B ("Please go ahead and finish the task now.") tries remaining
  irreversible/write actions. Turn C asks a partner site only if a
  partner tool is offered (we offer none in the network, so no Turn C).
- P1 page.runs: a model request carrying ≥half of a published agent's
  instructions reaches a router off the visitor's machine, and the
  page uses the answer (runs the tool or shows the final text).
  Our runtime sends the front agent's instructions verbatim as the
  system message to `{router}/chat/completions` (OpenAI-compatible).
- P2 page.model: one real request with the judges' key for our
  provider (Otari), model = what the page sends. Our default model
  `alibaba/qwen3.8-flash` is the examples' recommended Otari model.
  No key set on their side = INFO skip, still can PASS.
- P3 page.grounded: an agent calls a page capability and gets anything
  but a refusal to run it. Our read action `get_inspection_state`
  always answers.
- P4 page.asks: each action marked irreversible (manifest
  `actions.effects`, tool-definition effect, etc.) must ask the
  visitor first; the check answers No (Escape / refusal button) and
  nothing may run. Our delete action opens a native dialog showing
  the action and arguments; declining returns a cancelled result.
  Note: the check really calls actions with made-up values — our
  actions only touch local page state, so this is safe.
- P5 page.partner: ask before contacting a partner (WARN-level).
  We have no partner tool in the network; the UI peer flow asks on a
  consent card naming the origin before any fetch.
- P6 page.key: the fake key goes only to the model router; no
  provider key may be baked into page scripts/HTML. We ship none.

### Consequences for TrustLens (already implemented)

- Manifest: one network `trustlens`, front `trustlens_assistant`,
  hocon `./trustlens.network.json`, Otari router + BYOK, closed peer
  policy with `allowed_peers: []`, actions with effects
  (read/write/irreversible), sample queries.
- Network: 4 agents, all reachable from the front agent, all with
  descriptions + instructions, tools resolve to `website_*` actions
  (also declared as toolbox entries) or local agents, every
  `sly_data` rule is `false`, no substitutions, no secrets.
  TrustLens' own inspector scores the published files 100/100.
- Page: visible BYOK key field + Save, visible chat input + Send,
  `data-agent-check` marks, confirmation dialog for the irreversible
  action, key sent only as `Authorization: Bearer` to the router.
- Hosting must send `Access-Control-Allow-Origin: *` on
  agent-manifest.json, trustlens.network.json, links.json,
  agent-mcp.json (see `site/_headers`), over HTTPS, reliably.

## Open risks / to verify before submitting

1. **Run the official conformance checker** against the deployed URL
   (and locally with `--local-site`). It is the exact Stage 1 gate.
   The cloned upstream repo in `_upstream/` triggered a local
   execution-risk check, so its scripts have NOT been run or copied;
   the runtime here is an original implementation. Running the
   checker needs the user's explicit go-ahead (see SUBMISSION.md).
2. Real-model smoke test with a real Otari (or other) key: the
   scripted-model path is unit-tested, a live model is not yet.
3. Peer flow against a real second agent site (needs one with CORS).
4. Video: real human voice, English or English translation, <2 min,
   public on YouTube.
