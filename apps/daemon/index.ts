import { resolve, join } from "node:path";
import type { ServerWebSocket } from "bun";

const PORT = 8080;
const MONOREPO_ROOT = resolve(import.meta.dir, "../..");
const RUNTIME_BINARY = join(MONOREPO_ROOT, "packages/runtime/bin/trishanku");

export interface ContainerRunRequest {
  command?: string[];
  rawCommand?: string;
  memory?: string;  // e.g. "16M", "64M", "256M"
  pids?: number;    // e.g. 64
  cpu?: string;     // e.g. "50000 100000"
}

export interface ContainerRecord {
  id: string;
  command: string[];
  memoryLimit: string;
  pidsLimit: number;
  status: "running" | "exited" | "oom_killed" | "failed";
  exitCode: number | null;
  startedAt: string;
  finishedAt: string | null;
  logs: string[];
}

// In-memory registry of executed containers
const containers = new Map<string, ContainerRecord>();

// Active WebSocket client connections
const clients = new Set<ServerWebSocket<unknown>>();

function broadcast(event: string, data: unknown) {
  const payload = JSON.stringify({ event, data });
  for (const client of clients) {
    if (client.readyState === 1) { // OPEN
      client.send(payload);
    }
  }
}

async function streamReader(
  stream: ReadableStream<Uint8Array> | null,
  onChunk: (text: string) => void
) {
  if (!stream) return;
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const text = decoder.decode(value, { stream: true });
      onChunk(text);
    }
  } catch (err) {
    console.error("[daemon] Stream reading error:", err);
  }
}

async function runContainer(req: ContainerRunRequest): Promise<ContainerRecord> {
  const containerId = "box-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6);
  const memory = req.memory || "256M";
  const pids = req.pids || 64;

  let command: string[] = ["/bin/sh"];
  if (req.command && req.command.length > 0) {
    command = req.command;
  } else if (req.rawCommand && req.rawCommand.trim().length > 0) {
    // If raw command string provided, execute via sh -c
    command = ["/bin/sh", "-c", req.rawCommand.trim()];
  }

  const record: ContainerRecord = {
    id: containerId,
    command,
    memoryLimit: memory,
    pidsLimit: pids,
    status: "running",
    exitCode: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    logs: [],
  };

  containers.set(containerId, record);
  broadcast("container:started", record);

  const spawnArgs = [
    "sudo",
    RUNTIME_BINARY,
    "--memory", memory,
    "--pids", String(pids),
    ...command,
  ];

  console.log(`[daemon] Spawning container [${containerId}]:`, spawnArgs.join(" "));

  try {
    const proc = Bun.spawn(spawnArgs, {
      stdout: "pipe",
      stderr: "pipe",
    });

    const handleOutput = (type: "stdout" | "stderr", chunk: string) => {
      record.logs.push(chunk);
      broadcast("container:output", {
        id: containerId,
        type,
        chunk,
        timestamp: new Date().toISOString(),
      });
    };

    // Read standard output and standard error concurrently
    const readStdout = streamReader(proc.stdout, (chunk) => handleOutput("stdout", chunk));
    const readStderr = streamReader(proc.stderr, (chunk) => handleOutput("stderr", chunk));

    // Wait for streams and exit code
    const exitCode = await proc.exited;
    await Promise.all([readStdout, readStderr]);

    record.exitCode = exitCode;
    record.finishedAt = new Date().toISOString();

    if (exitCode === 137) {
      record.status = "oom_killed";
    } else if (exitCode === 0) {
      record.status = "exited";
    } else {
      record.status = "failed";
    }

    console.log(`[daemon] Container [${containerId}] finished with status: ${record.status} (exit ${exitCode})`);
    broadcast("container:finished", record);
  } catch (err: any) {
    console.error(`[daemon] Failed to spawn container [${containerId}]:`, err);
    record.status = "failed";
    record.exitCode = -1;
    record.finishedAt = new Date().toISOString();
    record.logs.push(`Daemon execution error: ${err?.message || String(err)}\n`);
    broadcast("container:finished", record);
  }

  return record;
}

const server = Bun.serve({
  port: PORT,
  websocket: {
    open(ws) {
      clients.add(ws);
      console.log(`[daemon-ws] Client connected (total: ${clients.size})`);
      // Send current containers list to new client
      ws.send(JSON.stringify({
        event: "container:list",
        data: Array.from(containers.values()).reverse(),
      }));
    },
    message(ws, message) {
      try {
        const parsed = JSON.parse(String(message));
        if (parsed.type === "run") {
          runContainer(parsed.payload);
        } else if (parsed.type === "list") {
          ws.send(JSON.stringify({
            event: "container:list",
            data: Array.from(containers.values()).reverse(),
          }));
        }
      } catch (err) {
        console.error("[daemon-ws] Bad message format:", err);
      }
    },
    close(ws) {
      clients.delete(ws);
      console.log(`[daemon-ws] Client disconnected (total: ${clients.size})`);
    },
  },

  async fetch(req, server) {
    const url = new URL(req.url);

    // Upgrade WebSocket requests
    if (url.pathname === "/ws") {
      const upgraded = server.upgrade(req);
      if (upgraded) return undefined;
      return new Response("WebSocket upgrade failed", { status: 400 });
    }

    // CORS preflight
    if (req.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        },
      });
    }

    const corsHeaders = {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };

    // Health check
    if (url.pathname === "/health") {
      return new Response(JSON.stringify({
        status: "ok",
        uptime: process.uptime(),
        runtimeBinary: RUNTIME_BINARY,
      }), { headers: corsHeaders });
    }

    // GET /api/containers
    if (url.pathname === "/api/containers" && req.method === "GET") {
      return new Response(
        JSON.stringify(Array.from(containers.values()).reverse()),
        { headers: corsHeaders }
      );
    }

    // POST /api/containers/run
    if (url.pathname === "/api/containers/run" && req.method === "POST") {
      try {
        const body = (await req.json()) as ContainerRunRequest;
        // Launch container asynchronously
        const recordPromise = runContainer(body);
        const record = await Promise.race([
          recordPromise,
          new Promise<ContainerRecord>((resolve) => {
            setTimeout(() => {
              // Return early if taking longer than 150ms so HTTP returns fast
              const pending = Array.from(containers.values()).pop();
              if (pending) resolve(pending);
            }, 100);
          }),
        ]);
        return new Response(JSON.stringify(record), { status: 202, headers: corsHeaders });
      } catch (err: any) {
        return new Response(JSON.stringify({ error: err?.message || "Invalid request" }), {
          status: 400,
          headers: corsHeaders,
        });
      }
    }

    return new Response(JSON.stringify({ error: "Not Found" }), { status: 404, headers: corsHeaders });
  },
});

console.log(`========================================================`);
console.log(` 🔱 Trishanku Daemon Orchestrator Active`);
console.log(` HTTP API       : http://localhost:${PORT}`);
console.log(` WebSocket Hub  : ws://localhost:${PORT}/ws`);
console.log(` Runtime Binary : ${RUNTIME_BINARY}`);
console.log(`========================================================`);
