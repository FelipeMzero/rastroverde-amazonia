const http = require("http");
const fs = require("fs");

const DOCKER_SOCKET = process.env.DOCKER_SOCKET || "/var/run/docker.sock";
const ALLOWED_PREFIX = "rastroverde-";

function isSocketAvailable() {
  try {
    fs.accessSync(DOCKER_SOCKET, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

function dockerRequest(path, { method = "GET", rawBuffer = false, timeoutMs = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath: DOCKER_SOCKET,
        path,
        method,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const buf = Buffer.concat(chunks);
          if (rawBuffer) {
            return resolve({ status: res.statusCode, buffer: buf });
          }
          const text = buf.toString("utf8");
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            json = text;
          }
          if (res.statusCode >= 400) {
            const msg = (json && json.message) || `Docker API HTTP ${res.statusCode}`;
            return reject(new Error(msg));
          }
          resolve({ status: res.statusCode, data: json });
        });
      }
    );
    req.on("timeout", () => {
      req.destroy(new Error("Timeout na comunicação com Docker Engine API"));
    });
    req.on("error", reject);
    req.end();
  });
}

/**
 * Decodifica o formato multiplexed stream de logs do Docker (header de 8 bytes por frame).
 */
function decodeDockerLogs(buf) {
  if (!buf || !buf.length) return [];
  const lines = [];
  let offset = 0;

  // Verifica se segue o header padrão (stream type 0/1/2 + 3 zeros + 4-byte length)
  const looksMultiplexed =
    buf.length >= 8 &&
    (buf[0] === 1 || buf[0] === 2 || buf[0] === 0) &&
    buf[1] === 0 &&
    buf[2] === 0 &&
    buf[3] === 0;

  if (!looksMultiplexed) {
    return buf
      .toString("utf8")
      .split(/\r?\n/)
      .filter(Boolean);
  }

  while (offset + 8 <= buf.length) {
    const streamType = buf[offset];
    const size = buf.readUInt32BE(offset + 4);
    offset += 8;
    if (offset + size > buf.length) break;
    const chunk = buf.slice(offset, offset + size).toString("utf8");
    offset += size;
    for (const line of chunk.split(/\r?\n/)) {
      if (line.trim()) {
        lines.push({
          stream: streamType === 2 ? "stderr" : "stdout",
          text: line,
        });
      }
    }
  }
  return lines;
}

function calcCpuPercent(stats) {
  try {
    const cpuDelta =
      (stats.cpu_stats?.cpu_usage?.total_usage || 0) -
      (stats.precpu_stats?.cpu_usage?.total_usage || 0);
    const sysDelta =
      (stats.cpu_stats?.system_cpu_usage || 0) -
      (stats.precpu_stats?.system_cpu_usage || 0);
    const cpus =
      stats.cpu_stats?.online_cpus ||
      stats.cpu_stats?.cpu_usage?.percpu_usage?.length ||
      1;
    if (sysDelta > 0 && cpuDelta >= 0) {
      return Number(((cpuDelta / sysDelta) * cpus * 100).toFixed(2));
    }
  } catch {}
  return 0;
}

function calcMemory(stats) {
  try {
    const usage = stats.memory_stats?.usage || 0;
    const cache =
      stats.memory_stats?.stats?.inactive_file ||
      stats.memory_stats?.stats?.cache ||
      0;
    const usedBytes = Math.max(0, usage - cache);
    const limitBytes = stats.memory_stats?.limit || 1;
    return {
      usedMb: Number((usedBytes / (1024 * 1024)).toFixed(1)),
      limitMb: Number((limitBytes / (1024 * 1024)).toFixed(0)),
      percent: Number(((usedBytes / limitBytes) * 100).toFixed(2)),
    };
  } catch {
    return { usedMb: 0, limitMb: 0, percent: 0 };
  }
}

