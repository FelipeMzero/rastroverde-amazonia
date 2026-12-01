window.state = { lots: [], tags: [], stats: null, docker: null, token: null, user: null };

function hydrateIcons(root = document) {
  root.querySelectorAll("[data-icon]").forEach((el) => {
    const name = el.getAttribute("data-icon");
    const size = Number(el.getAttribute("data-size") || 16);
    el.classList.add("svg-ico");
    el.style.width = `${size}px`;
    el.style.height = `${size}px`;
    el.innerHTML = window.ICONS[name] || "";
  });
}

window.toast = function (msg) {
  const el = document.getElementById("toast");
  el.innerHTML = `${window.icon("checkCircle", 16)} <span>${escapeHtml(msg)}</span>`;
  el.classList.add("show");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.remove("show"), 4200);
};

window.api = async function api(url, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (window.state.token) {
    headers.Authorization = `Bearer ${window.state.token}`;
  }
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Erro HTTP ${res.status}`);
    err.data = data;
    err.status = res.status;
    throw err;
  }
  return data;
};
const api = window.api;

async function switchRoleProfile(role = "admin", silent = false) {
  try {
    const res = await fetch("/api/auth/demo-switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Erro ao trocar perfil");
    window.state.token = data.token;
    window.state.user = data.user;
    const pill = document.getElementById("activeWalletPill");
    if (pill && data.user?.walletAddress) {
      pill.textContent = shortHash(data.user.walletAddress);
    }
    if (!silent) {
      window.toast(`Perfil ativo: ${data.user.org} (${shortHash(data.user.walletAddress)})`);
    }
  } catch (err) {
    if (!silent) window.toast("Erro RBAC: " + err.message);
  }
}

function shortHash(h) {
  if (!h) return "—";
  return `${h.slice(0, 10)}…${h.slice(-6)}`;
}

function fmtDate(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("pt-BR");
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Navegação pela Sidebar
window.switchTab = function (tabId) {
  const btn = document.querySelector(`#sideNav button[data-tab="${tabId}"]`);
  if (!btn) return;
  document.querySelectorAll("#sideNav button").forEach((b) => b.classList.remove("active"));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
  btn.classList.add("active");
  document.getElementById(tabId).classList.add("active");
  document.getElementById("pageHeading").textContent = btn.dataset.title || "";
  document.getElementById("pageSub").textContent = btn.dataset.sub || "";

  if (tabId === "tab-fluvial" && typeof window.initVoyageMap === "function") {
    window.initVoyageMap();
  }
  if (tabId === "tab-docker") {
    loadDockerStatus();
    loadDockerLogs();
  }
  if (tabId === "tab-exportacao") {
    loadAnalytics();
  }
};

document.querySelectorAll("#sideNav button").forEach((btn) => {
  btn.addEventListener("click", () => window.switchTab(btn.dataset.tab));
});

document.getElementById("tagModeSelect").addEventListener("change", (e) => {
  document.getElementById("physicalAddrWrap").style.display =
    e.target.value === "physical" ? "block" : "none";
});

document.getElementById("modalBackdrop").addEventListener("click", (e) => {
  if (e.target.id === "modalBackdrop") closeModal();
});

document.getElementById("dockerLogContainerSelect").addEventListener("change", loadDockerLogs);
document.getElementById("rbacRoleSelect").addEventListener("change", (e) => {
  switchRoleProfile(e.target.value, false);
});

function openModal(html) {
  const box = document.getElementById("modalContent");
  box.innerHTML = html;
  hydrateIcons(box);
  document.getElementById("modalBackdrop").classList.add("open");
}
function closeModal() {
  document.getElementById("modalBackdrop").classList.remove("open");
}

window.loadAll = async function () {
  try {
    const [stats, lotsRes, tagsRes, logsRes] = await Promise.all([
      api("/api/stats"),
      api("/api/lots"),
      api("/api/hardware/tags"),
      api("/api/hardware/validation-logs?limit=25"),
    ]);

    window.state.stats = stats;
    window.state.lots = lotsRes.lots;
    window.state.tags = tagsRes.tags;

    renderStats(stats);
    renderLots(lotsRes.lots);
    renderTags(tagsRes.tags);
    renderValidationLogs(logsRes.logs);
    populateSelects();
    loadDockerStatus();
    loadAnalytics();
  } catch (err) {
    window.toast("Erro ao carregar dados: " + err.message);
  }
};

function renderStats(s) {
  const dot = document.getElementById("chainDot");
  const meta = document.getElementById("chainMeta");
  if (s.blockchain?.connected) {
    dot.classList.remove("off");
    meta.textContent = `Chain #${s.blockchain.chainId} · Bloco #${s.blockchain.blockNumber}`;
  } else {
    dot.classList.add("off");
    meta.textContent = "Desconectada";
  }

  document.getElementById("kpiLots").textContent = s.lots.total;
  document.getElementById("kpiLotsSub").textContent = `${s.lots.active} ativos na cadeia`;
  document.getElementById("kpiEvents").textContent = s.events.total;
  document.getElementById("kpiTags").textContent = s.tags.total;
  document.getElementById("kpiTagsSub").textContent = `${s.tags.bound} vinculadas`;
  document.getElementById("kpiAlerts").textContent = s.alerts;
  document.getElementById("kpiRejected").textContent = s.rejectedAttempts;
}

