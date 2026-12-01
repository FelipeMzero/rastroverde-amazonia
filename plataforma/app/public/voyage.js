// Simulador Fluvial Interativo: Óbidos -> Santarém -> Estreitos de Breves -> Belém (Rio Amazonas)
(function () {
  let map = null;
  let routeData = null;
  let boatMarker = null;
  let trailLine = null;
  let plannedLine = null;
  let initialized = false;

  const vState = {
    running: false,
    timer: null,
    segIdx: 0,
    segT: 0,
    kmTraveled: 0,
    totalKm: 1015,
    simClockMs: Date.now() + 4 * 3600 * 1000,
    lastSampleKm: -999,
    offlineBuffer: [],
    syncedTxCount: 0,
    visitedPorts: new Set(),
    sparkPoints: [],
    alertPins: [],
    alertMarkers: [],
    temp: 27.5,
    hum: 65.0,
    sealIntact: true,
    pendingSync: false,
    injectFlags: { rain: false, freezer: false, seal: false, heat: false },
  };

  function calcThi(t, ur) {
    return Number((0.8 * t + (ur / 100) * (t - 14.4) + 46.4).toFixed(1));
  }

  function haversineKm(a, b) {
    const rad = (d) => (d * Math.PI) / 180;
    const R = 6371;
    const dLat = rad(b.lat - a.lat);
    const dLng = rad(b.lng - a.lng);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function calcHeadingDeg(a, b) {
    const rad = (d) => (d * Math.PI) / 180;
    const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
    const x =
      Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
      Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
    return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  }

  function createBoatSvg(deg) {
    // Embarcação regional amazônica vista de cima com proa apontando para o rumo (deg)
    return `
      <div class="boat-marker-wrap" style="transform: rotate(${deg.toFixed(1)}deg); width:40px; height:40px; display:flex; align-items:center; justify-content:center;">
        <svg viewBox="0 0 40 40" width="38" height="38" fill="none">
          <circle cx="20" cy="20" r="18" fill="rgba(2,132,199,0.16)" stroke="#0284c7" stroke-width="1.4" stroke-dasharray="3 3"/>
          <path d="M20 4 C25 10 27 17 27 26 L25 34 L15 34 L13 26 C13 17 15 10 20 4 Z" fill="#0f764a" stroke="#ffffff" stroke-width="2"/>
          <rect x="16.2" y="14" width="7.6" height="12" rx="2" fill="#e6f6ee"/>
          <circle cx="20" cy="11" r="2.2" fill="#38bdf8"/>
        </svg>
      </div>`;
  }

  function createPortPinSvg(isEndpoint) {
    const bg = isEndpoint ? "#0f764a" : "#0284c7";
    return `<div style="width:22px;height:22px;border-radius:50%;background:${bg};border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.28);display:flex;align-items:center;justify-content:center;color:#fff;">
      <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="12" cy="5" r="3"/><line x1="12" y1="21" x2="12" y2="8"/><path d="M5 12H3a9 9 0 0 0 18 0h-2"/></svg>
    </div>`;
  }

  function selectedTagObj() {
    const uid = document.getElementById("voyageTagSelect")?.value;
    if (!uid || !window.state?.tags) return null;
    return window.state.tags.find((t) => t.tag_uid === uid) || null;
  }

  function selectedLotObj() {
    const tag = selectedTagObj();
    if (!tag || !window.state?.lots) return null;
    return window.state.lots.find((l) => l.code === tag.lot_code) || null;
  }

  function addFeed(html, tone = "") {
    const feed = document.getElementById("voyageFeed");
    if (!feed) return;
    const item = document.createElement("div");
    item.className = `feed-item ${tone}`;
    item.innerHTML = html;
    feed.prepend(item);
    while (feed.children.length > 30) feed.removeChild(feed.lastChild);
  }

  function renderSparkline() {
    const el = document.getElementById("voyageSparkline");
    const leg = document.getElementById("sparklineLegend");
    if (!el) return;

    const lot = selectedLotObj();
    const isAcai = lot?.product_type === "acai-congelado";
    const pts = vState.sparkPoints;

    if (pts.length < 2) {
      el.innerHTML = `<div class="muted" style="font-size:0.76rem;padding-top:24px;text-align:center;">Os pontos da curva aparecerão à medida que o barco navegar.</div>`;
      return;
    }

    const values = pts.map((p) => (isAcai ? p.t : p.ur));
    const threshold = isAcai ? -18 : 75;
    const minVal = Math.min(...values, threshold) - (isAcai ? 4 : 8);
    const maxVal = Math.max(...values, threshold) + (isAcai ? 4 : 8);
    const W = 540;
    const H = 80;
    const pad = 8;

    const xOf = (i) => pad + (i / (values.length - 1)) * (W - pad * 2);
    const yOf = (v) => H - pad - ((v - minVal) / (maxVal - minVal || 1)) * (H - pad * 2);

    const pathD = values
      .map((v, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`)
      .join(" ");
    const thY = yOf(threshold).toFixed(1);

    const dots = values
      .map((v, i) => {
        const alert = isAcai ? v > threshold : v > threshold;
        const fill = alert ? "#be123c" : "#0f764a";
        return `<circle cx="${xOf(i).toFixed(1)}" cy="${yOf(v).toFixed(1)}" r="3.2" fill="${fill}"/>`;
      })
      .join("");

    leg.textContent = isAcai
      ? `Temperatura (°C) · Limiar cadeia fria: -18°C`
      : `Umidade Relativa (%) · Limiar aflatoxina: 75% UR`;

    el.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="80" preserveAspectRatio="none">
        <line x1="${pad}" y1="${thY}" x2="${W - pad}" y2="${thY}" stroke="#be123c" stroke-width="1.2" stroke-dasharray="4 4"/>
        <text x="${W - pad - 4}" y="${Math.max(12, Number(thY) - 4)}" text-anchor="end" font-size="10" fill="#be123c" font-family="Outfit, sans-serif">Limite ${threshold}${isAcai ? "°C" : "%"}</text>
        <path d="${pathD}" fill="none" stroke="#0284c7" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        ${dots}
      </svg>
    `;
  }

  function updateHud(pos, wp) {
    const pct = Math.min(100, (vState.kmTraveled / vState.totalKm) * 100);
    document.getElementById("voyageProgressFill").style.width = `${pct.toFixed(1)}%`;
    document.getElementById("voyageKmText").textContent = `${vState.kmTraveled.toFixed(1)} / ${vState.totalKm} km (${pct.toFixed(0)}%)`;
    document.getElementById("voyageWaypointText").textContent = wp.desc;
    document.getElementById("voyageCoordText").textContent = `${pos.lat.toFixed(6)}, ${pos.lng.toFixed(6)}`;
    document.getElementById("voyageTempText").textContent = `${vState.temp.toFixed(1)} °C`;
    document.getElementById("voyageHumText").textContent = `${vState.hum.toFixed(1)} %`;
    document.getElementById("voyageBufferText").textContent = `${vState.offlineBuffer.length} leitura(s)`;
    document.getElementById("voyageTxCount").textContent = `${vState.syncedTxCount} ancoradas`;

    const avgSpd = 20.5;
    const elapsedH = vState.kmTraveled / avgSpd;
    const remH = Math.max(0, (vState.totalKm - vState.kmTraveled) / avgSpd);
    const etaEl = document.getElementById("voyageEtaText");
    if (etaEl) etaEl.textContent = `${elapsedH.toFixed(1)} h · ETA ${remH.toFixed(1)} h`;

    const spdEl = document.getElementById("voyageSpeedThiText");
    if (spdEl) {
      const lot = selectedLotObj();
      if (lot?.product_type === "bovino-vivo") {
        const thi = calcThi(vState.temp, vState.hum);
        spdEl.innerHTML = `20.5 km/h · <span style="color:${thi > 78 ? "var(--danger)" : "var(--ok)"};">ITU ${thi}</span>`;
      } else {
        spdEl.textContent = `20.5 km/h (11.1 nós)`;
      }
    }

    const connEl = document.getElementById("voyageConnText");
    if (wp.connectivity === "4g_porto") {
      connEl.innerHTML = `<span style="color:var(--ok);">4G / Porto Online</span>`;
    } else if (wp.connectivity === "lora_porto") {
      connEl.innerHTML = `<span style="color:var(--accent-river);">LoRa AU915 Porto</span>`;
    } else {
      connEl.innerHTML = `<span style="color:var(--warn);">Off-Grid (Flash Tag)</span>`;
    }
  }

  async function flushBufferToBlockchain(reasonLabel) {
    if (vState.pendingSync || vState.offlineBuffer.length === 0) return;
    const tag = selectedTagObj();
    if (!tag) return;

    const batch = vState.offlineBuffer.splice(0, vState.offlineBuffer.length);
    vState.pendingSync = true;
    document.getElementById("voyageBufferText").textContent = `Sincronizando (${batch.length})...`;

    try {
      const res = await fetch("/api/voyage/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tag_uid: tag.tag_uid,
          gateway_id: reasonLabel,
          readings: batch,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Falha ao sincronizar");

      vState.syncedTxCount += data.txCount || data.syncedCount;
      const alerts = (data.results || []).filter((r) => r.outcome === "alerta").length;
      const lastTx = data.txHash || data.results?.[data.results.length - 1]?.txHash || "";
      const merkleTag =
        data.mode === "merkle_batch"
          ? ` · <strong>Merkle Batch (${data.syncedCount}→1 TX, -${data.txSaved} TXs)</strong>`
          : "";
      addFeed(
        `<strong>${window.icon("anchor", 13)} Sync Store-and-Forward (${reasonLabel}):</strong> ${data.syncedCount} leitura(s) assinada(s)${merkleTag}${alerts ? ` · <strong>${alerts} alerta(s)</strong>` : ""}. <span class="mono">${lastTx ? lastTx.slice(0, 12) + "…" : ""}</span>`,
        alerts ? "warn" : ""
      );
      if (typeof window.loadAll === "function") window.loadAll();
    } catch (err) {
      // Devolve ao buffer em caso de erro temporário
      vState.offlineBuffer.unshift(...batch);
      addFeed(`<strong>Erro ao sincronizar:</strong> ${err.message}`, "danger");
    } finally {
      vState.pendingSync = false;
      document.getElementById("voyageBufferText").textContent = `${vState.offlineBuffer.length} leitura(s)`;
      document.getElementById("voyageTxCount").textContent = `${vState.syncedTxCount} ancoradas`;
    }
  }

  async function anchorPortCheckpoint(portName, pos, isArrival = false) {
    const lot = selectedLotObj();
    if (!lot) return;
    try {
      const res = await fetch("/api/voyage/port-event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lot_code: lot.code,
          port_name: portName,
          event_type: isArrival ? "receiving" : "shipping",
          vessel_name: "B/M Amazônia Bio I",
          lat: pos.lat,
          lng: pos.lng,
          notes: isArrival
            ? `Chegada fluvial concluída no Porto de ${portName} (~1.015 km percorridos desde Óbidos).`
            : `Escala fluvial registrada no Porto de ${portName} (km ${vState.kmTraveled.toFixed(0)}).`,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        vState.syncedTxCount += 1;
        addFeed(
          `<strong>${window.icon("mapPin", 13)} Marco EPCIS · Porto de ${portName}:</strong> Evento <code>${isArrival ? "receiving" : "shipping"}</code> ancorado. <span class="mono">${data.txHash.slice(0, 12)}…</span>`,
          "river"
        );
      }
    } catch {}
  }

  function recordSensorSample(pos, wp, forced = false) {
    const lot = selectedLotObj();
    const isAcai = lot?.product_type === "acai-congelado";

    // Evolução física realista
    if (vState.injectFlags.rain) {
      vState.hum = Number((79.5 + Math.random() * 6).toFixed(1));
      vState.temp = Number((28.4 + Math.random() * 1.5).toFixed(1));
      vState.injectFlags.rain = false;
    } else if (vState.injectFlags.heat) {
      vState.temp = Number((33.5 + Math.random() * 2.0).toFixed(1));
      vState.hum = Number((82.0 + Math.random() * 5.0).toFixed(1)); // ITU ~ 88 (> 78 estresse termico!)
      vState.injectFlags.heat = false;
    } else if (vState.injectFlags.freezer) {
      vState.temp = Number((-12.5 + Math.random() * 2.5).toFixed(1));
      vState.hum = 89.0;
      vState.injectFlags.freezer = false;
    } else {
      vState.temp = isAcai
        ? Number((-21.8 + (Math.random() - 0.5) * 1.6).toFixed(1))
        : lot?.product_type === "bovino-vivo"
        ? Number((25.8 + (Math.random() - 0.5) * 1.6).toFixed(1))
        : Number((27.6 + (Math.random() - 0.5) * 2.2).toFixed(1));
      vState.hum = isAcai
        ? Number((85 + Math.random() * 4).toFixed(1))
        : lot?.product_type === "bovino-vivo"
        ? Number((72.0 + (Math.random() - 0.5) * 5).toFixed(1))
        : Number((64.5 + (Math.random() - 0.5) * 6).toFixed(1));
    }

    if (vState.injectFlags.seal) {
      vState.sealIntact = false;
      vState.injectFlags.seal = false;
    }

    const sample = {
      measured_at: new Date(vState.simClockMs).toISOString(),
      temperature_c: vState.temp,
      humidity_pct: vState.hum,
      battery_mv: Math.max(2550, 2980 - Math.floor(vState.kmTraveled / 80)),
      seal_intact: vState.sealIntact,
      lat: Number(pos.lat.toFixed(6)),
      lng: Number(pos.lng.toFixed(6)),
      voyage_km: Number(vState.kmTraveled.toFixed(1)),
      location_label: wp.port ? `Porto de ${wp.port}` : wp.desc,
    };

    vState.offlineBuffer.push(sample);
    vState.sparkPoints.push({ t: sample.temperature_c, ur: sample.humidity_pct });
    if (vState.sparkPoints.length > 28) vState.sparkPoints.shift();
    renderSparkline();

    if (wp.connectivity === "offgrid_rio" && !forced) {
      addFeed(
        `${window.icon("wifiOff", 13)} <strong>Off-Grid (${wp.desc}):</strong> leitura gravada na flash da tag (T=${sample.temperature_c}°C, UR=${sample.humidity_pct}%). Buffer: <strong>${vState.offlineBuffer.length}</strong>.`
      );
    } else {
      const gwLabel = wp.port ? `GW-PORTO-${wp.port.toUpperCase()}` : "GW-LORA-FLUVIAL";
      flushBufferToBlockchain(gwLabel);
    }
  }

  function stepSimulation() {
    if (!vState.running || !routeData) return;
    const wps = routeData.waypoints;
    if (vState.segIdx >= wps.length - 1) {
      finishVoyage();
      return;
    }

    const speedMul = Number(document.getElementById("voyageSpeedSelect")?.value || 5);
    const a = wps[vState.segIdx];
    const b = wps[vState.segIdx + 1];
    const segDist = Math.max(1, haversineKm(a, b));

    // Avanço suave proporcional à velocidade selecionada
    const kmStep = 1.6 * speedMul;
    const dtT = kmStep / segDist;
    vState.segT += dtT;

    const actualKmDelta = Math.min(kmStep, segDist * (1 - (vState.segT - dtT)));
    vState.kmTraveled = Math.min(vState.totalKm, vState.kmTraveled + actualKmDelta);
    // Tempo simulado realista: barco regional navega a ~20.5 km/h
    vState.simClockMs += (actualKmDelta / 20.5) * 3600 * 1000;

    if (vState.segT >= 1) {
      vState.segT = 0;
      vState.segIdx += 1;
    }

    const curA = wps[Math.min(vState.segIdx, wps.length - 1)];
    const curB = wps[Math.min(vState.segIdx + 1, wps.length - 1)];
    const pos = {
      lat: curA.lat + (curB.lat - curA.lat) * vState.segT,
      lng: curA.lng + (curB.lng - curA.lng) * vState.segT,
    };

    const heading = curA === curB ? 90 : calcHeadingDeg(curA, curB);
    boatMarker.setLatLng([pos.lat, pos.lng]);
    boatMarker.setIcon(
      L.divIcon({
        html: createBoatSvg(heading),
        className: "",
        iconSize: [40, 40],
        iconAnchor: [20, 20],
      })
    );

    const trailCoords = trailLine.getLatLngs();
    trailCoords.push([pos.lat, pos.lng]);
    trailLine.setLatLngs(trailCoords);

    // Amostragem de telemetria a cada ~42 km de navegação
    if (vState.kmTraveled - vState.lastSampleKm >= 42) {
      vState.lastSampleKm = vState.kmTraveled;
      recordSensorSample(pos, curA);
    }

    // Chegada em portos importantes -> descarrega buffer e ancora evento EPCIS
    if (curA.port && !vState.visitedPorts.has(curA.port)) {
      vState.visitedPorts.add(curA.port);
      if (["Óbidos", "Santarém", "Breves", "Belém"].includes(curA.port)) {
        anchorPortCheckpoint(curA.port, curA, curA.port === "Belém");
      }
      if (vState.offlineBuffer.length > 0 && curA.connectivity !== "offgrid_rio") {
        flushBufferToBlockchain(`GW-PORTO-${curA.port.toUpperCase()}`);
      }
    }

    updateHud(pos, curA);

    if (vState.segIdx >= wps.length - 1) {
      finishVoyage();
    }
  }

  function dropAlertPin(pos, title, detail, severity = "warn") {
    if (!map) return;
    const bg = severity === "danger" ? "#be123c" : "#d97706";
    const marker = L.marker([pos.lat, pos.lng], {
      zIndexOffset: 800,
      icon: L.divIcon({
        html: `<div style="width:24px;height:24px;border-radius:50%;background:${bg};border:2.5px solid #fff;box-shadow:0 3px 8px rgba(0,0,0,0.32);display:flex;align-items:center;justify-content:center;color:#fff;">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
        </div>`,
        className: "",
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      }),
    })
      .addTo(map)
      .bindPopup(`<strong>${title}</strong><br/><span style="font-size:12px;">${detail}<br/>Km ${vState.kmTraveled.toFixed(1)} · (${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)})</span>`);
    vState.alertMarkers.push(marker);
    vState.alertPins.push({
      lat: Number(pos.lat.toFixed(6)),
      lng: Number(pos.lng.toFixed(6)),
      km: Number(vState.kmTraveled.toFixed(1)),
      title,
      detail,
      severity,
      at: new Date(vState.simClockMs).toISOString(),
    });
  }

  async function saveVoyageHistory() {
    const lot = selectedLotObj();
    const tag = selectedTagObj();
    if (!lot || !tag) return;
    try {
      const trail = trailLine ? trailLine.getLatLngs().filter((_, i) => i % 4 === 0).map((ll) => [ll.lat, ll.lng]) : [];
      const durH = Number((vState.kmTraveled / 20.5).toFixed(1));
      const compliance = vState.sparkPoints.length
        ? Number((((vState.sparkPoints.length - vState.alertPins.length) / vState.sparkPoints.length) * 100).toFixed(1))
        : 100;
      await fetch("/api/voyage/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lot_code: lot.code,
          tag_uid: tag.tag_uid,
          vessel_name: lot.product_type === "bovino-vivo" ? "Balsa Boiadeira Tapajós Express" : "B/M Amazônia Bio I",
          route_name: lot.product_type === "bovino-vivo" ? "Óbidos → Vila do Conde (Barcarena)" : "Óbidos → Belém",
          km_traveled: Number(vState.kmTraveled.toFixed(1)),
          avg_speed_kmh: 20.5,
          duration_hours: durH,
          estimated_hours: 49.5,
          delay_hours: Number((durH - 49.5).toFixed(1)),
          compliance_pct: Math.max(0, compliance),
          tx_count: vState.syncedTxCount,
          trail_points: trail,
          alert_pins: vState.alertPins,
        }),
      });
      loadSavedVoyages();
      if (typeof window.loadAnalytics === "function") window.loadAnalytics();
    } catch {}
  }

  async function loadSavedVoyages() {
    const box = document.getElementById("savedVoyagesBox");
    if (!box) return;
    try {
      const res = await fetch("/api/voyage/history");
      const data = await res.json();
      const list = data.voyages || [];
      if (!list.length) {
        box.innerHTML = `<div class="muted" style="font-size:0.78rem;">Nenhuma viagem concluída salva ainda. Conclua uma viagem até Belém para gravar o histórico.</div>`;
        return;
      }
      box.innerHTML =
        `<div style="font-size:0.76rem;font-weight:700;margin-bottom:6px;color:var(--muted);">VIAGENS CONCLUÍDAS SALVAS (${list.length})</div>` +
        list
          .slice(0, 4)
          .map(
            (v) =>
              `<div style="display:flex;justify-content:space-between;align-items:center;font-size:0.78rem;padding:5px 0;border-bottom:1px solid var(--border);">
                <span><strong>${v.lot_code}</strong> · ${v.km_traveled} km · ${(v.alert_pins || []).length} alerta(s)</span>
                <a class="btn btn-outline btn-sm" href="/lote.html?code=${encodeURIComponent(v.lot_code)}" target="_blank">Ver Passaporte</a>
              </div>`
          )
          .join("");
    } catch {}
  }

  function finishVoyage() {
    vState.running = false;
    clearInterval(vState.timer);
    const lastWp = routeData.waypoints[routeData.waypoints.length - 1];
    if (!vState.visitedPorts.has("Belém")) {
      vState.visitedPorts.add("Belém");
      anchorPortCheckpoint("Belém", lastWp, true);
    }
    recordSensorSample(lastWp, lastWp, true);
    updateHud(lastWp, lastWp);
    saveVoyageHistory();

    document.getElementById("btnVoyagePlay").disabled = false;
    document.getElementById("btnVoyagePause").disabled = true;
    document.getElementById("voyageStatusBadge").innerHTML = `${window.icon("checkCircle", 13)} Atracado em Belém`;
    document.getElementById("voyageStatusBadge").className = "badge badge-ok";
    if (typeof window.toast === "function") {
      window.toast("Viagem fluvial Óbidos → Belém concluída e ancorada na blockchain!");
    }
  }

  function resetVoyage() {
    vState.running = false;
    clearInterval(vState.timer);
    vState.segIdx = 0;
    vState.segT = 0;
    vState.kmTraveled = 0;
    vState.simClockMs = Date.now() + 4 * 3600 * 1000;
    vState.lastSampleKm = -999;
    vState.offlineBuffer = [];
    vState.syncedTxCount = 0;
    vState.visitedPorts = new Set();
    vState.sparkPoints = [];
    vState.alertMarkers.forEach((m) => map && map.removeLayer(m));
    vState.alertMarkers = [];
    vState.alertPins = [];
    vState.sealIntact = true;
    vState.injectFlags = { rain: false, freezer: false, seal: false };

    if (routeData && boatMarker && trailLine) {
      const start = routeData.waypoints[0];
      const next = routeData.waypoints[1];
      boatMarker.setLatLng([start.lat, start.lng]);
      boatMarker.setIcon(
        L.divIcon({
          html: createBoatSvg(calcHeadingDeg(start, next)),
          className: "",
          iconSize: [40, 40],
          iconAnchor: [20, 20],
        })
      );
      trailLine.setLatLngs([[start.lat, start.lng]]);
      updateHud(start, start);
      map.fitBounds(plannedLine.getBounds(), { padding: [26, 26] });
    }

    document.getElementById("btnVoyagePlay").disabled = false;
    document.getElementById("btnVoyagePause").disabled = true;
    document.getElementById("voyageStatusBadge").innerHTML = `${window.icon("anchor", 13)} Atracado em Óbidos`;
    document.getElementById("voyageStatusBadge").className = "badge badge-river";
    document.getElementById("voyageFeed").innerHTML = `<div class="feed-item river"><strong>Embarcação posicionada no Porto de Óbidos.</strong> Pronto para iniciar a navegação de 1.015 km até Belém.</div>`;
    renderSparkline();
  }

  async function initVoyageMap() {
    if (initialized) {
      if (map) setTimeout(() => map.invalidateSize(), 120);
      return;
    }
    initialized = true;

    const res = await fetch("/api/voyage/route");
    routeData = await res.json();
    vState.totalKm = routeData.totalKm;

    const wps = routeData.waypoints;
    const latlngs = wps.map((w) => [w.lat, w.lng]);

    map = L.map("voyageMap", { zoomControl: true }).setView([-1.8, -52.0], 7);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 16,
      attribution: "&copy; OpenStreetMap",
    }).addTo(map);

    // Rota planejada (tracejada azul rio)
    plannedLine = L.polyline(latlngs, {
      color: "#0284c7",
      weight: 3.2,
      opacity: 0.65,
      dashArray: "7 7",
    }).addTo(map);

    // Trilha percorrida (esmeralda sólida)
    trailLine = L.polyline([[wps[0].lat, wps[0].lng]], {
      color: "#0f764a",
      weight: 4.5,
      opacity: 0.95,
    }).addTo(map);

    // Marcadores de portos + halos de cobertura 4G/LoRa
    wps.forEach((w, idx) => {
      if (w.port) {
        const isEnd = idx === 0 || idx === wps.length - 1;
        L.circle([w.lat, w.lng], {
          radius: w.connectivity === "4g_porto" ? 26000 : 18000,
          color: w.connectivity === "4g_porto" ? "#0f764a" : "#0284c7",
          weight: 1,
          fillOpacity: 0.12,
        }).addTo(map);

        L.marker([w.lat, w.lng], {
          icon: L.divIcon({
            html: createPortPinSvg(isEnd),
            className: "",
            iconSize: [22, 22],
            iconAnchor: [11, 11],
          }),
        })
          .addTo(map)
          .bindPopup(
            `<strong>Porto de ${w.port}</strong><br/><span style="font-size:12px;">${w.desc}<br/>Km ${w.km} · ${w.connectivity === "4g_porto" ? "Cobertura 4G" : "Gateway LoRa AU915"}</span>`
          );
      }
    });

    // Marcador SVG do Barco Regional
    boatMarker = L.marker([wps[0].lat, wps[0].lng], {
      zIndexOffset: 1000,
      icon: L.divIcon({
        html: createBoatSvg(calcHeadingDeg(wps[0], wps[1])),
        className: "",
        iconSize: [40, 40],
        iconAnchor: [20, 20],
      }),
    })
      .addTo(map)
      .bindPopup("<strong>B/M Amazônia Bio I</strong><br/>Rota Óbidos → Belém");

    map.fitBounds(plannedLine.getBounds(), { padding: [26, 26] });
    updateHud(wps[0], wps[0]);

    document.getElementById("btnVoyagePlay").addEventListener("click", () => {
      if (!selectedTagObj()) {
        return window.toast("Vincule uma tag simulada a um lote antes de iniciar a viagem.");
      }
      if (vState.segIdx >= routeData.waypoints.length - 1) resetVoyage();
      vState.running = true;
      document.getElementById("btnVoyagePlay").disabled = true;
      document.getElementById("btnVoyagePause").disabled = false;
      document.getElementById("voyageStatusBadge").innerHTML = `${window.icon("ship", 13)} Navegando no Amazonas`;
      document.getElementById("voyageStatusBadge").className = "badge badge-ok";
      clearInterval(vState.timer);
      vState.timer = setInterval(stepSimulation, 240);
    });

    document.getElementById("btnVoyagePause").addEventListener("click", () => {
      vState.running = false;
      clearInterval(vState.timer);
      document.getElementById("btnVoyagePlay").disabled = false;
      document.getElementById("btnVoyagePause").disabled = true;
      document.getElementById("voyageStatusBadge").innerHTML = `${window.icon("pause", 13)} Pausado`;
      document.getElementById("voyageStatusBadge").className = "badge badge-warn";
    });

    document.getElementById("btnVoyageReset").addEventListener("click", resetVoyage);
    loadSavedVoyages();
  }

  window.initVoyageMap = initVoyageMap;

  window.voyageInject = function (kind) {
    if (!routeData) return;
    if (kind === "rain") {
      vState.injectFlags.rain = true;
      addFeed(`${window.icon("cloudRain", 13)} <strong>Chuva intensa injetada!</strong> Próxima leitura registrará umidade &gt; 75% (risco aflatoxina).`, "warn");
    } else if (kind === "heat") {
      vState.injectFlags.heat = true;
      addFeed(`${window.icon("thermometer", 13)} <strong>Calor excessivo na balsa boiadeira!</strong> Próxima leitura registrará ITU &gt; 78 (estresse térmico bovino).`, "warn");
    } else if (kind === "freezer") {
      vState.injectFlags.freezer = true;
      addFeed(`${window.icon("thermometer", 13)} <strong>Falha no gerador do freezer injetada!</strong> Temperatura subirá acima de &minus;18°C.`, "warn");
    } else if (kind === "seal") {
      vState.injectFlags.seal = true;
      addFeed(`${window.icon("unlock", 13)} <strong>Violação de lacre injetada no porão!</strong> Reed switch gravará <code>seal_intact = false</code>.`, "danger");
    }
    const wps = routeData.waypoints;
    const wp = wps[Math.min(vState.segIdx, wps.length - 1)];
    const pos = boatMarker ? boatMarker.getLatLng() : wp;
    if (kind === "rain") {
      dropAlertPin(pos, "Alerta Aflatoxina (Chuva)", "Umidade > 75% detectada no porão", "warn");
    } else if (kind === "heat") {
      dropAlertPin(pos, "Estresse Térmico Bovino (ITU > 78)", "Ventilação/hidratação necessária na balsa", "warn");
    } else if (kind === "freezer") {
      dropAlertPin(pos, "Quebra da Cadeia Fria", "Temperatura > -18°C no freezer do barco", "warn");
    } else if (kind === "seal") {
      dropAlertPin(pos, "Lacre Físico Violado", "Reed switch registrou abertura no porão", "danger");
    }
    vState.simClockMs += 15 * 60 * 1000;
    recordSensorSample({ lat: pos.lat, lng: pos.lng }, wp, false);
    updateHud({ lat: pos.lat, lng: pos.lng }, wp);
  };

  window.voyageForceSync = function () {
    if (vState.offlineBuffer.length === 0) {
      if (!routeData) return;
      const wp = routeData.waypoints[Math.min(vState.segIdx, routeData.waypoints.length - 1)];
      const pos = boatMarker ? boatMarker.getLatLng() : wp;
      vState.simClockMs += 15 * 60 * 1000;
      recordSensorSample({ lat: pos.lat, lng: pos.lng }, wp, true);
      return;
    }
    flushBufferToBlockchain("GW-STARLINK-BARCO-01");
  };
})();
