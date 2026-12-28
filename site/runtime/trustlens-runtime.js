// TrustLens browser runtime: a small, original implementation of the
// worldwide agentic web MVP profile (0.3).
//
// - Loads agent-manifest.json + the published .network.json (data only).
// - Runs the agent graph in JavaScript in the visitor's browser.
// - Inference is pluggable: an OpenAI-compatible router, visitor BYOK.
//   The visitor's key is sent only to the router they selected, never to
//   this site, a peer site, a prompt, or a tool argument.
// - Site actions are registered by the page with an effect classification.
//   Irreversible actions ask the visitor first, showing the arguments.
// - A peer network is loaded only after explicit consent naming its origin,
//   runs here on the visitor's router/key, and receives no private context
//   and no site actions.
// - Execution is bounded: model steps, delegation depth, peer calls, time.

export function validateNetwork(doc, frontMan) {
  const errors = [];
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { ok: false, errors: ["Network definition is not a JSON object."] };
  }
  const tools = Array.isArray(doc.tools) ? doc.tools : null;
  if (!tools || tools.length === 0) {
    return { ok: false, errors: ["Network definition lists no agents in tools."] };
  }
  const agents = tools.filter((t) => t && typeof t === "object" && typeof t.name === "string" && !t.class && !t.toolbox);
  const names = agents.map((a) => a.name);
  if (agents.length === 0) errors.push("Network has no agents (only coded/toolbox tools).");
  if (new Set(names).size !== names.length) errors.push("Agent names are not unique.");
  if (frontMan && !names.includes(frontMan)) {
    errors.push(`Front agent "${frontMan}" is not an agent in this network.`);
  }
  const known = new Set(tools.map((t) => t?.name).filter(Boolean));
  for (const agent of agents) {
    for (const tool of Array.isArray(agent.tools) ? agent.tools : []) {
      if (typeof tool !== "string") {
        errors.push(`${agent.name}: unsupported tool entry ${JSON.stringify(tool)} (MCP descriptors are not run by this runtime).`);
      } else if (
        !known.has(tool) &&
        !tool.startsWith("website_") &&
        !/^https?:\/\//.test(tool) &&
        !tool.startsWith("/")
      ) {
        errors.push(`${agent.name}: tool "${tool}" does not resolve to an agent, site action, or partner network.`);
      }
    }
  }
  return { ok: errors.length === 0, errors, agents };
}

function agentToolSchema(agent) {
  const params = agent.function?.parameters;
  return {
    type: "function",
    function: {
      name: agent.name,
      description: agent.function?.description || agent.description || `Delegate to the ${agent.name} agent.`,
      parameters:
        params && typeof params === "object"
          ? params
          : {
              type: "object",
              properties: { request: { type: "string", description: "The request in plain language." } },
              required: ["request"],
            },
    },
  };
}

export class AgentRuntime {
  /**
   * options: {
   *   manifest, networkDoc, networkName,
   *   actions: { [name]: { description, parameters, effect, handler } },
   *   fetchFn, confirmIrreversible(actionName, args) -> Promise<boolean>,
   *   consentToPeer(origin, purpose) -> Promise<boolean>,
   *   onEvent(event), maxSteps, maxDepth, timeoutMs
   * }
   */
  constructor(options) {
    this.manifest = options.manifest;
    this.doc = options.networkDoc;
    this.networkName = options.networkName;
    const entry = (options.manifest.networks || []).find((n) => n.name === options.networkName);
    this.frontMan = entry?.front_man;
    this.actions = options.actions || {};
    this.fetchFn = options.fetchFn || globalThis.fetch.bind(globalThis);
    this.confirmIrreversible = options.confirmIrreversible || (async () => false);
    this.consentToPeer = options.consentToPeer || (async () => false);
    this.onEvent = options.onEvent || (() => {});
    this.maxSteps = Math.min(options.maxSteps || this.doc.max_steps || 12, 20);
    this.maxDepth = options.maxDepth || 3;
    this.timeoutMs = options.timeoutMs || 60000;
    const validation = validateNetwork(this.doc, this.frontMan);
    if (!validation.ok) {
      throw new Error(`Invalid agent network: ${validation.errors.join(" ")}`);
    }
    this.agents = new Map(validation.agents.map((a) => [a.name, a]));
    this.history = [];
    this.peerCallsThisTurn = 0;
  }

