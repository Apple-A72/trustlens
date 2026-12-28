# TrustLens — submission plan and checklist

Deadline: **2027-01-11 16:00 UTC / 2027-01-12 00:00 Asia/Shanghai**.
Aim to submit by 2027-01-10 to leave a buffer. Site must stay up until
judging ends (~2027-01-18).

## Status

- [x] Concept: TrustLens, trust/conformance inspector for agent sites
- [x] Prototype in `site/` (inspector, graph, report, samples, export)
- [x] Agent network published as JSON (4 agents, grounded site actions)
- [x] Original browser runtime (BYOK, delegation, consent, confirmation)
- [x] Tests: 13/13 (`node --test "tests/*.test.mjs"`)
- [x] TrustLens scores its own published files 100/100
- [ ] Public HTTPS deployment with CORS on agent files
- [ ] Official conformance check PASS on the deployed URL
- [ ] Live-model smoke test with a real key
- [ ] Screenshots (inspector report + graph + chat)
- [ ] <2 min demo video, human voice, public on YouTube
- [ ] Devpost account + registration + submission form
- [ ] (Optional) Otari account + feedback sentences, if we use Otari
- [ ] (Optional) Public source repo link as a community tool

## Decisions / approvals needed from brush

Nothing below has been done yet; each needs a yes first. No step costs
money on the recommended path.

1. **Devpost account** — free, required to register and submit.
   Register early: Otari credits (first 100 registrants) are shared
   with registered participants, and registration brings deadline mail.
2. **Public deployment** — pick one free static host for `site/`:
   - **Cloudflare Pages** (recommended): free, HTTPS, `_headers` file
     already in `site/` sets CORS. Needs a Cloudflare account.
   - **Netlify**: same `_headers` support, free tier. Needs account.
   - **GitHub Pages**: free, serves `Access-Control-Allow-Origin: *`
     by default; needs a GitHub account + public repo (also gives the
     community-tool repo link for Potential Impact).
   Any of these is fine; GitHub Pages doubles as the open-source repo.
3. **Running the official conformance checker** — the cloned upstream
   repo (`_upstream/`, gitignored) triggered a local execution-risk
   check, so its code has not been run or copied. With brush's
   explicit go-ahead, run `conformance/check_site.mjs` against the
   deployed URL (Node 22+ and Chrome are available/needed) — it is
   literally the Stage 1 gate judges use. Alternative: re-clone fresh
   at check time. Either way it only reads our public site.
4. **A real API key for one smoke test** — Otari (free credits if
   claimed in time) or any OpenAI-compatible key with a low limit,
   entered by brush in the page's settings panel, never in chat.
   The inspector works with no key; only the chat needs one.
5. **Demo video** — brush records screen + own voice (<2 min, English
   or with English translation), uploads publicly to YouTube.
   Script and shot list: `docs/VIDEO-SCRIPT.md`. Muse cannot do the
   voice part; AI voice is explicitly not allowed.
6. **Name/identity on Devpost** — real name vs handle; prize forms
   would need legal identity + possibly W-8BEN only if we win.

## Draft Devpost description (English)

**TrustLens — can you trust that agent site?**

The open agentic web asks websites to load and run each other's agents.
Before a visitor consents to that, someone should check: is this site
discoverable, grounded, private by default, and honest about
irreversible actions? Today that means reading raw JSON by hand.

TrustLens is an open agentic website that inspects other open agentic
websites. Paste a site or network URL and, entirely in your browser, it
reads the same public files a partner browser reads —
`agent-manifest.json`, `links.json`, and each published network
definition — and checks HTTPS and CORS, manifest completeness, router
and peer policy, unique and reachable agents, resolvable tool
references, grounded capabilities, named `sly_data` private-context
fields, marked irreversible actions, and secret leakage in public
files. You get a trust score, an agent graph, findings worst-first
with the exact fix for each, an exportable JSON report, and a badge
owners can share.

TrustLens is itself a conforming agentic website. Its published
network has four agents — a front assistant, a privacy auditor, a
remediation coach, and a records keeper — grounded in the live
inspection through site actions (`get_inspection_state`,
`run_inspection`, and an irreversible `delete_saved_inspections` the
runtime confirms before running). The network runs in the visitor's
browser on their own key (BYOK, Otari by default); the key goes only
to the router they selected. With consent on a card naming the origin,
TrustLens can also load a partner site's network and run its front
agent in the visitor's browser, with no site actions and no private
context — the composition the agentic web is built on, demonstrated
on the tool that audits it.

The runtime is an original, dependency-free implementation of the MVP
profile: validation before any model call, delegation, effect-based
confirmation, peer consent, and bounded execution. The inspector
engine and tests are open for the community; TrustLens scores its own
published files 100/100.

**Built with:** HTML, CSS, JavaScript (no framework, no server),
Neuro SAN-style network JSON, OpenAI-compatible BYOK inference.

## Screenshots to take (after deployment)

1. Hero + inspector with the risky sample report (score ring, FAILs).
2. Agent graph + findings with fixes.
3. Chat: agent explaining the top fix, tool call visible.
4. Consent/confirmation dialog (delete history or peer contact).
5. Healthy sample at 100 (or TrustLens inspecting itself).

## Timeline (suggested)

- Dec 28–30: brush approves host + Devpost; deploy; conformance check;
  fix anything it flags; live-key smoke test.
- Jan 2–6: polish pass (peer demo against a real site, copy, mobile),
  screenshots.
- Jan 7–9: record + upload video; fill Devpost draft; final check.
- Jan 10: submit. Jan 11 16:00 UTC: deadline. Keep site up to Jan 18.