function renderLots(lots) {
  const tbody = document.getElementById("lotsTableBody");
  if (!lots.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="muted">Nenhum lote cadastrado ainda.</td></tr>`;
    return;
  }
  tbody.innerHTML = lots
    .map((l) => {
      const tagsHtml =
        (l.tags || [])
          .map(
            (t) =>
              `<span class="badge ${t.seal_status === "violado" ? "badge-danger" : "badge-info"}">${window.icon("cpu", 12)} ${escapeHtml(t.tag_uid)}</span>`
          )
          .join(" ") || `<span class="muted">Sem tag</span>`;

      const statusBadge =
        l.status === "ativo"
          ? `<span class="badge badge-ok">${window.icon("checkCircle", 12)} ATIVO</span>`
          : `<span class="badge badge-muted">${escapeHtml(l.status.toUpperCase())}</span>`;

      const alertBadge =
        l.alert_count > 0
          ? `<span class="badge badge-warn">${window.icon("alertTriangle", 12)} ${l.alert_count} alerta(s)</span>`
          : `<span class="badge badge-ok">Conforme</span>`;

      return `<tr>
        <td><strong>${escapeHtml(l.code)}</strong><div class="mono muted">${shortHash(l.tx_hash)}</div></td>
        <td>${escapeHtml(l.product_label)}</td>
        <td>${escapeHtml(l.origin_community)}<div class="mono muted">${Number(l.origin_lat).toFixed(6)}, ${Number(l.origin_lng).toFixed(6)} (${l.origin_area_ha} ha)</div></td>
        <td><strong>${l.weight_kg} kg</strong></td>
        <td>${tagsHtml}</td>
        <td>${l.event_count} ev. ${alertBadge}</td>
        <td>${statusBadge}</td>
        <td>
          <div class="actions">
            <a class="btn btn-primary btn-sm" href="/lote.html?code=${encodeURIComponent(l.code)}" target="_blank">${window.icon("externalLink", 13)} Passaporte</a>
            <button class="btn btn-outline btn-sm" onclick="showQr('${escapeHtml(l.code)}')">${window.icon("qrCode", 13)} QR</button>
            <a class="btn btn-outline btn-sm" href="/api/lots/${encodeURIComponent(l.code)}/eudr-export" target="_blank" title="Baixar Dossiê EUDR (GeoJSON + Provas Blockchain)">${window.icon("download", 13)} EUDR</a>
            <button class="btn btn-outline btn-sm" onclick="goAudit('${escapeHtml(l.code)}')">${window.icon("shieldCheck", 13)} Auditar</button>
          </div>
        </td>
      </tr>`;
    })
    .join("");
}

function renderTags(tags) {
  const tbody = document.getElementById("tagsTableBody");
  if (!tags.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="muted">Nenhuma tag provisionada.</td></tr>`;
    return;
  }
  tbody.innerHTML = tags
    .map((t) => {
      const statusBadge =
        t.status === "vinculada"
          ? `<span class="badge badge-ok">${window.icon("checkCircle", 12)} VINCULADA</span>`
          : t.status === "revogada"
          ? `<span class="badge badge-danger">${window.icon("xCircle", 12)} REVOGADA</span>`
          : `<span class="badge badge-muted">DISPONÍVEL</span>`;

      const sealBadge =
        t.seal_status === "violado"
          ? `<span class="badge badge-danger">${window.icon("unlock", 12)} VIOLADO</span>`
          : `<span class="badge badge-ok">${window.icon("lock", 12)} INTACTO</span>`;

      return `<tr>
        <td><strong>${escapeHtml(t.tag_uid)}</strong><div class="muted">${t.is_simulated ? "Simulada" : "Hardware Físico"}</div></td>
        <td>${escapeHtml(t.hardware_type)}<div class="muted">${escapeHtml(t.secure_element)}</div></td>
        <td class="mono">${shortHash(t.eth_address)}</td>
        <td>${t.lot_code ? `<strong>${escapeHtml(t.lot_code)}</strong>` : `<span class="muted">—</span>`}</td>
        <td>${window.icon("battery", 13)} ${t.battery_mv} mV · ${sealBadge}</td>
        <td class="mono">#${t.last_nonce}</td>
        <td>${statusBadge}</td>
        <td>
          <div class="actions">
            ${t.status !== "revogada" ? `<button class="btn btn-outline btn-sm" onclick="openBindModal('${escapeHtml(t.tag_uid)}')">Vincular</button>` : ""}
            ${t.status === "vinculada" ? `<button class="btn btn-danger btn-sm" onclick="revokeTag('${escapeHtml(t.tag_uid)}')">Revogar</button>` : ""}
          </div>
        </td>
      </tr>`;
    })
    .join("");
}