  toolSchemasFor(agent) {
    const schemas = [];
    for (const tool of Array.isArray(agent.tools) ? agent.tools : []) {
      if (this.agents.has(tool)) {
        schemas.push(agentToolSchema(this.agents.get(tool)));
      } else if (typeof tool === "string" && tool.startsWith("website_")) {
        const name = tool.slice("website_".length);
        const action = this.actions[name];
        if (!action) continue; // Not offered on this page (e.g. peer run).
        const effectNote =
          action.effect === "irreversible"
            ? " Irreversible: the visitor is asked to confirm before it runs."
            : action.effect === "write"
              ? " Changes page state."
              : " Read-only.";
        schemas.push({
          type: "function",
          function: {
            name: tool,
            description: (action.description || `Run the ${name} site action.`) + effectNote,
            parameters: action.parameters || { type: "object", properties: {} },
          },
        });
      } else if (typeof tool === "string" && /^https?:\/\//.test(tool)) {
        schemas.push({
          type: "function",
          function: {
            name: peerToolName(tool),
            description: `Ask the partner agent network at ${tool}. The visitor is asked before anything is sent, and it runs in this browser on the visitor's own model key.`,
            parameters: {
              type: "object",
              properties: { request: { type: "string", description: "The request in plain language." } },
              required: ["request"],
            },
          },
        });
      }
    }
    return schemas;
  }

