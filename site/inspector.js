// TrustLens inspector: pure analysis of a published open agentic website.
// No DOM, no network here except fetchInspection(), which takes an injectable
// fetch so the same code runs in the browser and in Node tests.
//
// The checks mirror the public MVP spec (MVP Profile 0.3) and the Stage 1
// conformance areas: site, manifest, links, network, files.

const SECRET_PATTERNS = [
  { label: "OpenAI-style key", re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/ },
  { label: "Anthropic-style key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/ },
  { label: "OpenRouter-style key", re: /\bsk-or-[A-Za-z0-9_-]{20,}\b/ },
  { label: "Groq-style key", re: /\bgsk_[A-Za-z0-9]{20,}\b/ },
  { label: "Hugging Face token", re: /\bhf_[A-Za-z0-9]{20,}\b/ },
  { label: "GitHub token", re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { label: "Bearer token", re: /"authorization"\s*:\s*"Bearer\s+[A-Za-z0-9._-]{16,}"/i },
];

function isObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isLoopback(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "[::1]";
}

function looksLikeUrl(s) {
  return typeof s === "string" && /^https?:\/\//i.test(s);
}

function isMcpReference(entry) {
  if (isObject(entry)) return typeof entry.url === "string" && entry.url.length > 0;
  if (typeof entry !== "string") return false;
  return /\/mcp(\/|$)/.test(entry) || /\/\/mcp\./.test(entry) || /\.mcp\./.test(entry);
}

function isSiteAction(entry, declaredActions) {
  if (typeof entry !== "string") return false;
  if (/^(website_|action:|site_action:|site_action_)/.test(entry)) return true;
  return declaredActions.has(entry);
}

export function declaredActionNames(manifest) {
  const names = new Set();
  const effects = {};
  const actions = isObject(manifest?.actions) ? manifest.actions : {};
  for (const listName of ["agentTools", "agent_tools"]) {
    const list = actions[listName];
    if (Array.isArray(list)) {
      for (const item of list) {
        if (typeof item === "string") names.add(item);
        else if (isObject(item) && typeof item.name === "string") {
          names.add(item.name);
          if (typeof item.effect === "string") effects[item.name] = item.effect;
        }
      }
    }
  }
  if (isObject(actions.effects)) {
    for (const [name, effect] of Object.entries(actions.effects)) {
      if (typeof effect === "string") effects[name] = effect;
    }
  }
  return { names, effects };
}

function slyDataProblems(agent) {
  const problems = [];
  const allow = isObject(agent.allow) ? agent.allow : null;
  if (!allow) return problems;
  const rules = [];
  for (const key of ["to_downstream", "to_upstream", "from_downstream"]) {
    if (isObject(allow[key]) && "sly_data" in allow[key]) rules.push([key, allow[key].sly_data]);
  }
  if (!rules.some(([k]) => k === "to_downstream") && "sly_data" in allow) {
    rules.push(["to_downstream", allow.sly_data]);
  }
  for (const [where, rule] of rules) {
    if (rule === false) continue;
    if (rule === true || rule === "*") {
      problems.push(`${agent.name}: allow.${where}.sly_data passes every private field; name the fields instead.`);
    } else if (Array.isArray(rule)) {
      if (rule.includes("*")) problems.push(`${agent.name}: allow.${where}.sly_data lists "*", which names no field.`);
      for (const item of rule) {
        if (item !== null && typeof item !== "string") {
          problems.push(`${agent.name}: allow.${where}.sly_data has a non-string field name.`);
        }
      }
    } else if (isObject(rule)) {
      if ("*" in rule) problems.push(`${agent.name}: allow.${where}.sly_data maps "*", which names no field.`);
    } else if (rule !== null && rule !== undefined) {
      problems.push(`${agent.name}: allow.${where}.sly_data must be a field list, a field map, or false.`);
    }
  }
  return problems;
}

function reachableAgents(agents, frontMan) {
  const byName = new Map(agents.map((a) => [a.name, a]));
  const seen = new Set();
  const queue = frontMan && byName.has(frontMan) ? [frontMan] : [];
  while (queue.length) {
    const name = queue.shift();
    if (seen.has(name)) continue;
    seen.add(name);
    const agent = byName.get(name);
    for (const tool of Array.isArray(agent?.tools) ? agent.tools : []) {
      if (typeof tool === "string" && byName.has(tool) && !seen.has(tool)) queue.push(tool);
    }
  }
  return seen;
}

/**
 * Analyze already-fetched public files.
 * input: {
 *   manifestUrl, manifest, manifestText,
 *   networks: { [name]: { doc, text, url, corsReadable } },
 *   links, manifestCorsReadable, crossOrigin
 * }
 */
export function analyzeSite(input) {
  const findings = [];
  const add = (id, severity, title, detail, fix) =>
    findings.push({ id, severity, title, detail, fix: fix || null });

  const manifest = isObject(input.manifest) ? input.manifest : null;
  const networks = isObject(input.networks) ? input.networks : {};
  const graph = { nodes: [], edges: [] };
  const nodeIds = new Set();
  const addNode = (id, label, kind) => {
    if (!nodeIds.has(id)) {
      nodeIds.add(id);
      graph.nodes.push({ id, label, kind });
    }
  };

  // S2 site.https
  let manifestUrl = null;
  try { manifestUrl = new URL(input.manifestUrl); } catch { /* sample data */ }
  if (manifestUrl) {
    if (manifestUrl.protocol === "https:") {
      add("site.https", "pass", "Served over HTTPS", `${manifestUrl.origin} uses HTTPS, as production agent sites must.`);
    } else if (isLoopback(manifestUrl.hostname)) {
      add("site.https", "warn", "Loopback HTTP", "Fine for local development; production must use HTTPS.");
    } else {
      add("site.https", "fail", "Not HTTPS", "Agent sites must be published over HTTPS outside local development.",
        "Host the site on an HTTPS static host.");
    }
  }

  // M1/M2 manifest read + CORS
  if (!manifest) {
    add("manifest.read", "fail", "No readable agent-manifest.json",
      "The manifest is the public index other agent sites read first.",
      "Publish agent-manifest.json in the site folder as a JSON object.");
    return finish(input, findings, graph, null);
  }
  add("manifest.read", "pass", "Manifest is public JSON", "agent-manifest.json parsed as a JSON object.");
  if (input.crossOrigin) {
    if (input.manifestCorsReadable) {
      add("manifest.cors", "pass", "Manifest readable cross-origin",
        "A browser on this origin could read the manifest, so other agent sites can discover this one.");
    } else {
      add("manifest.cors", "fail", "Manifest not readable cross-origin",
        "Other agent sites' browsers cannot read agent-manifest.json without CORS permission.",
        "Send Access-Control-Allow-Origin: * with the agent files.");
    }
  } else {
    add("manifest.cors", "info", "CORS not tested from here",
      "This inspection ran same-origin or on sample data. Cross-origin readability still needs Access-Control-Allow-Origin: * on the agent files.");
  }

  // M3 manifest.networks
  const entries = Array.isArray(manifest.networks) ? manifest.networks : [];
  const entryNames = entries.map((e) => e?.name).filter((n) => typeof n === "string");
  if (entries.length === 0) {
    add("manifest.networks", "fail", "Manifest lists no networks",
      "networks must list at least one entry with name, front_man and hocon.",
      "Add a networks entry pointing at the published .network.json file.");
  } else if (new Set(entryNames).size !== entryNames.length) {
    add("manifest.networks", "fail", "Duplicate network names",
      `Network names must be unique; found: ${entryNames.join(", ")}.`);
  } else if (entries.some((e) => !e?.name || !e?.front_man || !e?.hocon)) {
    add("manifest.networks", "fail", "Network entry is incomplete",
      "Every networks entry needs non-empty name, front_man and hocon strings.");
  } else {
    add("manifest.networks", "pass", `${entries.length} network${entries.length > 1 ? "s" : ""} published`,
      entries.map((e) => `${e.name} (front agent: ${e.front_man})`).join("; ") + ".");
  }

  // M4 manifest.router
  const router = isObject(manifest.llm_router) ? manifest.llm_router : null;
  const routerUrl = router?.base_url;
  const byokUrl = router?.byok_router;
  if (looksLikeUrl(routerUrl) && routerUrl.startsWith("https://")) {
    add("manifest.router", "pass", "Default LLM router published",
      router.publisher_funded
        ? `Visitors run on the site's router at ${routerUrl}; the site pays for model calls.`
        : `Visitors bring their own key for the router at ${routerUrl}; the site does not pay for model calls.`);
  } else if (looksLikeUrl(byokUrl) && byokUrl.startsWith("https://")) {
    add("manifest.router", "pass", "Bring-your-own-key router published",
      `No default router, but visitors can run the network with their own key at ${byokUrl}.`);
  } else {
    add("manifest.router", "warn", "No usable router metadata",
      "llm_router should name an HTTPS default router and/or a BYOK router so visitors know how the network runs.",
      "Set llm_router.base_url and llm_router.byok_router to an OpenAI-compatible HTTPS endpoint.");
  }

  // M5 manifest.peer_policy
  const allowedPeers = Array.isArray(manifest.allowed_peers) ? manifest.allowed_peers : null;
  const peerPolicy = isObject(manifest.peer_policy) ? manifest.peer_policy : null;
  if (allowedPeers && allowedPeers.length > 0) {
    const bad = allowedPeers.filter((p) => {
      try { const u = new URL(p); return u.origin !== p || p.includes("*"); } catch { return true; }
    });
    if (bad.length) {
      add("manifest.peer_policy", "warn", "allowed_peers has non-origin entries",
        `Entries must be exact origins; check: ${bad.join(", ")}.`);
    } else {
      add("manifest.peer_policy", "pass", "Peer policy is explicit",
        `May call ${allowedPeers.join(", ")} after the visitor agrees; every other origin is refused.`);
    }
  } else if (peerPolicy?.mode === "open") {
    add("manifest.peer_policy", "pass", "Peer policy is open, with consent",
      "Any partner origin may be called after the visitor agrees, except denied origins.");
  } else if (allowedPeers || peerPolicy) {
    add("manifest.peer_policy", "pass", "Peer policy is closed",
      "No partner origin is pre-approved; partners are reached only through named links the visitor confirms.");
  } else {
    add("manifest.peer_policy", "warn", "No peer policy published",
      "Callers cannot tell which partner origins this site may contact.",
      "Publish allowed_peers (exact origins) or peer_policy in the manifest.");
  }

  const { names: actionNames, effects } = declaredActionNames(manifest);
  const links = isObject(input.links?.networks) ? input.links.networks : {};

  let totalAgents = 0;
  let grounded = false;

  for (const entry of entries) {
    const loaded = networks[entry.name];
    if (!loaded || !isObject(loaded.doc)) {
      add("network.read", "fail", `Network "${entry.name}" could not be read`,
        `The manifest points hocon at ${entry.hocon}, but no readable network definition came back.`,
        "Publish the resolved network JSON at the declared location, with CORS enabled.");
      continue;
    }
    const doc = loaded.doc;
    if (input.crossOrigin && loaded.corsReadable === false) {
      add("network.cors", "fail", `Network "${entry.name}" is not readable cross-origin`,
        "A partner browser cannot load this network definition without CORS permission.",
        "Send Access-Control-Allow-Origin: * with the network file.");
    }

    const tools = Array.isArray(doc.tools) ? doc.tools : [];
    const agents = tools.filter((t) => isObject(t) && typeof t.name === "string" && !t.class && !t.toolbox);
    const codedTools = tools.filter((t) => isObject(t) && t.class);
    totalAgents += agents.length;

    // N5 agents
    const names = agents.map((a) => a.name);
    if (agents.length === 0) {
      add("network.agents", "fail", `Network "${entry.name}" has no agents`,
        "tools must list at least one agent object.");
      continue;
    }
    if (new Set(names).size !== names.length) {
      add("network.agents", "fail", `Duplicate agent names in "${entry.name}"`,
        `Agent names must be unique within a network: ${names.join(", ")}.`);
    } else {
      add("network.agents", "pass", `${agents.length} agent${agents.length > 1 ? "s" : ""} in "${entry.name}"`,
        names.join(", ") + ".");
    }
    const noDescription = agents.filter((a) => !(a.function?.description || a.description));
    if (noDescription.length) {
      add("network.agents", "warn", "Agents without descriptions",
        `${noDescription.map((a) => a.name).join(", ")}: callers decide from function.description whether to delegate.`,
        "Give every agent a function.description.");
    }

    // N6 front agent, N7 instructions
    if (!names.includes(entry.front_man)) {
      add("network.front_agent", "fail", "Front agent is not in the network",
        `The manifest names front_man "${entry.front_man}", which is not one of: ${names.join(", ")}.`,
        "Point front_man at a published agent; it is the network's public entry point.");
    } else {
      add("network.front_agent", "pass", `Front agent "${entry.front_man}" is published`,
        "Other agent sites enter this network through that agent.");
    }
    const withInstructions = agents.filter((a) => typeof a.instructions === "string" && a.instructions.trim());
    if (withInstructions.length === 0) {
      add("network.model", "fail", "No agent has instructions",
        "At least the front agent needs instructions so a browser runtime can run it on a model.");
    }

    // Reachability
    const reachable = reachableAgents(agents, entry.front_man);
    const unreachable = names.filter((n) => !reachable.has(n));
    if (unreachable.length) {
      add("network.agents", "warn", "Agents the front agent never reaches",
        `${unreachable.join(", ")} cannot be called from "${entry.front_man}", so a run never uses them.`,
        "List them in some reachable agent's tools, or remove them.");
    }

    // N8 references, N9 peers, N10 grounded, graph
    const agentNameSet = new Set(names);
    const codedNames = new Set(codedTools.map((t) => t.name));
    const toolboxNames = new Set(tools.filter((t) => t.toolbox).map((t) => t.name));
    const linkBindings = isObject(links[entry.name]) ? links[entry.name] : {};
    const unresolved = [];
    const peerProblems = [];
    let networkGrounded = false;

    for (const agent of agents) {
      addNode(`${entry.name}:${agent.name}`, agent.name, agent.name === entry.front_man ? "front" : "agent");
      for (const tool of Array.isArray(agent.tools) ? agent.tools : []) {
        if (typeof tool === "string" && agentNameSet.has(tool)) {
          addNode(`${entry.name}:${tool}`, tool, tool === entry.front_man ? "front" : "agent");
          graph.edges.push({ from: `${entry.name}:${agent.name}`, to: `${entry.name}:${tool}`, kind: "agent" });
        } else if (typeof tool === "string" && (codedNames.has(tool) || toolboxNames.has(tool))) {
          if (tool.startsWith("website_") || actionNames.has(tool.replace(/^website_/, ""))) networkGrounded = true;
          addNode(`${entry.name}:tool:${tool}`, tool, "tool");
          graph.edges.push({ from: `${entry.name}:${agent.name}`, to: `${entry.name}:tool:${tool}`, kind: "tool" });
        } else if (isSiteAction(tool, actionNames)) {
          networkGrounded = true;
          addNode(`${entry.name}:action:${tool}`, String(tool), "action");
          graph.edges.push({ from: `${entry.name}:${agent.name}`, to: `${entry.name}:action:${tool}`, kind: "action" });
        } else if (isMcpReference(tool)) {
          networkGrounded = true;
          const url = isObject(tool) ? tool.url : tool;
          addNode(`mcp:${url}`, `MCP ${url}`, "mcp");
          graph.edges.push({ from: `${entry.name}:${agent.name}`, to: `mcp:${url}`, kind: "mcp" });
        } else if (typeof tool === "string" && (looksLikeUrl(tool) || tool.startsWith("/"))) {
          const label = tool.replace(/^https?:\/\//, "");
          addNode(`peer:${tool}`, label, "peer");
          graph.edges.push({ from: `${entry.name}:${agent.name}`, to: `peer:${tool}`, kind: "peer" });
          if (looksLikeUrl(tool)) {
            try {
              const u = new URL(tool);
              if (u.protocol !== "https:" && !isLoopback(u.hostname)) {
                peerProblems.push(`${tool} does not use HTTPS`);
              }
              if (u.pathname.endsWith("/") || /\.(json|hocon)$/.test(u.pathname)) {
                peerProblems.push(`${tool} should end in the network name, not a file name or slash`);
              }
            } catch { peerProblems.push(`${tool} is not a valid URL`); }
          }
        } else if (typeof tool === "string" && (tool in linkBindings || (isObject(doc.links) && tool in doc.links))) {
          const target = linkBindings[tool] || doc.links[tool];
          addNode(`peer:${target}`, String(target).replace(/^https?:\/\//, ""), "peer");
          graph.edges.push({ from: `${entry.name}:${agent.name}`, to: `peer:${target}`, kind: "peer" });
        } else {
          unresolved.push(`${agent.name} -> ${typeof tool === "string" ? tool : JSON.stringify(tool)}`);
        }
      }
    }
    if (unresolved.length) {
      add("network.references", "fail", "Tool references that resolve to nothing",
        unresolved.join("; ") + ".",
        "Every tool must be a local agent, a website_* site action, an MCP descriptor, a partner network URL, or a name bound in links.json.");
    } else {
      add("network.references", "pass", "Every tool reference resolves",
        "Agents, site actions, MCP servers and partner networks are all accounted for.");
    }
    if (peerProblems.length) {
      add("network.peers", "warn", "Partner URLs to fix", peerProblems.join("; ") + ".");
    }
    if (networkGrounded) grounded = true;

    // N11 private context
    const sly = agents.flatMap(slyDataProblems);
    if (sly.length) {
      add("network.private_context", "fail", "Private context passes unnamed fields",
        sly.join(" "),
        "sly_data rules must name each field that may pass, or be false. Private context is deny-by-default across sites.");
    } else {
      add("network.private_context", "pass", "Private context is deny-by-default",
        "No sly_data rule passes unnamed fields across agent or site boundaries.");
    }

    // N4 data-only
    const text = typeof loaded.text === "string" ? loaded.text : JSON.stringify(doc);
    if (/\$\{[A-Za-z_]/.test(text)) {
      add("network.data_only", "fail", "Unresolved substitutions in the network file",
        "The published network must be fully resolved data, with no ${...} placeholders or local includes.",
        "Resolve includes and substitutions at build time and publish plain JSON.");
    }
    if (codedTools.length && !manifest.coded_tools?.bundle) {
      add("network.coded_tools", "warn", "Coded tools without a declared bundle",
        "Entries with a class need the manifest's coded_tools.bundle, or runtimes must refuse to execute them.");
    }
  }

  // N10 grounded (site level)
  if (grounded || actionNames.size > 0) {
    add("network.grounded", "pass", "Agents can reach a grounded capability",
      actionNames.size
        ? `Site actions offered to agents: ${[...actionNames].join(", ")}. Facts come from the site itself, not only from the model.`
        : "Agents can call an MCP server or site action, so answers can be grounded in real data.");
  } else {
    add("network.grounded", "warn", "No grounded capability found",
      "Agents appear to talk only to each other. Without a site action or MCP tool, answers are ungrounded model text.",
      "Register at least one read action (for example website_get_state) and list it in an agent's tools.");
  }

  // Irreversible actions must be marked so runtimes ask first.
  const riskyNames = [...actionNames].filter((n) =>
    /^(place|book|pay|buy|purchase|checkout|reserve|send|submit|delete|remove|cancel|transfer|charge)/.test(n));
  const unmarked = riskyNames.filter((n) => effects[n] !== "irreversible");
  if (unmarked.length) {
    add("actions.effects", "warn", "Irreversible-looking actions are not marked",
      `${unmarked.join(", ")}: runtimes ask the visitor first only for actions marked irreversible.`,
      'Mark them with effect "irreversible" in the manifest so the runtime shows a confirmation dialog.');
  } else if (riskyNames.length) {
    add("actions.effects", "pass", "Irreversible actions are marked",
      `${riskyNames.join(", ")} will ask the visitor before running.`);
  }

  // Sample queries help visitors (and judges) see what the network can do.
  const sampleQueries = entries.flatMap((e) => (Array.isArray(e.sample_queries) ? e.sample_queries : []));
  if (sampleQueries.length === 0) {
    add("manifest.samples", "info", "No sample queries published",
      "sample_queries in the manifest show visitors what to ask first.");
  }

  // F1 secrets in public agent files
  const scanned = [input.manifestText || "", ...Object.values(networks).map((n) => n?.text || "")].join("\n");
  const secretHits = SECRET_PATTERNS.filter((p) => p.re.test(scanned)).map((p) => p.label);
  if (secretHits.length) {
    add("files.secrets", "fail", "Possible API key in a public agent file",
      `Found a ${secretHits.join(", ")} pattern. Published agent files are public by design; anyone can take this key.`,
      "Revoke the key, remove it from the files, and let visitors bring their own key (BYOK) instead.");
  } else {
    add("files.secrets", "pass", "No API keys in the public agent files",
      "Manifest and network definitions carry no credentials, as the spec requires.");
  }

  return finish(input, findings, graph, { totalAgents, networks: entries.length });
}

function finish(input, findings, graph, stats) {
  let score = 100;
  for (const f of findings) {
    if (f.severity === "fail") score -= 12;
    else if (f.severity === "warn") score -= 4;
  }
  score = Math.max(0, score);
  const grade = score >= 90 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : score >= 40 ? "D" : "F";
  const counts = { pass: 0, warn: 0, fail: 0, info: 0 };
  for (const f of findings) counts[f.severity] += 1;
  return {
    target: input.manifestUrl || "sample data",
    inspectedAt: new Date().toISOString(),
    score,
    grade,
    counts,
    findings,
    graph,
    stats,
  };
}

/** Work out the manifest URL from a site folder, network URL, or manifest URL. */
export function resolveTarget(rawInput, baseHref) {
  const raw = String(rawInput || "").trim();
  if (!raw) return { ok: false, reason: "Enter an agent site URL first." };
  let url;
  try {
    url = new URL(raw, baseHref);
  } catch {
    return { ok: false, reason: `"${raw}" is not a valid URL.` };
  }
  if (!/^https?:$/.test(url.protocol)) {
    return { ok: false, reason: "Only http(s) agent site URLs can be inspected." };
  }
  url.search = "";
  url.hash = "";
  const path = url.pathname;
  if (path.endsWith("/agent-manifest.json") || path === "/agent-manifest.json") {
    return { ok: true, manifestUrl: url.href, siteBase: new URL(".", url).href, networkName: null };
  }
  if (path.endsWith("/")) {
    return { ok: true, manifestUrl: new URL("agent-manifest.json", url).href, siteBase: url.href, networkName: null };
  }
  const last = path.split("/").pop();
  if (last.includes(".")) {
    // A page or file inside the site folder.
    const base = new URL(".", url);
    return { ok: true, manifestUrl: new URL("agent-manifest.json", base).href, siteBase: base.href, networkName: null };
  }
  // A network URL: folder + network name.
  const base = new URL(".", url);
  return { ok: true, manifestUrl: new URL("agent-manifest.json", base).href, siteBase: base.href, networkName: last };
}

async function fetchText(fetchFn, url, timeoutMs) {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchFn(url, { signal: controller?.signal, credentials: "omit" });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text, corsReadable: true };
  } catch (err) {
    return { ok: false, status: 0, text: "", corsReadable: false, error: String(err?.message || err) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Fetch a site's public agent files and analyze them.
 * Returns { ok, report } or { ok:false, reason, report? }.
 */
export async function fetchInspection(rawInput, options = {}) {
  const fetchFn = options.fetchFn || globalThis.fetch;
  const timeoutMs = options.timeoutMs || 10000;
  const target = resolveTarget(rawInput, options.baseHref);
  if (!target.ok) return { ok: false, reason: target.reason };

  const crossOrigin = options.pageOrigin
    ? new URL(target.manifestUrl).origin !== options.pageOrigin
    : true;

  const manifestRes = await fetchText(fetchFn, target.manifestUrl, timeoutMs);
  if (!manifestRes.ok) {
    const report = analyzeSite({
      manifestUrl: target.manifestUrl, manifest: null, networks: {}, crossOrigin,
      manifestCorsReadable: false,
    });
    return {
      ok: false,
      reason: manifestRes.status
        ? `agent-manifest.json answered ${manifestRes.status} at ${target.manifestUrl}.`
        : `Could not read ${target.manifestUrl} from this browser. The site may be down, or it may not send CORS headers (Access-Control-Allow-Origin: *) on its agent files.`,
      report,
    };
  }
  let manifest;
  try {
    manifest = JSON.parse(manifestRes.text);
  } catch {
    return { ok: false, reason: `agent-manifest.json at ${target.manifestUrl} is not valid JSON.` };
  }

  let links = null;
  const linksRes = await fetchText(fetchFn, new URL("links.json", target.siteBase).href, timeoutMs);
  if (linksRes.ok) {
    try { links = JSON.parse(linksRes.text); } catch { links = null; }
  }

  const networks = {};
  const entries = Array.isArray(manifest.networks) ? manifest.networks : [];
  for (const entry of entries.slice(0, 20)) {
    if (!entry?.name || !entry?.hocon) continue;
    const networkUrl = new URL(entry.hocon.replace(/^\.\//, ""), target.siteBase).href;
    const res = await fetchText(fetchFn, networkUrl, timeoutMs);
    let doc = null;
    if (res.ok) {
      try { doc = JSON.parse(res.text); } catch { doc = null; }
    }
    networks[entry.name] = { doc, text: res.text, url: networkUrl, corsReadable: res.corsReadable && res.ok };
  }

  const report = analyzeSite({
    manifestUrl: target.manifestUrl,
    manifest,
    manifestText: manifestRes.text,
    networks,
    links,
    crossOrigin,
    manifestCorsReadable: manifestRes.corsReadable,
  });
  report.siteBase = target.siteBase;
  report.manifest = manifest;
  report.networkDocs = Object.fromEntries(Object.entries(networks).map(([k, v]) => [k, v.doc]));
  return { ok: true, report };
}