function renderValidationLogs(logs) {
  const tbody = document.getElementById("validationLogsBody");
  if (!logs.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="muted">Nenhum pacote de telemetria recebido ainda.</td></tr>`;
    return;
  }
  tbody.innerHTML = logs
    .map((log) => {
      const badgeClass =
        log.outcome === "validado"
          ? "badge-ok"
          : log.outcome === "alerta"
          ? "badge-warn"
          : "badge-danger";
      const ico =
        log.outcome === "validado"
          ? "checkCircle"
          : log.outcome === "alerta"
          ? "alertTriangle"
          : "shieldAlert";
      return `<tr>
        <td style="white-space:nowrap;">${fmtDate(log.created_at)}</td>
        <td><strong>${escapeHtml(log.tag_uid)}</strong><div class="muted">${escapeHtml(log.lot_code)}</div></td>
        <td>${escapeHtml(log.gateway_id)}</td>
        <td><span class="badge ${badgeClass}">${window.icon(ico, 12)} ${escapeHtml(log.outcome.toUpperCase())}</span></td>
        <td>${escapeHtml(log.reason)}</td>
      </tr>`;
    })
    .join("");
}

function populateSelects() {
  const activeLots = window.state.lots.filter((l) => l.status === "ativo");
  const lotOpts = activeLots
    .map((l) => `<option value="${escapeHtml(l.code)}">${escapeHtml(l.code)} — ${escapeHtml(l.product_type)}</option>`)
    .join("");
  const allLotOpts = window.state.lots
    .map((l) => `<option value="${escapeHtml(l.code)}">${escapeHtml(l.code)} (${escapeHtml(l.status)})</option>`)
    .join("");

  document.getElementById("eventLotSelect").innerHTML = lotOpts || `<option value="">Sem lotes ativos</option>`;
  document.getElementById("transformInputSelect").innerHTML = lotOpts || `<option value="">Sem lotes ativos</option>`;

  const auditSel = document.getElementById("auditLotSelect");
  const prevAudit = auditSel.value;
  auditSel.innerHTML = allLotOpts;
  if (prevAudit && window.state.lots.some((l) => l.code === prevAudit)) auditSel.value = prevAudit;

  const boundSimTags = window.state.tags.filter((t) => t.status === "vinculada" && t.is_simulated);
  const tagOpts =
    boundSimTags
      .map((t) => `<option value="${escapeHtml(t.tag_uid)}">${escapeHtml(t.tag_uid)} → ${escapeHtml(t.lot_code)}</option>`)
      .join("") || `<option value="">Nenhuma tag simulada vinculada</option>`;

  ["simTagSelect", "voyageTagSelect"].forEach((id) => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = tagOpts;
    if (prev && boundSimTags.some((t) => t.tag_uid === prev)) sel.value = prev;
  });
}

// ==================== DOCKER ENGINE ====================
async function loadDockerStatus() {
  try {
    const d = await api("/api/docker/status");
    window.state.docker = d;

    const dot = document.getElementById("dockerDot");
    const meta = document.getElementById("dockerMeta");
    const banner = document.getElementById("dockerHostBanner");
    const grid = document.getElementById("dockerContainersGrid");

    if (!d.connected) {
      dot.classList.add("off");
      meta.textContent = "Socket indisponível";
      banner.innerHTML = `<div class="banner banner-warn">
        <div><strong>${window.icon("alertTriangle", 16)} Docker Engine não conectado:</strong> ${escapeHtml(d.reason || "Monte /var/run/docker.sock no docker-compose.yml.")}</div>
      </div>`;
      grid.innerHTML = "";
      return;
    }

    dot.classList.remove("off");
    const runningCount = d.containers.filter((c) => c.state === "running").length;
    meta.textContent = `v${d.engine.version} · ${runningCount}/${d.containers.length} ativos`;

    banner.innerHTML = `<div class="banner banner-river">
      <div style="display:flex;align-items:center;gap:10px;">
        ${window.icon("docker", 22)}
        <div>
          <strong>Docker Engine v${escapeHtml(d.engine.version)} conectado via ${escapeHtml(d.socket)}</strong>
          <div style="font-size:0.8rem;">${escapeHtml(d.engine.os)} · ${d.engine.cpus} vCPUs · ${d.engine.memTotalGb} GB RAM · ${d.engine.containersRunning} container(s) rodando no host</div>
        </div>
      </div>
      <button class="btn btn-outline btn-sm" onclick="loadDockerStatus()">${window.icon("refresh", 13)} Atualizar Métricas</button>
    </div>`;

    grid.innerHTML = d.containers
      .map((c) => {
        const up = c.state === "running";
        const canRestart = c.name !== "rastroverde-web";
        const cpuW = Math.min(100, Math.max(2, c.cpuPercent * 4));
        const memW = Math.min(100, Math.max(2, c.memory.percent));
        return `<div class="container-card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:10px;">
            <div>
              <div style="font-weight:700;font-size:0.98rem;display:flex;align-items:center;gap:7px;">
                ${window.icon("docker", 16)} ${escapeHtml(c.name)}
              </div>
              <div class="mono muted">${escapeHtml(c.id)} · ${escapeHtml(c.image)}</div>
            </div>
            <span class="badge ${up ? "badge-ok" : "badge-danger"}">${escapeHtml(c.state.toUpperCase())}</span>
          </div>

          <div style="font-size:0.8rem;color:var(--muted);margin-bottom:10px;">
            <div><strong>Status:</strong> ${escapeHtml(c.status)}</div>
            <div><strong>Portas:</strong> <span class="mono">${escapeHtml(c.ports.join(", ") || "Interno")}</span></div>
            <div><strong>Redes:</strong> <span class="mono">${escapeHtml(c.networks.join(", ") || "—")}</span></div>
          </div>

          <div style="margin-bottom:8px;">
            <div style="display:flex;justify-content:space-between;font-size:0.76rem;font-weight:600;">
              <span>CPU</span><span class="mono">${c.cpuPercent}%</span>
            </div>
            <div class="metric-bar"><div style="width:${cpuW}%;"></div></div>
          </div>

          <div style="margin-bottom:12px;">
            <div style="display:flex;justify-content:space-between;font-size:0.76rem;font-weight:600;">
              <span>Memória</span><span class="mono">${c.memory.usedMb} MB (${c.memory.percent}%)</span>
            </div>
            <div class="metric-bar blue"><div style="width:${memW}%;"></div></div>
          </div>

          <div class="actions">
            <button class="btn btn-outline btn-sm" onclick="inspectContainerLogs('${escapeHtml(c.name)}')">${window.icon("terminal", 13)} Ver Logs</button>
            ${canRestart ? `<button class="btn btn-warn btn-sm" onclick="restartDockerContainer('${escapeHtml(c.name)}')">${window.icon("refresh", 13)} Reiniciar</button>` : `<span class="badge badge-muted">Container Atual</span>`}
          </div>
        </div>`;
      })
      .join("");
  } catch (err) {
    console.error("Docker status error:", err);
  }
}

window.inspectContainerLogs = function (name) {
  document.getElementById("dockerLogContainerSelect").value = name;
  loadDockerLogs();
};

async function loadDockerLogs() {
  const name = document.getElementById("dockerLogContainerSelect").value;
  const out = document.getElementById("dockerLogsOutput");
  out.textContent = `Carregando logs de ${name}...`;
  try {
    const res = await api(`/api/docker/containers/${encodeURIComponent(name)}/logs?tail=80`);
    if (!res.lines || !res.lines.length) {
      out.textContent = "(Nenhuma linha de log retornada)";
      return;
    }
    out.innerHTML = res.lines
      .map((l) => {
        if (typeof l === "string") return `<div>${escapeHtml(l)}</div>`;
        return `<div class="${l.stream === "stderr" ? "stderr" : ""}">${escapeHtml(l.text)}</div>`;
      })
      .join("");
    out.scrollTop = out.scrollHeight;
  } catch (err) {
    out.textContent = "Erro ao ler logs: " + err.message;
  }
}

window.restartDockerContainer = async function (name) {
  if (!confirm(`Reiniciar o container ${name}? (Atenção: reiniciar rastroverde-blockchain limpa o estado em memória do nó local.)`)) return;
  try {
    await api(`/api/docker/containers/${encodeURIComponent(name)}/restart`, { method: "POST" });
    window.toast(`Container ${name} reiniciado!`);
    setTimeout(loadDockerStatus, 1800);
  } catch (err) {
    window.toast("Erro: " + err.message);
  }
};

// ==================== FORMULÁRIOS ====================
document.getElementById("formCreateLot").addEventListener("submit", async (e) => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  try {
    const res = await api("/api/lots", { method: "POST", body: JSON.stringify(body) });
    window.toast(`Lote ${res.lot.code} criado e ancorado! TX: ${shortHash(res.txHash)}`);
    e.target.reset();
    await window.loadAll();
  } catch (err) {
    window.toast("Erro: " + err.message);
  }
});

document.getElementById("formAddEvent").addEventListener("submit", async (e) => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  const code = body.lot_code;
  body.biz_step = body.event_type;
  try {
    const res = await api(`/api/lots/${encodeURIComponent(code)}/events`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    window.toast(`Evento EPCIS ancorado no lote ${code}! TX: ${shortHash(res.txHash)}`);
    e.target.reset();
    await window.loadAll();
  } catch (err) {
    window.toast("Erro: " + err.message);
  }
});

document.getElementById("formTransform").addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target).entries());
  const inputLot = window.state.lots.find((l) => l.code === data.input_code);
  try {
    const res = await api("/api/lots/transform", {
      method: "POST",
      body: JSON.stringify({
        input_codes: [data.input_code],
        output_code: data.output_code,
        output_product_type: inputLot ? inputLot.product_type : "castanha-do-para",
        output_weight_kg: Number(data.output_weight_kg),
        facility_name: data.facility_name,
      }),
    });
    window.toast(`Transformação concluída! Novo lote: ${res.lot.code}`);
    e.target.reset();
    await window.loadAll();
  } catch (err) {
    window.toast("Erro: " + err.message);
  }
});

document.getElementById("formCreateTag").addEventListener("submit", async (e) => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  try {
    const res = await api("/api/hardware/tags", { method: "POST", body: JSON.stringify(body) });
    window.toast(`Tag ${res.tag.tag_uid} provisionada (${shortHash(res.tag.eth_address)})!`);
    e.target.reset();
    document.getElementById("physicalAddrWrap").style.display = "none";
    await window.loadAll();
  } catch (err) {
    window.toast("Erro: " + err.message);
  }
});

window.openBindModal = function (tagUid) {
  const activeLots = window.state.lots.filter((l) => l.status === "ativo");
  if (!activeLots.length) return window.toast("Crie um lote ativo primeiro.");
  openModal(`
    <h3 style="margin-top:0;display:flex;align-items:center;gap:8px;"><span data-icon="cpu" data-size="18"></span> Vincular Tag ${escapeHtml(tagUid)}</h3>
    <p class="muted">Registra <code>vincularTag(tagAddress, loteId)</code> no smart contract <code>Rastreio.sol</code>.</p>
    <label>Lote Ativo</label>
    <select id="modalBindLotSelect" style="margin-bottom:14px;">
      ${activeLots.map((l) => `<option value="${escapeHtml(l.code)}">${escapeHtml(l.code)} — ${escapeHtml(l.product_label)}</option>`).join("")}
    </select>
    <div class="actions">
      <button class="btn btn-primary" onclick="confirmBind('${escapeHtml(tagUid)}')">Confirmar Vínculo On-Chain</button>
      <button class="btn btn-outline" onclick="closeModal()">Cancelar</button>
    </div>
  `);
};

window.confirmBind = async function (tagUid) {
  const lotCode = document.getElementById("modalBindLotSelect").value;
  try {
    const res = await api(`/api/hardware/tags/${encodeURIComponent(tagUid)}/bind`, {
      method: "POST",
      body: JSON.stringify({ lot_code: lotCode }),
    });
    closeModal();
    window.toast(`Tag ${tagUid} vinculada ao lote ${lotCode}! TX: ${shortHash(res.txHash)}`);
    await window.loadAll();
  } catch (err) {
    window.toast("Erro: " + err.message);
  }
};

window.revokeTag = async function (tagUid) {
  if (!confirm(`Revogar a tag ${tagUid} na blockchain?`)) return;
  try {
    await api(`/api/hardware/tags/${encodeURIComponent(tagUid)}/revoke`, { method: "POST" });
    window.toast(`Tag ${tagUid} revogada on-chain.`);
    await window.loadAll();
  } catch (err) {
    window.toast("Erro: " + err.message);
  }
};

window.runSim = async function (scenario) {
  const tagUid = document.getElementById("simTagSelect").value;
  const gatewayId = document.getElementById("simGatewayInput").value;
  if (!tagUid) return window.toast("Selecione ou vincule uma tag simulada.");

  const out = document.getElementById("simOutput");
  out.innerHTML = `<p class="muted">Assinando pacote com a chave da tag e executando validação em 5 camadas...</p>`;

  try {
    const res = await fetch("/api/hardware/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tag_uid: tagUid, scenario, gateway_id: gatewayId }),
    });
    const data = await res.json();

    if (data.merkleBatch) {
      const b = data.merkleBatch;
      out.innerHTML =
        `<div class="banner banner-ok"><div><strong>${window.icon("layers", 15)} Ancoragem Merkle Batch (${b.syncedCount} leituras → 1 única TX):</strong> Economia de ${b.txSaved} transação(ões) · Root <span class="mono">${shortHash(b.merkleRoot)}</span></div><span class="mono">TX: ${shortHash(b.txHash)}</span></div>` +
        renderChecksHtml(b.results[b.results.length - 1]);
    } else if (data.hexFrame && data.result) {
      out.innerHTML =
        `<div class="banner banner-river"><div><strong>${window.icon("radio", 15)} Pacote LoRa AU915 Binário (${data.frameBytes} bytes):</strong> <span class="mono">${escapeHtml(data.hexFrame)}</span></div></div>` +
        renderChecksHtml(data.result);
    } else if (data.results) {
      out.innerHTML =
        `<div class="banner banner-ok"><div><strong>${window.icon("database", 15)} Sincronização Offline (Store-and-Forward):</strong> ${data.results.length} pacotes assinados processados e ancorados.</div></div>` +
        renderChecksHtml(data.results[data.results.length - 1]);
    } else if (data.result) {
      out.innerHTML = renderChecksHtml(data.result);
    } else {
      out.innerHTML = `<div class="banner banner-danger">${escapeHtml(data.error || "Erro desconhecido")}</div>`;
    }
    await window.loadAll();
  } catch (err) {
    out.innerHTML = `<div class="banner banner-danger">${escapeHtml(err.message)}</div>`;
  }
};

function renderChecksHtml(r) {
  const bannerCls =
    r.outcome === "validado" ? "banner-ok" : r.outcome === "alerta" ? "banner-warn" : "banner-danger";
  const ico =
    r.outcome === "validado" ? "checkCircle" : r.outcome === "alerta" ? "alertTriangle" : "shieldAlert";
  const title =
    r.outcome === "validado"
      ? "PACOTE VALIDADO E ANCORADO NA BLOCKCHAIN"
      : r.outcome === "alerta"
      ? "PACOTE AUTÊNTICO ANCORADO COM ALERTA DE QUALIDADE/LACRE"
      : "PACOTE REJEITADO PELO MOTOR DE VALIDAÇÃO (NÃO ANCORADO)";

  const list = (r.checks || [])
    .map(
      (c) => `<li class="check-item ${c.status}">
        <div><strong>${escapeHtml(c.layer)}</strong><div class="muted">${escapeHtml(c.detail)}</div></div>
        <span class="badge ${c.status === "PASS" ? "badge-ok" : c.status === "WARN" ? "badge-warn" : "badge-danger"}">${c.status}</span>
      </li>`
    )
    .join("");

  return `
    <div class="banner ${bannerCls}">
      <div><strong>${window.icon(ico, 15)} ${title}</strong><div style="font-size:0.82rem;">${escapeHtml(r.summary)}</div></div>
      ${r.txHash ? `<span class="mono">TX: ${shortHash(r.txHash)}</span>` : ""}
    </div>
    <ul class="check-list">${list}</ul>
  `;
}

window.showQr = async function (code) {
  try {
    const res = await api(`/api/lots/${encodeURIComponent(code)}/qrcode`);
    openModal(`
      <h3 style="margin-top:0;display:flex;align-items:center;gap:8px;"><span data-icon="qrCode" data-size="18"></span> QR Code — Passaporte Digital (${escapeHtml(res.code)})</h3>
      <div style="text-align:center; margin:16px 0;">
        <img src="${res.dataUrl}" alt="QR Code" style="border:1px solid var(--border); border-radius:10px; padding:8px;" />
      </div>
      <p class="mono" style="text-align:center; background:var(--surface-subtle); padding:8px; border-radius:8px;">${escapeHtml(res.url)}</p>
      <div class="actions" style="justify-content:center; margin-top:14px;">
        <a class="btn btn-primary" href="${escapeHtml(res.url)}" target="_blank">${window.icon("externalLink", 14)} Abrir Página Pública</a>
        <button class="btn btn-outline" onclick="closeModal()">Fechar</button>
      </div>
    `);
  } catch (err) {
    window.toast("Erro ao gerar QR Code: " + err.message);
  }
};

window.goAudit = function (code) {
  window.switchTab("tab-auditoria");
  document.getElementById("auditLotSelect").value = code;
  runAudit();
};

window.runAudit = async function () {
  const code = document.getElementById("auditLotSelect").value;
  if (!code) return;
  const target = document.getElementById("auditResult");
  target.innerHTML = `<p class="muted">Consultando smart contract Rastreio.sol e recalculando hashes do PostgreSQL...</p>`;
  try {
    const a = await api(`/api/lots/${encodeURIComponent(code)}/audit`);
    const ok = a.overallStatus === "INTEGRO";
    const banner = ok
      ? `<div class="banner banner-ok"><div><strong>${window.icon("shieldCheck", 16)} LOTE ÍNTEGRO NA BLOCKCHAIN:</strong> Todos os ${a.dbEventCount} eventos do PostgreSQL conferem com os hashes imutáveis no smart contract.</div><span class="badge badge-ok">100% ÍNTEGRO</span></div>`
      : `<div class="banner banner-danger"><div><strong>${window.icon("shieldAlert", 16)} ADULTERAÇÃO DETECTADA!</strong> ${a.tamperedCount} evento(s) tiveram seus dados modificados no banco off-chain após a ancoragem.</div><span class="badge badge-danger">DIVERGENTE</span></div>`;

    const rows = a.events
      .map(
        (ev) => `<tr>
          <td>#${ev.chainIndex ?? "?"}</td>
          <td><strong>${escapeHtml(ev.eventType)}</strong><div class="muted">${escapeHtml(ev.actorName)}</div></td>
          <td class="mono">${shortHash(ev.recalculatedHash)}</td>
          <td class="mono">${shortHash(ev.onchainHash)}</td>
          <td class="mono">${shortHash(ev.onchainAuthor)}</td>
          <td><span class="badge ${ev.status === "INTEGRO" ? "badge-ok" : "badge-danger"}">${window.icon(ev.status === "INTEGRO" ? "checkCircle" : "xCircle", 12)} ${ev.status}</span></td>
        </tr>`
      )
      .join("");

    target.innerHTML = `${banner}
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th>Índice</th><th>Evento</th><th>Hash Recalculado (Postgres)</th><th>Hash Imutável (Blockchain)</th><th>Autor On-Chain</th><th>Status</th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  } catch (err) {
    target.innerHTML = `<div class="banner banner-danger">${escapeHtml(err.message)}</div>`;
  }
};

