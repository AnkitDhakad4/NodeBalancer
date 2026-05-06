"use strict";

const http = require("node:http");
const { URL } = require("node:url");
const {
  LoadBalancer,
  generateRandomIP,
  isValidIP
} = require("./loadBalancer");

const PORT = Number(process.env.PORT) || 3000;
const balancer = new LoadBalancer();

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json",
    ...extraHeaders
  });
  res.end(JSON.stringify(payload, null, 2));
}

function sendHtml(res, html) {
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(html);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";

    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        reject(new Error("Request body is too large."));
        req.destroy();
      }
    });

    req.on("end", () => {
      if (!body.trim()) {
        resolve({});
        return;
      }

      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("Request body must be valid JSON."));
      }
    });
  });
}

function dashboardHtml() {
  const metrics = balancer.getMetrics();
  const rows = metrics.nodes
    .map(
      (node) => `
        <tr>
          <td>${node.id}</td>
          <td>${node.weight}</td>
          <td>${node.healthy ? "Healthy" : "Down"}</td>
          <td>${metrics.perNode[node.id] || 0}</td>
        </tr>`
    )
    .join("");
  const logs = metrics.recentLogs
    .slice(0, 12)
    .map(
      (log) => `
        <tr>
          <td>${log.time}</td>
          <td>${log.ip}</td>
          <td>${log.selectedNode}</td>
          <td>${log.fallback ? "Yes" : "No"}</td>
        </tr>`
    )
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Load Balancer Dashboard</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 32px; color: #202124; background: #f7f9fb; }
    main { max-width: 960px; margin: 0 auto; }
    h1, h2 { margin: 0 0 12px; }
    section { margin: 24px 0; }
    .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
    .stat { background: #fff; border: 1px solid #d8dee4; border-radius: 8px; padding: 16px; }
    .value { display: block; font-size: 28px; font-weight: 700; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #d8dee4; }
    th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #d8dee4; }
    th { background: #edf2f7; }
    code { background: #eef2f6; padding: 2px 5px; border-radius: 4px; }
  </style>
</head>
<body>
  <main>
    <h1>Load Balancer Dashboard</h1>
    <p>Refresh this page after calling <code>POST /route</code> or <code>POST /simulate</code>.</p>
    <section class="stats">
      <div class="stat">Total requests <span class="value">${metrics.totalRequests}</span></div>
      <div class="stat">Rejected requests <span class="value">${metrics.rejectedRequests}</span></div>
      <div class="stat">Fallback routes <span class="value">${metrics.fallbackRoutes}</span></div>
      <div class="stat">Sticky IPs <span class="value">${metrics.activeAffinityEntries}</span></div>
    </section>
    <section>
      <h2>Nodes</h2>
      <table>
        <thead><tr><th>Node</th><th>Weight</th><th>Health</th><th>Requests</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>
    <section>
      <h2>Recent Logs</h2>
      <table>
        <thead><tr><th>Time</th><th>IP</th><th>Node</th><th>Fallback</th></tr></thead>
        <tbody>${logs}</tbody>
      </table>
    </section>
  </main>
</body>
</html>`;
}

async function handleRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const method = req.method;

  try {
    if (method === "GET" && url.pathname === "/") {
      sendJson(res, 200, {
        message: "Infollion Load Balancer API",
        endpoints: [
          "POST /route",
          "POST /simulate",
          "GET /nodes",
          "POST /nodes",
          "PATCH /nodes/:id/health",
          "PATCH /nodes/:id/weight",
          "DELETE /nodes/:id",
          "GET /metrics",
          "GET /dashboard"
        ]
      });
      return;
    }

    if (method === "GET" && url.pathname === "/dashboard") {
      sendHtml(res, dashboardHtml());
      return;
    }

    if (method === "GET" && url.pathname === "/nodes") {
      sendJson(res, 200, { nodes: balancer.listNodes() });
      return;
    }

    if (method === "POST" && url.pathname === "/nodes") {
      const body = await readBody(req);
      const node = balancer.addNode(body.id, body.weight, body.healthy ?? true);
      sendJson(res, 201, { node });
      return;
    }

    const nodeHealthMatch = url.pathname.match(/^\/nodes\/([^/]+)\/health$/);
    if (method === "PATCH" && nodeHealthMatch) {
      const body = await readBody(req);
      const node = balancer.updateNodeHealth(decodeURIComponent(nodeHealthMatch[1]), body.healthy);
      if (!node) {
        sendJson(res, 404, { error: "Node not found." });
        return;
      }
      sendJson(res, 200, { node });
      return;
    }

    const nodeWeightMatch = url.pathname.match(/^\/nodes\/([^/]+)\/weight$/);
    if (method === "PATCH" && nodeWeightMatch) {
      const body = await readBody(req);
      const node = balancer.updateNodeWeight(decodeURIComponent(nodeWeightMatch[1]), body.weight);
      if (!node) {
        sendJson(res, 404, { error: "Node not found." });
        return;
      }
      sendJson(res, 200, { node });
      return;
    }

    const nodeDeleteMatch = url.pathname.match(/^\/nodes\/([^/]+)$/);
    if (method === "DELETE" && nodeDeleteMatch) {
      const removed = balancer.removeNode(decodeURIComponent(nodeDeleteMatch[1]));
      sendJson(res, removed ? 200 : 404, removed ? { removed: true } : { error: "Node not found." });
      return;
    }

    if (method === "POST" && url.pathname === "/route") {
      const body = await readBody(req);
      const ip = body.ip || generateRandomIP();

      if (!isValidIP(ip)) {
        sendJson(res, 400, { error: "A valid IPv4 address is required." });
        return;
      }

      const rateLimit = balancer.checkRateLimit(ip);
      if (!rateLimit.allowed) {
        sendJson(res, 429, { error: "Rate limit exceeded.", rateLimit });
        return;
      }

      const route = balancer.route(ip);
      sendJson(res, 200, { route, rateLimit });
      return;
    }

    if (method === "POST" && url.pathname === "/simulate") {
      const body = await readBody(req);
      const routes = balancer.simulate(body.requestCount || 10);
      sendJson(res, 200, { count: routes.length, routes });
      return;
    }

    if (method === "GET" && url.pathname === "/metrics") {
      sendJson(res, 200, balancer.getMetrics());
      return;
    }

    if (method === "DELETE" && url.pathname === "/reset") {
      balancer.reset();
      sendJson(res, 200, { reset: true });
      return;
    }

    sendJson(res, 404, { error: "Endpoint not found." });
  } catch (error) {
    sendJson(res, 400, { error: error.message });
  }
}

if (require.main === module) {
  const server = http.createServer(handleRequest);

  server.listen(PORT, () => {
    console.log(`Load balancer API running at http://localhost:${PORT}`);
    console.log(`Dashboard available at http://localhost:${PORT}/dashboard`);
  });
}

module.exports = {
  handleRequest,
  balancer
};
