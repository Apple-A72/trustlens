import { analyzeSite, fetchInspection } from "./inspector.js";
import { AgentRuntime } from "./runtime/trustlens-runtime.js";
import { createActions } from "./site-actions.js";
import { HEALTHY_SAMPLE, RISKY_SAMPLE } from "./samples.js";

const $ = (id) => document.getElementById(id);
const HISTORY_KEY = "trustlens.history.v1";
const SETTINGS_KEY = "trustlens.byok.v1";

const state = {
  report: null,
  runtime: null,
  manifest: null,
};

function loadHistory() {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveHistoryEntry(report) {
  const history = loadHistory();
  history.unshift({
    target: report.target,
    score: report.score,
    grade: report.grade,
    counts: report.counts,
    inspectedAt: report.inspectedAt,
  });
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 20)));
  renderHistory();
}

function renderHistory() {
  const history = loadHistory();
  $("history-wrap").hidden = history.length === 0;
  $("history").innerHTML = history
    .map(
      (h) =>
        `<li><strong>${h.score} (${escapeHtml(h.grade)})</strong> ${escapeHtml(h.target)} ` +
        `<span class="muted">${escapeHtml(new Date(h.inspectedAt).toLocaleString())} · ` +
        `${h.counts.fail} fail · ${h.counts.warn} warn · ${h.counts.pass} pass</span></li>`,
    )
    .join("");
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

const SEVERITY_ORDER = { fail: 0, warn: 1, info: 2, pass: 3 };

function renderReport(report) {
  state.report = report;
  $("report").hidden = false;
  $("score-value").textContent = report.score;
  $("score-grade").textContent = `grade ${report.grade}`;
  $("score-ring").style.setProperty("--score", report.score);
  $("score-ring").dataset.grade = report.grade;
  $("report-target").textContent = report.target;
  $("report-summary").textContent =
    `${report.counts.fail} fail · ${report.counts.warn} warn · ${report.counts.info} info · ${report.counts.pass} pass` +
    (report.stats ? ` · ${report.stats.networks} network(s), ${report.stats.totalAgents} agent(s)` : "") +
    ` · inspected ${new Date(report.inspectedAt).toLocaleString()}`;
  const sorted = [...report.findings].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
  );
  $("findings").innerHTML = sorted
    .map(
      (f) => `<li class="finding ${f.severity}">
        <span class="badge">${f.severity.toUpperCase()}</span>
        <div><strong>${escapeHtml(f.title)}</strong> <code>${escapeHtml(f.id)}</code>
        <p>${escapeHtml(f.detail)}</p>
        ${f.fix ? `<p class="fix">Fix: ${escapeHtml(f.fix)}</p>` : ""}</div>
      </li>`,
    )
    .join("");
  renderGraph(report.graph);
  const firstNetwork = report.manifest?.networks?.[0];
  const askPeer = $("ask-peer-btn");
  if (report.siteBase && firstNetwork && !report.target.includes("example")) {
    askPeer.hidden = false;
    askPeer.textContent = `Ask ${firstNetwork.name}'s agents`;
    askPeer.onclick = () => askPeerSite(report.siteBase, firstNetwork.name);
  } else {
    askPeer.hidden = true;
  }
}

