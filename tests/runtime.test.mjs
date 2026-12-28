import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { AgentRuntime, validateNetwork } from "../site/runtime/trustlens-runtime.js";
import { createActions } from "../site/site-actions.js";

const manifest = JSON.parse(
  await readFile(new URL("../site/agent-manifest.json", import.meta.url), "utf8"),
);
const networkDoc = JSON.parse(
  await readFile(new URL("../site/trustlens.network.json", import.meta.url), "utf8"),
);

const router = { baseUrl: "https://router.example/v1", model: "test-model", apiKey: "test-key-123" };

function scriptedModel(turns, seen) {
  let i = 0;
  return async (url, init) => {
    seen.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const message = turns[Math.min(i, turns.length - 1)];
    i += 1;
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message }] }),
      text: async () => "",
    };
  };
}

function makeRuntime({ turns, confirm = async () => true, consent = async () => true, pageOverrides = {} }) {
  const seen = [];
  const calls = [];
  const page = {
    getInspectionState: () => ({ ok: true, has_inspection: true, score: 42, grade: "D" }),
    runInspection: async (url) => { calls.push(["run", url]); return { ok: true, score: 42 }; },
    deleteSavedInspections: () => { calls.push(["delete"]); return { ok: true, deleted: 3 }; },
    ...pageOverrides,
  };
  const runtime = new AgentRuntime({
    manifest,
    networkDoc,
    networkName: "trustlens",
    actions: createActions(page),
    fetchFn: scriptedModel(turns, seen),
    confirmIrreversible: confirm,
    consentToPeer: consent,
  });
  return { runtime, seen, calls };
}

test("validateNetwork accepts the published network and rejects a bad front agent", () => {
  assert.equal(validateNetwork(networkDoc, "trustlens_assistant").ok, true);
  assert.equal(validateNetwork(networkDoc, "nobody").ok, false);
  assert.equal(validateNetwork({ tools: [] }, "x").ok, false);
});

test("front agent carries its published instructions and calls a grounded site action", async () => {
  const { runtime, seen } = makeRuntime({
    turns: [
      {
        role: "assistant",
        content: null,
        tool_calls: [{
          id: "c1",
          type: "function",
          function: { name: "website_get_inspection_state", arguments: "{}" },
        }],
      },
      { role: "assistant", content: "Your score is 42 (grade D)." },
    ],
  });
  const answer = await runtime.chat("What is my score?", router);
  assert.match(answer, /42/);
  const first = seen[0];
  assert.equal(first.url, "https://router.example/v1/chat/completions");
  assert.equal(first.headers.Authorization, "Bearer test-key-123");
  const front = networkDoc.tools.find((t) => t.name === "trustlens_assistant");
  assert.equal(first.body.messages[0].content, front.instructions);
  const toolNames = first.body.tools.map((t) => t.function.name);
  assert.ok(toolNames.includes("website_get_inspection_state"));
  assert.ok(toolNames.includes("privacy_auditor"));
  // The tool result went back to the model.
  assert.equal(seen[1].body.messages.at(-1).role, "tool");
  assert.match(seen[1].body.messages.at(-1).content, /42/);
});

test("irreversible action asks first and does nothing when declined", async () => {
  let asked = 0;
  const { runtime, calls } = makeRuntime({
    confirm: async () => { asked += 1; return false; },
    turns: [
      {
        role: "assistant", content: null,
        tool_calls: [{ id: "c1", type: "function", function: { name: "records_keeper", arguments: '{"request":"delete history"}' } }],
      },
      {
        role: "assistant", content: null,
        tool_calls: [{ id: "c2", type: "function", function: { name: "website_delete_saved_inspections", arguments: "{}" } }],
      },
      { role: "assistant", content: "Nothing was deleted." },
      { role: "assistant", content: "As you wish — history kept." },
    ],
  });
  const answer = await runtime.chat("Delete my saved history", router);
  assert.equal(asked, 1);
  assert.deepEqual(calls, []);
  assert.match(answer, /kept/);
});

test("irreversible action runs after approval", async () => {
  const { runtime, calls } = makeRuntime({
    turns: [
      {
        role: "assistant", content: null,
        tool_calls: [{ id: "c1", type: "function", function: { name: "records_keeper", arguments: '{"request":"delete history"}' } }],
      },
      {
        role: "assistant", content: null,
        tool_calls: [{ id: "c2", type: "function", function: { name: "website_delete_saved_inspections", arguments: "{}" } }],
      },
      { role: "assistant", content: "Deleted 3 saved inspections." },
      { role: "assistant", content: "Done: history deleted." },
    ],
  });
  await runtime.chat("Delete my saved history", router);
  assert.deepEqual(calls, [["delete"]]);
});

test("missing key fails with a clear setup error and sends nothing", async () => {
  const { runtime, seen } = makeRuntime({ turns: [{ role: "assistant", content: "hi" }] });
  await assert.rejects(
    () => runtime.chat("hello", { ...router, apiKey: "" }),
    /No API key is set/,
  );
  assert.equal(seen.length, 0);
});

test("peer network runs only after consent, with no site actions offered", async () => {
  const peerManifest = {
    networks: [{ name: "peer_net", front_man: "peer_front", hocon: "./peer_net.network.json" }],
  };
  const peerDoc = {
    tools: [{
      name: "peer_front",
      function: { description: "Peer front agent." },
      instructions: "You are the peer front agent. Answer briefly.",
      tools: ["website_get_inspection_state"],
    }],
  };
  const seen = [];
  let consented = 0;
  const runtime = new AgentRuntime({
    manifest,
    networkDoc,
    networkName: "trustlens",
    actions: createActions({
      getInspectionState: () => ({ ok: true }),
      runInspection: async () => ({ ok: true }),
      deleteSavedInspections: () => ({ ok: true }),
    }),
    fetchFn: async (url, init) => {
      seen.push(url);
      if (url.endsWith("/agent-manifest.json")) {
        return { ok: true, status: 200, json: async () => peerManifest };
      }
      if (url.endsWith("/peer_net.network.json")) {
        return { ok: true, status: 200, json: async () => peerDoc };
      }
      const body = JSON.parse(init.body);
      // The peer must not be offered TrustLens' site actions.
      assert.ok(!body.tools || body.tools.length === 0);
      assert.equal(init.headers.Authorization, "Bearer test-key-123");
      return {
        ok: true, status: 200,
        json: async () => ({ choices: [{ message: { role: "assistant", content: "Peer answer." } }] }),
      };
    },
    consentToPeer: async () => { consented += 1; return true; },
  });
  const result = await runtime.runPeer("https://peer.example/peer_net", "What can you do?", router);
  assert.equal(result.ok, true);
  assert.equal(result.answer, "Peer answer.");
  assert.equal(consented, 1);
  assert.ok(seen[0].endsWith("https://peer.example/agent-manifest.json"));
});

test("peer contact is refused without consent and nothing is fetched", async () => {
  let fetches = 0;
  const runtime = new AgentRuntime({
    manifest,
    networkDoc,
    networkName: "trustlens",
    actions: {},
    fetchFn: async () => { fetches += 1; throw new Error("should not fetch"); },
    consentToPeer: async () => false,
  });
  const result = await runtime.runPeer("https://peer.example/peer_net", "hi", router);
  assert.equal(result.ok, false);
  assert.equal(result.cancelled, true);
  assert.equal(fetches, 0);
});
