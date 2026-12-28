# Demo video script (< 2 minutes, human voice)

Rules: under 2 minutes (judges need not watch beyond), shows the
project running in a browser, **the entrant explains it — no AI
voice**, public on YouTube, no third-party trademarks or copyrighted
music. English, or provide an English translation with the submission.

Target: ~1:45. Record the screen at 1080p, speak over it (or picture
-in-picture). Rehearse once; small mistakes are fine and human.

## Shot list + lines

**0:00–0:15 — The problem (TrustLens home page)**
> "On the open agentic web, websites load and run each other's agents.
> Before you consent to that, how do you know a site is trustworthy?
> I'm brush, and I built TrustLens to answer that."

**0:15–0:45 — Inspect a risky site (click "Sample: risky site")**
> "Paste an agent site URL — or try a sample. TrustLens reads the same
> public files a partner browser reads: the manifest and the network
> definition. This fictional site scores badly: it passes all private
> context downstream, leaks a bearer token in a public file, points at
> an agent that doesn't exist, and never marks its charge-card action
> as irreversible. Every finding comes with the exact fix."

**0:45–1:05 — Graph + healthy site (scroll graph, then healthy sample
or "Inspect TrustLens itself")**
> "Here's its agent graph — front agent, specialists, site actions,
> partner sites. And a healthy site scores a hundred. TrustLens
> inspects itself at a hundred too."

**1:05–1:35 — The agents explain (chat, key already saved)**
Ask: "What should I fix first?" (on the risky report if possible —
re-run risky sample first, then ask.)
> "TrustLens is itself an agentic website. Four agents run in my
> browser on my own key, grounded in the inspection through site
> actions — so the fix plan comes from the findings, not from
> guesswork. Irreversible actions, like deleting saved history, ask
> me first, showing the arguments." *(show the dialog, decline it)*

**1:35–1:50 — Close (hero / manifest tab)**
> "No server, no account, no tracking — static files and public JSON
> any agent site can load. TrustLens: check before you consent.
> Thanks for watching."

## Recording checklist

- [ ] Deployed URL in the browser (not localhost), key pre-saved,
      chat tested once before recording.
- [ ] Risky + healthy samples load instantly; report scrolled to top.
- [ ] No API key visible on screen at any point (settings panel
      collapsed or key field masked — it is a password field).
- [ ] Voice is brush's own; quiet room; phone mic is fine.
- [ ] Export ≤ 2:00, upload to YouTube as **public**, paste link into
      Devpost. Title suggestion: "TrustLens — trust inspection for the
      open agentic web (Open Agentic Web Challenge)".