function renderGraph(graph) {
  const el = $("graph");
  if (!graph.nodes.length) {
    el.innerHTML = '<p class="muted">No agent graph to draw.</p>';
    return;
  }
  const kinds = ["front", "agent", "action", "tool", "mcp", "peer"];
  const columns = kinds
    .map((kind) => graph.nodes.filter((n) => n.kind === kind))
    .filter((col) => col.length);
  const colWidth = 210;
  const rowHeight = 54;
  const width = Math.max(320, columns.length * colWidth);
  const height = Math.max(120, Math.max(...columns.map((c) => c.length)) * rowHeight + 30);
  const pos = new Map();
  columns.forEach((col, ci) => {
    col.forEach((node, ri) => {
      pos.set(node.id, { x: 16 + ci * colWidth, y: 16 + ri * rowHeight, node });
    });
  });
  const edges = graph.edges
    .filter((e) => pos.has(e.from) && pos.has(e.to))
    .map((e) => {
      const a = pos.get(e.from);
      const b = pos.get(e.to);
      const x1 = a.x + 178;
      const y1 = a.y + 18;
      const x2 = b.x;
      const y2 = b.y + 18;
      const mid = Math.max(24, (x2 - x1) / 2);
      return `<path class="edge ${e.kind}" d="M ${x1} ${y1} C ${x1 + mid} ${y1}, ${x2 - mid} ${y2}, ${x2} ${y2}" />`;
    })
    .join("");
  const nodes = [...pos.values()]
    .map(({ x, y, node }) => {
      const label = node.label.length > 30 ? `${node.label.slice(0, 29)}…` : node.label;
      return `<g class="node ${node.kind}" transform="translate(${x},${y})">
        <rect width="178" height="36" rx="9"></rect>
        <text x="10" y="15">${escapeHtml(node.kind)}</text>
        <text x="10" y="29" class="node-label">${escapeHtml(label)}</text>
      </g>`;
    })
    .join("");
  el.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Agent graph with ${graph.nodes.length} nodes">${edges}${nodes}</svg>`;
}

async function runInspection(url) {
  const status = $("inspect-status");
  status.textContent = `Inspecting ${url} …`;
  const result = await fetchInspection(url, {
    baseHref: location.href,
    pageOrigin: location.origin,
  });
  if (result.report) {
    renderReport(result.report);
    saveHistoryEntry(result.report);
  }
  status.textContent = result.ok
    ? `Done. Score ${result.report.score} (grade ${result.report.grade}). Ask the agents below what to fix first.`
    : result.reason;
  return result.ok
    ? {
        ok: true,
        target: result.report.target,
        score: result.report.score,
        grade: result.report.grade,
        counts: result.report.counts,
        findings: result.report.findings.map((f) => ({
          id: f.id, severity: f.severity, title: f.title, detail: f.detail, fix: f.fix,
        })),
      }
    : { ok: false, reason: result.reason };
}

function inspectSample(sample) {
  const report = analyzeSite({
    manifestUrl: sample.manifestUrl,
    manifest: sample.manifest,
    manifestText: JSON.stringify(sample.manifest),
    networks: Object.fromEntries(
      Object.entries(sample.networks).map(([name, n]) => [
        name,
        { doc: n.doc, text: n.text || JSON.stringify(n.doc), url: n.url, corsReadable: true },
      ]),
    ),
    links: sample.links,
    crossOrigin: sample.crossOrigin,
    manifestCorsReadable: true,
  });
  renderReport(report);
  saveHistoryEntry(report);
  $("inspect-status").textContent =
    `${sample.label}: score ${report.score} (grade ${report.grade}). Sample data, fetched from nowhere.`;
}

// ---- Confirmation / consent dialog (runtime-owned, not model-owned) ----

function askVisitor({ title, body, args, yesLabel, noLabel }) {
  return new Promise((resolve) => {
    const dialog = $("confirm-dialog");
    $("confirm-title").textContent = title;
    $("confirm-body").textContent = body;
    $("confirm-args").textContent = args ? JSON.stringify(args, null, 2) : "";
    $("confirm-args").hidden = !args;
    $("confirm-yes").textContent = yesLabel;
    $("confirm-no").textContent = noLabel;
    const done = (value) => {
      dialog.close();
      resolve(value);
    };
    $("confirm-yes").onclick = () => done(true);
    $("confirm-no").onclick = () => done(false);
    dialog.oncancel = () => resolve(false);
    dialog.showModal();
  });
}

// ---- Page API used by site actions ----

