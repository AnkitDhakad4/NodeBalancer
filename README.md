# Infollion Load Balancer Assignment

This project implements the **Load Balancer (Task 3)** assignment from the provided PDF. It is a small backend API built with Node.js and no external packages, so it can run immediately after cloning or downloading the folder.

## What Is Inside

- `src/loadBalancer.js` - main load balancing logic.
- `src/server.js` - HTTP API server and simple metrics dashboard.
- `test/loadBalancer.test.js` - tests for IP generation, sticky routing, fallback, and rate limiting.
- `package.json` - project metadata and scripts.

## Features Implemented

- Random IPv4 generator from the assignment.
- Request logging through `identifyNode(ip, selectedNode)`.
- Sticky IP routing: the same IP keeps reaching the same node.
- Weighted rendezvous hashing for first-time IP routing.
- In-memory node list, affinity map, logs, rate limit buckets, and metrics.
- Node health checks with fallback routing.
- Weighted routing so stronger nodes can receive more new IPs.
- Simple rate limiting.
- Metrics JSON endpoint and browser dashboard.

## Requirements

- Node.js 18 or newer.

This solution does not require `npm install` because it uses only built-in Node.js modules.

## How To Run

From this folder:

```bash
node src/server.js
```

The API will start at:

```text
http://localhost:3000
```

Open the dashboard in your browser:

```text
http://localhost:3000/dashboard
```

You can also use the package script:

```bash
npm start
```

If PowerShell blocks `npm`, use `node src/server.js` directly.

## How To Test

```bash
node --test
```

or:

```bash
npm test
```

## API Endpoints

### Health / Info

```http
GET /
```

Returns a list of available endpoints.

### Route One Request

```http
POST /route
Content-Type: application/json

{
  "ip": "192.168.1.10"
}
```

If `ip` is not sent, the server generates a random IP.

### Simulate Traffic

```http
POST /simulate
Content-Type: application/json

{
  "requestCount": 10
}
```

Generates random IPs and routes them through the load balancer.

### List Nodes

```http
GET /nodes
```

### Add Node

```http
POST /nodes
Content-Type: application/json

{
  "id": "Node-D",
  "weight": 2,
  "healthy": true
}
```

### Mark Node Healthy Or Down

```http
PATCH /nodes/Node-A/health
Content-Type: application/json

{
  "healthy": false
}
```

### Update Node Weight

```http
PATCH /nodes/Node-A/weight
Content-Type: application/json

{
  "weight": 5
}
```

### Delete Node

```http
DELETE /nodes/Node-D
```

### Metrics

```http
GET /metrics
```

### Reset Runtime Data

```http
DELETE /reset
```

Clears affinity entries, logs, rate limit buckets, and metrics.

## Example Using curl

```bash
curl -X POST http://localhost:3000/route ^
  -H "Content-Type: application/json" ^
  -d "{\"ip\":\"192.168.1.10\"}"
```

Call the same request multiple times. The response should keep returning the same node for `192.168.1.10`.

## How It Works

The old starter code picked a random node for every request. That means the same IP could go to `Node-A` once and `Node-C` the next time. This project replaces that with a proper in-memory load balancer.

When a request arrives:

1. The API receives an IP address through `POST /route`.
2. The rate limiter checks whether that IP has sent too many requests in the current time window.
3. The load balancer checks the affinity map.
4. If the IP already has a healthy assigned node, it reuses that node.
5. If the IP is new, the balancer chooses a node using weighted rendezvous hashing.
6. The selected node is stored in the affinity map, so the same IP returns to the same node later.
7. The request is logged and metrics are updated.

Weighted rendezvous hashing gives every healthy node a score for the incoming IP. The node with the highest score wins. The node weight multiplies that score, so a node with a higher weight is more likely to receive new IPs.

If a sticky node becomes unhealthy, the balancer does not send traffic to it. It selects another healthy node, marks the route as a fallback, and updates the affinity map for that IP.

All data is stored in memory, as required by the assignment. Restarting the server clears nodes added at runtime, metrics, logs, affinity mappings, and rate limit data.