window.simulateTamper = async function () {
  const code = document.getElementById("auditLotSelect").value;
  if (!code) return;
  try {
    const res = await api(`/api/lots/${encodeURIComponent(code)}/simulate-tamper`, { method: "POST" });
    window.toast(res.message);
    await window.runAudit();
  } catch (err) {
    window.toast("Erro: " + err.message);
  }
};

window.restoreTamper = async function () {
  const code = document.getElementById("auditLotSelect").value;
  if (!code) return;
  try {
    const res = await api(`/api/lots/${encodeURIComponent(code)}/restore-tamper`, { method: "POST" });
    window.toast(res.message);
    await window.runAudit();
  } catch (err) {
    window.toast("Erro: " + err.message);
  }
};

document.getElementById("btnResetDemo").addEventListener("click", async () => {
  if (!confirm("Recriar os lotes de demonstração (Castanha de Oriximiná e Açaí de Santarém)?")) return;
  try {
    await api("/api/demo/reset", { method: "POST" });
    window.toast("Demonstração recriada e ancorada na blockchain!");
    await window.loadAll();
  } catch (err) {
    window.toast("Erro: " + err.message);
  }
});

// Teste de fraude de Balanco de Massa (tenta gerar 600 kg a partir de um lote menor)
window.testMassBalanceFraud = async function () {
  const inputCode = document.getElementById("transformInputSelect").value;
  if (!inputCode) return window.toast("Nenhum lote ativo selecionado.");
  const inputLot = window.state.lots.find((l) => l.code === inputCode);
  try {
    await api("/api/lots/transform", {
      method: "POST",
      body: JSON.stringify({
        input_codes: [inputCode],
        output_code: `FRAUDE-MASSA-${Date.now().toString().slice(-4)}`,
        output_product_type: inputLot ? inputLot.product_type : "castanha-do-para",
        output_weight_kg: 600,
        facility_name: "UBA Teste Anti-Lavagem",
      }),
    });
  } catch (err) {
    window.toast(`BLOQUEADO! ${err.message}`);
    await window.loadAll();
  }
};

