"use strict";

const DEFAULT_NODES = [
  { id: "Node-A", weight: 3, healthy: true },
  { id: "Node-B", weight: 2, healthy: true },
  { id: "Node-C", weight: 1, healthy: true }
];

function generateRandomIP() {
  return Array.from({ length: 4 }, () => Math.floor(Math.random() * 256)).join(".");
}

function identifyNode(ip, selectedNode) {
  console.log(`Incoming IP: ${ip} -> Routed to: ${selectedNode}`);
}

function isValidIP(ip) {
  if (typeof ip !== "string") return false;
  const parts = ip.split(".");
  return (
    parts.length === 4 &&
    parts.every((part) => {
      if (!/^\d+$/.test(part)) return false;
      const value = Number(part);
      return value >= 0 && value <= 255 && String(value) === part;
    })
  );
}

function hashString(value) {
  let hash = 2166136261;

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return hash >>> 0;
}

class LoadBalancer {
  constructor(initialNodes = DEFAULT_NODES) {
    this.nodes = new Map();
    this.ipAffinity = new Map();
    this.logs = [];
    this.rateLimits = new Map();
    this.metrics = {
      totalRequests: 0,
      rejectedRequests: 0,
      fallbackRoutes: 0,
      perNode: {}
    };

    initialNodes.forEach((node) => this.addNode(node.id, node.weight, node.healthy));
  }

  listNodes() {
    return [...this.nodes.values()].map((node) => ({ ...node }));
  }

  addNode(id, weight = 1, healthy = true) {
    if (!id || typeof id !== "string") {
      throw new Error("Node id is required.");
    }

    const cleanWeight = Number(weight);
    if (!Number.isInteger(cleanWeight) || cleanWeight < 1) {
      throw new Error("Node weight must be a positive integer.");
    }

    const node = {
      id,
      weight: cleanWeight,
      healthy: Boolean(healthy)
    };

    this.nodes.set(id, node);
    this.metrics.perNode[id] ||= 0;
    return { ...node };
  }

  removeNode(id) {
    const removed = this.nodes.delete(id);

    if (removed) {
      for (const [ip, nodeId] of this.ipAffinity.entries()) {
        if (nodeId === id) this.ipAffinity.delete(ip);
      }
    }

    return removed;
  }

  updateNodeHealth(id, healthy) {
    const node = this.nodes.get(id);
    if (!node) return null;

    node.healthy = Boolean(healthy);
    return { ...node };
  }

  updateNodeWeight(id, weight) {
    const node = this.nodes.get(id);
    if (!node) return null;

    const cleanWeight = Number(weight);
    if (!Number.isInteger(cleanWeight) || cleanWeight < 1) {
      throw new Error("Node weight must be a positive integer.");
    }

    node.weight = cleanWeight;
    return { ...node };
  }

  route(ip) {
    if (!isValidIP(ip)) {
      throw new Error("A valid IPv4 address is required.");
    }

    this.metrics.totalRequests += 1;

    const stickyNodeId = this.ipAffinity.get(ip);
    const stickyNode = stickyNodeId ? this.nodes.get(stickyNodeId) : null;
    let selectedNode = null;
    let fallback = false;

    if (stickyNode && stickyNode.healthy) {
      selectedNode = stickyNode;
    } else {
      if (stickyNodeId) {
        fallback = true;
        this.metrics.fallbackRoutes += 1;
      }

      selectedNode = this.selectNode(ip);
      if (!selectedNode) {
        this.metrics.rejectedRequests += 1;
        throw new Error("No healthy nodes are available.");
      }

      this.ipAffinity.set(ip, selectedNode.id);
    }

    this.metrics.perNode[selectedNode.id] ||= 0;
    this.metrics.perNode[selectedNode.id] += 1;

    const entry = {
      time: new Date().toISOString(),
      ip,
      selectedNode: selectedNode.id,
      fallback,
      algorithm: "sticky-affinity + weighted-rendezvous-hashing"
    };

    this.logs.push(entry);
    if (this.logs.length > 100) this.logs.shift();

    identifyNode(ip, selectedNode.id);

    return entry;
  }

  selectNode(ip) {
    const healthyNodes = this.listNodes().filter((node) => node.healthy);
    if (healthyNodes.length === 0) return null;

    return healthyNodes.reduce((bestNode, node) => {
      const score = hashString(`${ip}:${node.id}`) * node.weight;
      if (!bestNode || score > bestNode.score) {
        return { ...node, score };
      }

      return bestNode;
    }, null);
  }

  simulate(requestCount = 10) {
    const count = Math.max(1, Math.min(Number(requestCount) || 10, 100));
    const routes = [];

    for (let index = 0; index < count; index += 1) {
      routes.push(this.route(generateRandomIP()));
    }

    return routes;
  }

  checkRateLimit(ip, limit = 20, windowMs = 60_000) {
    const now = Date.now();
    const bucket = this.rateLimits.get(ip) || { count: 0, resetAt: now + windowMs };

    if (now > bucket.resetAt) {
      bucket.count = 0;
      bucket.resetAt = now + windowMs;
    }

    bucket.count += 1;
    this.rateLimits.set(ip, bucket);

    if (bucket.count > limit) {
      this.metrics.rejectedRequests += 1;
      return {
        allowed: false,
        resetAt: new Date(bucket.resetAt).toISOString()
      };
    }

    return {
      allowed: true,
      remaining: limit - bucket.count,
      resetAt: new Date(bucket.resetAt).toISOString()
    };
  }

  getMetrics() {
    return {
      ...this.metrics,
      activeAffinityEntries: this.ipAffinity.size,
      nodes: this.listNodes(),
      recentLogs: [...this.logs].reverse()
    };
  }

  reset() {
    this.ipAffinity.clear();
    this.logs = [];
    this.rateLimits.clear();
    this.metrics = {
      totalRequests: 0,
      rejectedRequests: 0,
      fallbackRoutes: 0,
      perNode: Object.fromEntries(this.listNodes().map((node) => [node.id, 0]))
    };
  }
}

module.exports = {
  DEFAULT_NODES,
  LoadBalancer,
  generateRandomIP,
  identifyNode,
  isValidIP
};