const page = {
  getInspectionState() {
    const history = loadHistory();
    if (!state.report) {
      return {
        ok: true,
        has_inspection: false,
        saved_inspections: history.length,
        note: "No inspection has run yet in this page. The visitor can paste an agent site URL above, inspect TrustLens itself, or load a sample.",
      };
    }
    const r = state.report;
    return {
      ok: true,
      has_inspection: true,
      target: r.target,
      score: r.score,
      grade: r.grade,
      counts: r.counts,
      inspected_at: r.inspectedAt,
      saved_inspections: history.length,
      findings: [...r.findings]
        .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])
        .map((f) => ({ id: f.id, severity: f.severity, title: f.title, detail: f.detail, fix: f.fix })),
    };
  },
  async runInspection(url) {
    if (typeof url !== "string" || !url.trim()) {
      return { ok: false, reason: "A site URL is required to run an inspection." };
    }
    return runInspection(url.trim());
  },
  deleteSavedInspections() {
    const count = loadHistory().length;
    localStorage.removeItem(HISTORY_KEY);
    renderHistory();
    return { ok: true, deleted: count, note: "Saved inspection history deleted from this browser." };
  },
};

// ---- BYOK settings ----

function currentRouter() {
  return {
    baseUrl: $("router-url").value.trim(),
    model: $("model-name").value.trim(),
    apiKey: $("api-key").value.trim(),
  };
}

function restoreSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
    if (!saved) return;
    if (saved.baseUrl) $("router-url").value = saved.baseUrl;
    if (saved.model) $("model-name").value = saved.model;
    if (saved.apiKey) $("api-key").value = saved.apiKey;
    $("settings-status").textContent = "Saved key restored for this origin.";
  } catch { /* ignore */ }
}

// ---- Chat ----

function addChatMessage(who, text, kind = "") {
  const log = $("chat-log");
  const div = document.createElement("div");
  div.className = `msg ${kind}`;
  div.innerHTML = `<span class="who">${escapeHtml(who)}</span><p>${escapeHtml(text)}</p>`;
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
  return div;
}