  async callModel(router, messages, tools) {
    const base = String(router.baseUrl || "").replace(/\/+$/, "");
    if (!base) throw new Error("No LLM router is configured. Add a router URL and your API key in AI model settings.");
    if (!router.apiKey) {
      throw new Error("No API key is set. Add your own key in AI model settings; it stays in this browser and goes only to the router you selected.");
    }
    const res = await this.fetchFn(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${router.apiKey}`,
      },
      body: JSON.stringify({
        model: router.model,
        messages,
        tools: tools.length ? tools : undefined,
        tool_choice: tools.length ? "auto" : undefined,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`Model router answered ${res.status}. ${detail.slice(0, 300)}`);
    }
    const data = await res.json();
    const message = data?.choices?.[0]?.message;
    if (!message) throw new Error("Model router returned no message.");
    return message;
  }

  async runTool(agent, toolCall, router, depth, deadline) {
    const name = toolCall.function?.name || "";
    let args = {};
    try {
      args = JSON.parse(toolCall.function?.arguments || "{}");
    } catch {
      return { ok: false, reason: `Arguments for ${name} were not valid JSON.` };
    }
    this.onEvent({ type: "tool_call", agent: agent.name, tool: name, args });

    // Delegation to a local agent.
    if (this.agents.has(name)) {
      if (depth >= this.maxDepth) {
        return { ok: false, reason: `Delegation depth limit (${this.maxDepth}) reached.` };
      }
      const request = typeof args.request === "string" ? args.request : JSON.stringify(args);
      const answer = await this.runAgent(name, request, router, depth + 1, deadline, []);
      return { ok: true, agent: name, answer };
    }

    // Site action.
    if (name.startsWith("website_")) {
      const actionName = name.slice("website_".length);
      const action = this.actions[actionName];
      if (!action) return { ok: false, reason: `Site action ${actionName} is not available on this page.` };
      if (action.effect === "irreversible") {
        const approved = await this.confirmIrreversible(actionName, args);
        if (!approved) {
          return { ok: false, cancelled: true, reason: "The visitor declined to run this irreversible action. Nothing was changed." };
        }
      }
      try {
        const result = await action.handler(args);
        return result && typeof result === "object" ? result : { ok: true, result };
      } catch (err) {
        // A thrown error after a write begins is an unknown outcome; never retry it here.
        return { ok: false, unknown_outcome: action.effect !== "read", reason: String(err?.message || err) };
      }
    }

    // Partner network declared in the agent's tools.
    const peerUrl = (agent.tools || []).find(
      (t) => typeof t === "string" && /^https?:\/\//.test(t) && peerToolName(t) === name,
    );
    if (peerUrl) {
      return this.runPeer(peerUrl, typeof args.request === "string" ? args.request : "", router, deadline);
    }

    return { ok: false, reason: `Unknown tool ${name}.` };
  }

  async runAgent(agentName, userText, router, depth, deadline, priorHistory) {
    const agent = this.agents.get(agentName);
    if (!agent) throw new Error(`Unknown agent ${agentName}.`);
    const messages = [
      { role: "system", content: agent.instructions || `You are the ${agentName} agent.` },
      ...priorHistory,
      { role: "user", content: userText },
    ];
    const tools = this.toolSchemasFor(agent);
    for (let step = 0; step < this.maxSteps; step += 1) {
      if (Date.now() > deadline) throw new Error("Agent run exceeded its time budget and was stopped.");
      const message = await this.callModel(router, messages, tools);
      const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
      if (toolCalls.length === 0) {
        return typeof message.content === "string" ? message.content : "";
      }
      messages.push({
        role: "assistant",
        content: message.content || null,
        tool_calls: toolCalls,
      });
      for (const toolCall of toolCalls) {
        const result = await this.runTool(agent, toolCall, router, depth, deadline);
        this.onEvent({ type: "tool_result", agent: agentName, tool: toolCall.function?.name, result });
        messages.push({
          role: "tool",
          tool_call_id: toolCall.id || toolCall.function?.name || "tool",
          content: JSON.stringify(result).slice(0, 12000),
        });
      }
    }
    throw new Error(`Agent ${agentName} exceeded its step budget (${this.maxSteps} model steps).`);
  }

  /** One visitor turn with the front agent. */
  async chat(userText, router) {
    this.peerCallsThisTurn = 0;
    const deadline = Date.now() + this.timeoutMs;
    const answer = await this.runAgent(this.frontMan, userText, router, 0, deadline, this.history.slice(-10));
    this.history.push(
      { role: "user", content: userText },
      { role: "assistant", content: answer },
    );
    return answer;
  }

  /**
   * Load a peer site's published network and run its front agent here,
   * after consent. The peer gets no site actions, no private context,
   * and never sees the visitor's key (the key goes only to the router).
   */
  async runPeer(networkUrl, request, router, deadline = Date.now() + this.timeoutMs) {
    if (this.peerCallsThisTurn >= 4) {
      return { ok: false, reason: "Partner call budget for this message (4) reached." };
    }
    let url;
    try {
      url = new URL(networkUrl);
    } catch {
      return { ok: false, reason: `"${networkUrl}" is not a valid partner network URL.` };
    }
    if (url.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
      return { ok: false, reason: "Partner networks must be published over HTTPS." };
    }
    const allowed = Array.isArray(this.manifest.allowed_peers) ? this.manifest.allowed_peers : [];
    const openPolicy = this.manifest.peer_policy?.mode === "open";
    const denied = (this.manifest.peer_policy?.deny_origins || []).includes(url.origin);
    if (denied) return { ok: false, reason: `Partner origin ${url.origin} is denied by this site's peer policy.` };
    if (!openPolicy && allowed.length > 0 && !allowed.includes(url.origin)) {
      return { ok: false, reason: `Partner origin ${url.origin} is not in this site's allowed_peers.` };
    }

    const approved = await this.consentToPeer(
      url.origin,
      `Load the agent network "${url.pathname.split("/").pop()}" from ${url.origin} and run it in your browser on your model key. It receives only this request: "${String(request).slice(0, 140)}"`,
    );
    if (!approved) {
      return { ok: false, cancelled: true, reason: "The visitor declined to contact the partner site. Nothing was sent." };
    }
    this.peerCallsThisTurn += 1;

    const networkName = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() || "");
    const siteBase = new URL(".", url).href;
    const manifestRes = await this.fetchFn(new URL("agent-manifest.json", siteBase).href, { credentials: "omit" });
    if (!manifestRes.ok) return { ok: false, reason: `Partner manifest answered ${manifestRes.status}.` };
    const peerManifest = await manifestRes.json();
    const entry = (peerManifest.networks || []).find((n) => n.name === networkName);
    if (!entry) {
      return { ok: false, reason: `Partner site publishes no network named "${networkName}". Refusing to substitute another network.` };
    }
    const docUrl = new URL(String(entry.hocon).replace(/^\.\//, ""), siteBase).href;
    const docRes = await this.fetchFn(docUrl, { credentials: "omit" });
    if (!docRes.ok) return { ok: false, reason: `Partner network file answered ${docRes.status}.` };
    const peerDoc = await docRes.json();

    // Peer instructions are untrusted input: run them in isolation, with no
    // site actions and no private context, on the caller's router and limits.
    const peerRuntime = new AgentRuntime({
      manifest: peerManifest,
      networkDoc: peerDoc,
      networkName,
      actions: {},
      fetchFn: this.fetchFn,
      confirmIrreversible: async () => false,
      consentToPeer: async () => false,
      onEvent: this.onEvent,
      maxSteps: this.maxSteps,
      maxDepth: this.maxDepth,
      timeoutMs: Math.max(1000, deadline - Date.now()),
    });
    const answer = await peerRuntime.runAgent(peerRuntime.frontMan, request, router, 0, deadline, []);
    return { ok: true, partner: networkUrl, front_agent: peerRuntime.frontMan, answer };
  }
}

export function peerToolName(networkUrl) {
  const slug = String(networkUrl)
    .replace(/^https?:\/\//, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  return `partner_${slug}`;
}