// Benchmark Cientifico On-Chain (Individual vs Merkle Batch)
window.runBenchmark = async function () {
  const count = Number(document.getElementById("benchCountSelect").value || 15);
  const btn = document.getElementById("btnRunBench");
  const out = document.getElementById("benchResult");
  btn.disabled = true;
  out.innerHTML = `<p class="muted">Executando ${count} transações individuais + 1 transação Merkle Batch contra a blockchain em Docker...</p>`;

  try {
    const b = await api("/api/benchmark/run", {
      method: "POST",
      body: JSON.stringify({ count }),
    });
    document.getElementById("btnBenchCsv").style.display = "inline-flex";

    const maxMs = Math.max(b.individual.totalMs, b.merkleBatch.totalMs, 1);
    const wInd = Math.max(8, (b.individual.totalMs / maxMs) * 100);
    const wMerk = Math.max(8, (b.merkleBatch.totalMs / maxMs) * 100);

    out.innerHTML = `
      <div class="kpi-grid" style="margin-bottom:14px;">
        <div class="kpi">
          <div><div class="label">Redução de TXs On-Chain</div><div class="value" style="color:var(--ok);">${b.comparison.txReductionPct}%</div><div class="sub">${b.individual.txCount} TXs → 1 TX</div></div>
          <div class="kpi-icon">${window.icon("layers", 20)}</div>
        </div>
        <div class="kpi">
          <div><div class="label">Aceleração (Speedup)</div><div class="value" style="color:var(--accent-river);">${b.comparison.speedupFactor}x</div><div class="sub">${b.individual.totalMs} ms vs ${b.merkleBatch.totalMs} ms</div></div>
          <div class="kpi-icon river">${window.icon("zap", 20)}</div>
        </div>
        <div class="kpi">
          <div><div class="label">Vazão Merkle Batch</div><div class="value">${b.merkleBatch.throughputReadingsPerSec}</div><div class="sub">leituras / segundo</div></div>
          <div class="kpi-icon">${window.icon("activity", 20)}</div>
        </div>
        <div class="kpi">
          <div><div class="label">Prova On-Chain (Solidity)</div><div class="value" style="color:var(--ok);">${b.merkleBatch.proofVerifiedOnChain ? "VÁLIDA" : "FALHA"}</div><div class="sub">${b.merkleBatch.proofLength} hashes na prova</div></div>
          <div class="kpi-icon">${window.icon("shieldCheck", 20)}</div>
        </div>
      </div>

      <div class="card" style="background:var(--surface-subtle);margin-bottom:14px;">
        <h4 style="margin:0 0 12px;font-size:0.9rem;">Comparativo Visual de Latência Total (${b.readingsCount} leituras)</h4>
        <div style="margin-bottom:10px;">
          <div style="display:flex;justify-content:space-between;font-size:0.8rem;font-weight:600;">
            <span>Ancoragem Individual (${b.individual.txCount} TXs · p95=${b.individual.p95Ms} ms/tx)</span>
            <span class="mono">${b.individual.totalMs} ms</span>
          </div>
          <div class="metric-bar" style="height:14px;"><div style="width:${wInd}%;background:#d97706;"></div></div>
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;font-size:0.8rem;font-weight:600;">
            <span>Ancoragem Merkle Batch (1 TX · Root ${shortHash(b.merkleBatch.merkleRoot)})</span>
            <span class="mono">${b.merkleBatch.totalMs} ms</span>
          </div>
          <div class="metric-bar" style="height:14px;"><div style="width:${wMerk}%;background:#0f764a;"></div></div>
        </div>
      </div>
    `;
  } catch (err) {
    out.innerHTML = `<div class="banner banner-danger">${escapeHtml(err.message)}</div>`;
  } finally {
    btn.disabled = false;
  }
};