async function ensureRuntime() {
  if (state.runtime) return state.runtime;
  const manifestRes = await fetch("agent-manifest.json", { credentials: "omit" });
  const manifest = await manifestRes.json();
  const entry = manifest.networks[0];
  const docRes = await fetch(entry.hocon.replace(/^\.\//, ""), { credentials: "omit" });
  const networkDoc = await docRes.json();
  state.manifest = manifest;
  state.runtime = new AgentRuntime({
    manifest,
    networkDoc,
    networkName: entry.name,
    actions: createActions(page),
    confirmIrreversible: (actionName, args) =>
      askVisitor({
        title: "Confirm irreversible action",
        body: `The agent wants to run ${actionName}. This cannot be undone. Arguments:`,
        args,
        yesLabel: actionName === "delete_saved_inspections" ? "Delete saved inspections" : "Yes, do it",
        noLabel: actionName === "delete_saved_inspections" ? "Keep my saved inspections" : "Keep things as they are",
      }),
    consentToPeer: (origin, purpose) =>
      askVisitor({
        title: `Contact ${origin}?`,
        body: purpose,
        yesLabel: "Allow contact",
        noLabel: "Do not contact them",
      }),
    onEvent: (event) => {
      if (event.type === "tool_call") {
        addChatMessage("tool", `${event.agent} → ${event.tool}`, "tool");
      }
    },
  });
  return state.runtime;
}

async function sendChat(text) {
  const message = text.trim();
  if (!message) return;
  addChatMessage("you", message, "user");
  const sendBtn = $("chat-send");
  sendBtn.disabled = true;
  try {
    const runtime = await ensureRuntime();
    const answer = await runtime.chat(message, currentRouter());
    addChatMessage("TrustLens agents", answer, "agent");
  } catch (err) {
    addChatMessage("TrustLens", String(err?.message || err), "error");
  } finally {
    sendBtn.disabled = false;
  }
}

async function askPeerSite(siteBase, networkName) {
  const question = window.prompt(
    `Ask ${networkName}'s front agent (it runs here, on your key, after you agree):`,
    "What can you do, and how do I use this site?",
  );
  if (!question) return;
  addChatMessage("you", question, "user");
  try {
    const runtime = await ensureRuntime();
    const networkUrl = new URL(networkName, siteBase).href;
    const result = await runtime.runPeer(networkUrl, question, currentRouter());
    if (result.ok) {
      addChatMessage(`${networkName} (${result.front_agent})`, result.answer, "agent");
    } else {
      addChatMessage("TrustLens", result.reason, "error");
    }
  } catch (err) {
    addChatMessage("TrustLens", String(err?.message || err), "error");
  }
}

// ---- Wire up ----

function init() {
  restoreSettings();
  renderHistory();

  $("inspect-btn").onclick = () => {
    const url = $("target-url").value.trim();
    if (url) runInspection(url);
    else $("inspect-status").textContent = "Paste an agent site URL first, or try a sample.";
  };
  $("target-url").addEventListener("keydown", (e) => {
    if (e.key === "Enter") $("inspect-btn").click();
  });
  $("inspect-self-btn").onclick = () => runInspection(new URL(".", location.href).href);
  $("sample-healthy-btn").onclick = () => inspectSample(HEALTHY_SAMPLE);
  $("sample-risky-btn").onclick = () => inspectSample(RISKY_SAMPLE);

  $("export-btn").onclick = () => {
    if (!state.report) return;
    const { manifest, networkDocs, ...exportable } = state.report;
    const blob = new Blob([JSON.stringify(exportable, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "trustlens-report.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  $("copy-badge-btn").onclick = async () => {
    if (!state.report) return;
    const r = state.report;
    const badge = `[![TrustLens ${r.score}/100 (grade ${r.grade})](https://img.shields.io/badge/TrustLens-${r.score}%2F100%20grade%20${r.grade}-blue)](${location.href})`;
    try {
      await navigator.clipboard.writeText(badge);
      $("inspect-status").textContent = "Badge Markdown copied.";
    } catch {
      $("inspect-status").textContent = badge;
    }
  };
  $("delete-history-btn").onclick = async () => {
    const approved = await askVisitor({
      title: "Delete saved inspections?",
      body: "Every saved TrustLens inspection in this browser will be deleted. This cannot be undone.",
      yesLabel: "Delete saved inspections",
      noLabel: "Keep my saved inspections",
    });
    if (approved) page.deleteSavedInspections();
  };

  $("save-settings-btn").onclick = () => {
    const router = currentRouter();
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(router));
    $("settings-status").textContent = router.apiKey
      ? "Saved for this origin. The agents are ready below."
      : "Saved. Add an API key to run the agents.";
    $("chat-input").focus();
  };
  $("forget-settings-btn").onclick = () => {
    localStorage.removeItem(SETTINGS_KEY);
    $("api-key").value = "";
    $("settings-status").textContent = "Saved key forgotten.";
  };

  const samples = [
    "Inspect this site itself and tell me the score.",
    "What should I fix first?",
    "Why does private context need named sly_data fields?",
    "Delete my saved inspection history.",
  ];
  $("sample-chips").innerHTML = samples
    .map((s) => `<button class="chip">${escapeHtml(s)}</button>`)
    .join("");
  for (const chip of $("sample-chips").querySelectorAll(".chip")) {
    chip.onclick = () => sendChat(chip.textContent);
  }

  $("chat-send").onclick = () => {
    const input = $("chat-input");
    const text = input.value;
    input.value = "";
    sendChat(text);
  };
  $("chat-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      $("chat-send").click();
    }
  });

  addChatMessage(
    "TrustLens agents",
    "Hi — inspect a site above (or load a sample), add your model key, then ask me what to fix first. I answer from the inspection itself, not from guesswork.",
    "agent",
  );
}

init();