async function getDockerOverview() {
  if (!isSocketAvailable()) {
    return {
      connected: false,
      socket: DOCKER_SOCKET,
      reason: "Socket /var/run/docker.sock não montado neste ambiente.",
      containers: [],
    };
  }

  try {
    const [{ data: version }, { data: info }, { data: allContainers }] =
      await Promise.all([
        dockerRequest("/version"),
        dockerRequest("/info"),
        dockerRequest("/containers/json?all=true"),
      ]);

    const stackContainers = (allContainers || []).filter((c) => {
      const name = (c.Names?.[0] || "").replace(/^\//, "");
      return name.startsWith(ALLOWED_PREFIX);
    });

    const enriched = await Promise.all(
      stackContainers.map(async (c) => {
        const name = (c.Names?.[0] || "").replace(/^\//, "");
        let cpuPercent = 0;
        let memory = { usedMb: 0, limitMb: 0, percent: 0 };

        if (c.State === "running") {
          try {
            const { data: st } = await dockerRequest(
              `/containers/${c.Id}/stats?stream=false`,
              { timeoutMs: 4000 }
            );
            cpuPercent = calcCpuPercent(st);
            memory = calcMemory(st);
          } catch {}
        }

        const ports = (c.Ports || [])
          .filter((p) => p.PublicPort)
          .map((p) => `${p.PublicPort}→${p.PrivatePort}/${p.Type}`);

        return {
          id: c.Id.slice(0, 12),
          name,
          service: c.Labels?.["com.docker.compose.service"] || name,
          image: c.Image,
          state: c.State,
          status: c.Status,
          createdAt: new Date(c.Created * 1000).toISOString(),
          ports: [...new Set(ports)],
          networks: Object.keys(c.NetworkSettings?.Networks || {}),
          mounts: (c.Mounts || []).map((m) => m.Destination),
          cpuPercent,
          memory,
        };
      })
    );

    enriched.sort((a, b) => a.name.localeCompare(b.name));

    return {
      connected: true,
      socket: DOCKER_SOCKET,
      engine: {
        version: version.Version,
        apiVersion: version.ApiVersion,
        os: `${info.OperatingSystem} (${info.Architecture})`,
        kernel: info.KernelVersion,
        cpus: info.NCPU,
        memTotalGb: Number(((info.MemTotal || 0) / 1024 ** 3).toFixed(1)),
        containersRunning: info.ContainersRunning,
        containersTotal: info.Containers,
      },
      containers: enriched,
    };
  } catch (err) {
    return {
      connected: false,
      socket: DOCKER_SOCKET,
      reason: err.message,
      containers: [],
    };
  }
}

async function resolveAllowedContainer(name) {
  if (!name || !String(name).startsWith(ALLOWED_PREFIX)) {
    const err = new Error("Apenas containers do stack rastroverde-* podem ser consultados ou gerenciados.");
    err.status = 403;
    throw err;
  }
  const { data: list } = await dockerRequest("/containers/json?all=true");
  const found = (list || []).find(
    (c) => (c.Names?.[0] || "").replace(/^\//, "") === name
  );
  if (!found) {
    const err = new Error(`Container ${name} não encontrado.`);
    err.status = 404;
    throw err;
  }
  return found;
}

async function getContainerLogs(name, tail = 60) {
  const c = await resolveAllowedContainer(name);
  const safeTail = Math.max(10, Math.min(200, Number(tail) || 60));
  const { buffer } = await dockerRequest(
    `/containers/${c.Id}/logs?stdout=true&stderr=true&timestamps=true&tail=${safeTail}`,
    { rawBuffer: true }
  );
  return {
    container: name,
    id: c.Id.slice(0, 12),
    lines: decodeDockerLogs(buffer),
  };
}

async function restartContainer(name) {
  if (name === "rastroverde-web") {
    const err = new Error("O container rastroverde-web não pode reiniciar a si mesmo via API.");
    err.status = 400;
    throw err;
  }
  const c = await resolveAllowedContainer(name);
  await dockerRequest(`/containers/${c.Id}/restart?t=5`, { method: "POST", timeoutMs: 15000 });
  return { container: name, restarted: true };
}

module.exports = {
  getDockerOverview,
  getContainerLogs,
  restartContainer,
};