// ==================== PECUÁRIA, EXPORTAÇÃO & MÉDIAS DE VIAGEM ====================
window.loadAnalytics = async function () {
  try {
    const a = await api("/api/analytics/overview");
    document.getElementById("expApto").textContent = `${a.exportSummary.aptoCount} / ${a.exportSummary.totalLots}`;
    document.getElementById("expAptoSub").textContent = `${a.exportSummary.atencaoCount} atenção · ${a.exportSummary.bloqueadoCount} bloqueado(s)`;
    document.getElementById("expAvgHours").textContent = `${a.logistics.avgTravelHours} h`;
    document.getElementById("expAvgSpeed").textContent = `${a.logistics.avgSpeedKmh} km/h (${a.logistics.avgSpeedKnots} nós) · atraso ${a.logistics.avgDelayHours >= 0 ? "+" : ""}${a.logistics.avgDelayHours} h`;
    document.getElementById("expCompliance").textContent = `${a.logistics.globalCompliancePct}%`;
    document.getElementById("expHeads").textContent = a.livestock.totalCattleHeads;
    document.getElementById("expIndirectSub").textContent = `${a.livestock.totalIndirectFarms} fazenda(s) indireta(s) verificada(s)`;

    const expBody = document.getElementById("exportTableBody");
    expBody.innerHTML = (a.lots || [])
      .map((l) => {
        const semCls =
          l.readinessStatus === "APTO"
            ? "badge-ok"
            : l.readinessStatus === "ATENCAO"
            ? "badge-warn"
            : "badge-danger";
        const semIco =
          l.readinessStatus === "APTO"
            ? "checkCircle"
            : l.readinessStatus === "ATENCAO"
            ? "alertTriangle"
            : "xCircle";

        const indirectHtml = (l.indirectSuppliers || []).length
          ? `<div class="muted" style="font-size:0.75rem;">${l.indirectSuppliers.length} indireto(s): ${l.indirectSuppliers.map((s) => escapeHtml(s.stage)).join(" → ")}</div>`
          : `<div class="muted" style="font-size:0.75rem;">Cadeia direta</div>`;

        const checksPills = (l.checks || [])
          .map((c) => `<span class="badge ${c.ok ? "badge-ok" : "badge-danger"}" style="font-size:0.65rem;margin:1px;">${escapeHtml(c.name)}</span>`)
          .join("");

        return `<tr>
          <td>
            <strong>${escapeHtml(l.code)}</strong>
            <div class="muted" style="font-size:0.78rem;">${escapeHtml(l.productLabel)}</div>
            <div class="muted" style="font-size:0.74rem;">${l.weightKg} kg${l.animalCount ? ` · <strong>${l.animalCount} cabeças</strong> (${l.earTagsCount} brincos)` : ""}</div>
          </td>
          <td><strong>${escapeHtml(l.exportDestination)}</strong><div class="muted" style="font-size:0.75rem;">${escapeHtml(l.originCommunity)}</div></td>
          <td>
            <div class="mono" style="font-size:0.72rem;">CAR: ${escapeHtml(l.carCode || "—")}</div>
            ${l.gtaNumber ? `<div class="mono" style="font-size:0.72rem;">GTA: ${escapeHtml(l.gtaNumber)}</div>` : ""}
            ${indirectHtml}
          </td>
          <td>
            <strong>${l.compliancePct}%</strong> <span class="muted">(${l.readingsCount} leit.)</span>
            ${l.maxThi != null ? `<div class="muted" style="font-size:0.75rem;">ITU máx: <strong>${l.maxThi}</strong> (lim. 78)</div>` : ""}
          </td>
          <td>${l.avgVoyageHours != null ? `<strong>${l.avgVoyageHours} h</strong>` : `<span class="muted">Em preparo</span>`}</td>
          <td>
            <span class="badge ${semCls}">${window.icon(semIco, 12)} ${l.readinessStatus} (${l.score}%)</span>
            <div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:2px;">${checksPills}</div>
          </td>
          <td>
            <div class="actions">
              <a class="btn btn-primary btn-sm" href="/api/lots/${encodeURIComponent(l.code)}/export-report" target="_blank">${window.icon("fileText", 13)} Certificado PDF</a>
              <a class="btn btn-outline btn-sm" href="/api/lots/${encodeURIComponent(l.code)}/eudr-export" target="_blank">${window.icon("download", 13)} EUDR</a>
            </div>
          </td>
        </tr>`;
      })
      .join("");

    const routeBody = document.getElementById("routeAveragesBody");
    routeBody.innerHTML = (a.logistics.routeAverages || []).length
      ? a.logistics.routeAverages
          .map((r) => {
            const diff = Number((r.avgHours - r.estimatedHours).toFixed(1));
            const diffCls = diff <= 0.5 ? "badge-ok" : "badge-warn";
            return `<tr>
              <td><strong>${escapeHtml(r.route)}</strong></td>
              <td>${r.voyagesCount}</td>
              <td>${r.avgKm} km</td>
              <td><strong>${r.avgHours} h</strong> <span class="muted">(prev. ${r.estimatedHours} h)</span> <span class="badge ${diffCls}">${diff >= 0 ? "+" : ""}${diff} h</span></td>
              <td>${r.avgSpeedKmh} km/h <div class="muted" style="font-size:0.73rem;">${(r.avgSpeedKmh / 1.852).toFixed(1)} nós</div></td>
              <td><span class="badge ${r.avgCompliancePct >= 90 ? "badge-ok" : "badge-warn"}">${r.avgCompliancePct}%</span></td>
            </tr>`;
          })
          .join("")
      : `<tr><td colspan="6" class="muted">Nenhuma viagem registrada ainda.</td></tr>`;
  } catch (err) {
    console.error("Analytics error:", err);
  }
};

