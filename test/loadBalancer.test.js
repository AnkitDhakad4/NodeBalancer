"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  LoadBalancer,
  generateRandomIP,
  isValidIP
} = require("../src/loadBalancer");

test("generateRandomIP returns a valid IPv4 address", () => {
  assert.equal(isValidIP(generateRandomIP()), true);
});

test("same IP keeps routing to the same node", () => {
  const balancer = new LoadBalancer();
  const first = balancer.route("10.10.10.10").selectedNode;
  const second = balancer.route("10.10.10.10").selectedNode;

  assert.equal(second, first);
});

test("same IP keeps affinity after adding another node", () => {
  const balancer = new LoadBalancer();
  const first = balancer.route("192.168.1.55").selectedNode;

  balancer.addNode("Node-D", 10, true);

  const second = balancer.route("192.168.1.55").selectedNode;
  assert.equal(second, first);
});

test("unhealthy sticky node falls back to another healthy node", () => {
  const balancer = new LoadBalancer([
    { id: "Node-A", weight: 1, healthy: true },
    { id: "Node-B", weight: 1, healthy: true }
  ]);
  const first = balancer.route("8.8.8.8").selectedNode;

  balancer.updateNodeHealth(first, false);

  const second = balancer.route("8.8.8.8");
  assert.notEqual(second.selectedNode, first);
  assert.equal(second.fallback, true);
});

test("rate limiter rejects requests after the configured limit", () => {
  const balancer = new LoadBalancer();
  const ip = "1.2.3.4";

  assert.equal(balancer.checkRateLimit(ip, 2, 60_000).allowed, true);
  assert.equal(balancer.checkRateLimit(ip, 2, 60_000).allowed, true);
  assert.equal(balancer.checkRateLimit(ip, 2, 60_000).allowed, false);
});
