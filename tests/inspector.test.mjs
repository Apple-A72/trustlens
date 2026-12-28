import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { analyzeSite, fetchInspection, resolveTarget } from "../site/inspector.js";
import { HEALTHY_SAMPLE, RISKY_SAMPLE } from "../site/samples.js";

function analyzeSample(sample) {
  return analyzeSite({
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
}

test("healthy sample scores high with no failures", () => {
  const report = analyzeSample(HEALTHY_SAMPLE);
  assert.equal(report.counts.fail, 0, JSON.stringify(report.findings, null, 2));
  assert.ok(report.score >= 90, `score ${report.score}`);
  assert.ok(report.graph.nodes.some((n) => n.kind === "front"));
  assert.ok(report.graph.edges.some((e) => e.kind === "peer"));
});

test("risky sample fails on secrets, sly_data, references, https", () => {
  const report = analyzeSample(RISKY_SAMPLE);
  const failIds = report.findings.filter((f) => f.severity === "fail").map((f) => f.id);
  for (const id of ["site.https", "network.references", "network.private_context", "files.secrets"]) {
    assert.ok(failIds.includes(id), `expected fail ${id}, got ${failIds.join(",")}`);
  }
  assert.ok(report.score < 60, `score ${report.score}`);
  assert.ok(report.findings.some((f) => f.id === "actions.effects" && f.severity === "warn"));
});

test("TrustLens' own published files pass its own inspection", async () => {
  const manifestText = await readFile(new URL("../site/agent-manifest.json", import.meta.url), "utf8");
  const networkText = await readFile(new URL("../site/trustlens.network.json", import.meta.url), "utf8");
  const linksText = await readFile(new URL("../site/links.json", import.meta.url), "utf8");
  const report = analyzeSite({
    manifestUrl: "https://trustlens.example/agent-manifest.json",
    manifest: JSON.parse(manifestText),
    manifestText,
    networks: {
      trustlens: {
        doc: JSON.parse(networkText),
        text: networkText,
        url: "https://trustlens.example/trustlens.network.json",
        corsReadable: true,
      },
    },
    links: JSON.parse(linksText),
    crossOrigin: true,
    manifestCorsReadable: true,
  });
  assert.equal(report.counts.fail, 0, JSON.stringify(report.findings, null, 2));
  assert.equal(report.counts.warn, 0, JSON.stringify(report.findings, null, 2));
  assert.equal(report.score, 100);
  assert.equal(report.stats.totalAgents, 4);
});

test("resolveTarget handles folder, network, manifest, and page URLs", () => {
  assert.equal(
    resolveTarget("https://a.example/agents/").manifestUrl,
    "https://a.example/agents/agent-manifest.json",
  );
  const net = resolveTarget("https://a.example/agents/transit");
  assert.equal(net.manifestUrl, "https://a.example/agents/agent-manifest.json");
  assert.equal(net.networkName, "transit");
  assert.equal(
    resolveTarget("https://a.example/agent-manifest.json").manifestUrl,
    "https://a.example/agent-manifest.json",
  );
  assert.equal(
    resolveTarget("https://a.example/index.html").manifestUrl,
    "https://a.example/agent-manifest.json",
  );
  assert.equal(resolveTarget("not a url").ok, false);
  assert.equal(resolveTarget("ftp://a.example/").ok, false);
});

test("fetchInspection reads manifest, links, and networks cross-origin", async () => {
  const files = {
    "https://peer.example/agent-manifest.json": JSON.stringify(HEALTHY_SAMPLE.manifest),
    "https://peer.example/links.json": JSON.stringify(HEALTHY_SAMPLE.links),
    "https://peer.example/harbor_books.network.json": JSON.stringify(
      HEALTHY_SAMPLE.networks.harbor_books.doc,
    ),
  };
  const fetchFn = async (url) => {
    if (url in files) return { ok: true, status: 200, text: async () => files[url] };
    return { ok: false, status: 404, text: async () => "nope" };
  };
  const result = await fetchInspection("https://peer.example/harbor_books", {
    fetchFn,
    pageOrigin: "https://trustlens.example",
  });
  assert.equal(result.ok, true, result.reason);
  assert.ok(result.report.findings.some((f) => f.id === "manifest.cors" && f.severity === "pass"));
});

test("fetchInspection reports an unreadable manifest honestly", async () => {
  const fetchFn = async () => { throw new TypeError("Failed to fetch"); };
  const result = await fetchInspection("https://down.example/", {
    fetchFn,
    pageOrigin: "https://trustlens.example",
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /CORS|Could not read/);
  assert.ok(result.report.counts.fail >= 1);
});