document.getElementById("formCreateLivestock")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = Object.fromEntries(new FormData(e.target).entries());
  const heads = Number(fd.animal_count || 0);
  const earTags = Array.from({ length: Math.min(heads, 12) }, (_, i) => `BR015${Date.now().toString().slice(-4)}${String(i + 1).padStart(3, "0")}`);
  const indirect = fd.indirect_farm
    ? [{ stage: "Cria / Recria", farm: fd.indirect_farm, car: fd.indirect_car || "PA-CAR-VERIFICADO", status: "REGULAR" }]
    : [];
  try {
    const res = await api("/api/lots", {
      method: "POST",
      body: JSON.stringify({
        code: fd.code,
        product_type: fd.product_type,
        origin_community: fd.origin_community,
        origin_lat: -1.9185,
        origin_lng: -55.5180,
        origin_area_ha: Number(fd.origin_area_ha || 310),
        weight_kg: Number(fd.weight_kg || 21600),
        car_code: fd.car_code,
        gta_number: fd.gta_number,
        animal_count: heads,
        ear_tags: earTags,
        indirect_suppliers: indirect,
        export_destination: fd.export_destination,
      }),
    });
    window.toast(`Lote bovino ${res.lot.code} (${heads} cabeças SRBIPA) ancorado na blockchain!`);
    e.target.reset();
    await window.loadAll();
  } catch (err) {
    window.toast("Erro: " + err.message);
  }
});

// Inicialização (autentica como Admin UFOPA em DEMO_MODE e carrega tudo)
hydrateIcons();
switchRoleProfile("admin", true).then(() =>
  window.loadAll().then(() => {
    if (window.state.lots.length) window.runAudit();
  })
);
