function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function shortHash(h) {
  return h ? `${h.slice(0, 12)}…${h.slice(-8)}` : "—";
}

document.getElementById("passLogo").innerHTML = window.ICONS.logo;
document.getElementById("backBtn").innerHTML = `${window.icon("arrowLeft", 14)} Voltar ao Painel`;

async function initPassport() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const root = document.getElementById("passportRoot");

  if (!code) {
    root.innerHTML = `<div class="banner banner-danger">${window.icon("alertTriangle", 16)} Informe <code>?code=CODIGO_DO_LOTE</code> na URL.</div>`;
    return;
  }

  try {
    const [detailRes, auditRes] = await Promise.all([
      fetch(`/api/lots/${encodeURIComponent(code)}`),
      fetch(`/api/lots/${encodeURIComponent(code)}/audit`),
    ]);
    if (!detailRes.ok) throw new Error("Lote não encontrado.");
    const detail = await detailRes.json();
    const audit = await auditRes.json();
    const { lot, events, telemetry, rule, voyages = [] } = detail;

    const ok = audit.overallStatus === "INTEGRO";
    const statusBanner = ok
      ? `<div class="banner banner-ok">
          <div style="display:flex;align-items:center;gap:10px;">
            ${window.icon("shieldCheck", 22)}
            <div>
              <strong>AUTENTICIDADE VERIFICADA NA BLOCKCHAIN</strong>
              <div style="font-size:0.84rem;">Todos os ${audit.onchainEventCount} eventos e leituras de sensores batem com os hashes imutáveis no smart contract Rastreio.sol.</div>
            </div>
          </div>
          <span class="badge badge-ok">${window.icon("checkCircle", 13)} 100% ÍNTEGRO</span>
        </div>`
      : `<div class="banner banner-danger">
          <div style="display:flex;align-items:center;gap:10px;">
            ${window.icon("shieldAlert", 22)}
            <div>
              <strong>ALERTA DE INTEGRIDADE: ADULTERAÇÃO DETECTADA</strong>
              <div style="font-size:0.84rem;">${audit.tamperedCount} registro(s) divergem do hash gravado na blockchain!</div>
            </div>
          </div>
          <span class="badge badge-danger">${window.icon("xCircle", 13)} DIVERGENTE</span>
        </div>`;

    const auditMap = new Map(audit.events.map((e) => [e.eventId, e]));

    root.innerHTML = `
      ${statusBanner}
      <div class="grid-2">
        <div class="card">
          <div class="card-head">
            <h3>${window.icon("box", 18)} ${escapeHtml(lot.code)}</h3>
            <span class="badge badge-ok">${escapeHtml(lot.status.toUpperCase())}</span>
          </div>
          <p><strong>Produto:</strong> ${escapeHtml(lot.product_label)}</p>
          <p><strong>Origem (Território):</strong> ${escapeHtml(lot.origin_community)}</p>
          <p><strong>Geolocalização EUDR:</strong> <span class="mono">${Number(lot.origin_lat).toFixed(6)}, ${Number(lot.origin_lng).toFixed(6)}</span> · Área: ${lot.origin_area_ha} ha</p>
          <p><strong>Peso do Lote:</strong> ${lot.weight_kg} kg ${lot.animal_count ? `· <strong>${lot.animal_count} cabeças</strong> (${(lot.ear_tags || []).length} brincos SRBIPA)` : ""}</p>
          ${lot.car_code ? `<p><strong>CAR (SICAR):</strong> <span class="mono">${escapeHtml(lot.car_code)}</span></p>` : ""}
          ${lot.gta_number ? `<p><strong>GTA (ADEPARÁ):</strong> <span class="mono">${escapeHtml(lot.gta_number)}</span></p>` : ""}
          ${lot.export_destination ? `<p><strong>Destino Exportação:</strong> ${escapeHtml(lot.export_destination)}</p>` : ""}
          <p><strong>Hash da Origem On-Chain:</strong> <span class="mono">${shortHash(lot.origin_hash)}</span></p>
          ${lot.origin_polygon ? `<p><span class="badge badge-ok">${window.icon("mapPin", 12)} Polígono GeoJSON EUDR (> 4 ha) verificado</span></p>` : ""}
          ${lot.parent_codes && lot.parent_codes.length ? `<p><strong>Lotes de Origem (Transformação):</strong> ${lot.parent_codes.map(escapeHtml).join(", ")}</p>` : ""}
          ${rule ? `<p class="muted" style="margin-top:8px;"><strong>Critério de Qualidade:</strong> ${escapeHtml(rule.alertNote)}</p>` : ""}
          <div class="actions" style="margin-top:12px;">
            <a class="btn btn-primary btn-sm" href="/api/lots/${encodeURIComponent(lot.code)}/export-report" target="_blank">${window.icon("fileText", 14)} Certificado Exportação (PDF)</a>
            <a class="btn btn-outline btn-sm" href="/api/lots/${encodeURIComponent(lot.code)}/eudr-export" target="_blank">${window.icon("download", 14)} Dossiê EUDR (JSON)</a>
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <h3>${window.icon("ship", 18)} Mapa da Trajetória Fluvial (Amazônia)</h3>
          </div>
          <div id="map"></div>
        </div>
      </div>

      ${
        (lot.indirect_suppliers || []).length
          ? `<div class="card">
              <div class="card-head"><h3>${window.icon("shieldCheck", 18)} Cadeia de Fornecedores Indiretos (Combate à Lavagem de Gado · Selo Verde)</h3></div>
              <div class="table-wrap"><table>
                <thead><tr><th>Fase</th><th>Fazenda / Propriedade</th><th>CAR (SICAR)</th><th>Status Ambiental</th></tr></thead>
                <tbody>
                  ${lot.indirect_suppliers
                    .map(
                      (s) => `<tr>
                        <td><strong>${escapeHtml(s.stage)}</strong></td>
                        <td>${escapeHtml(s.farm)}</td>
                        <td class="mono">${escapeHtml(s.car)}</td>
                        <td><span class="badge badge-ok">${window.icon("checkCircle", 12)} ${escapeHtml(s.status || "REGULAR")}</span></td>
                      </tr>`
                    )
                    .join("")}
                </tbody>
              </table></div>
            </div>`
          : ""
      }

      ${
        voyages.length
          ? `<div class="card">
              <div class="card-head"><h3>${window.icon("clock", 18)} Resumo da Viagem Fluvial &amp; SLA Logístico</h3></div>
              <div class="table-wrap"><table>
                <thead><tr><th>Rota</th><th>Embarcação</th><th>Distância</th><th>Tempo Real vs Previsto</th><th>Velocidade Média</th><th>Conformidade Carga</th></tr></thead>
                <tbody>
                  ${voyages
                    .map(
                      (v) => `<tr>
                        <td><strong>${escapeHtml(v.route_name)}</strong></td>
                        <td>${escapeHtml(v.vessel_name)}</td>
                        <td>${v.km_traveled} km</td>
                        <td><strong>${v.duration_hours} h</strong> (prev. ${v.estimated_hours} h)</td>
                        <td>${v.avg_speed_kmh} km/h (${(v.avg_speed_kmh / 1.852).toFixed(1)} nós)</td>
                        <td><span class="badge ${v.compliance_pct >= 90 ? "badge-ok" : "badge-warn"}">${v.compliance_pct}%</span></td>
                      </tr>`
                    )
                    .join("")}
                </tbody>
              </table></div>
            </div>`
          : ""
      }

      <div class="card">
        <div class="card-head">
          <h3>${window.icon("cpu", 18)} Telemetria Assinada por Hardware de Baixo Consumo (${telemetry.length} leituras)</h3>
        </div>
        ${
          telemetry.length
            ? `<div class="table-wrap"><table>
                <thead><tr><th>Medido em</th><th>Tag</th><th>Temp.</th><th>Umidade</th><th>Lacre</th><th>Bateria</th><th>Gateway</th><th>Validação (5 Camadas)</th></tr></thead>
                <tbody>
                  ${telemetry
                    .map(
                      (t) => `<tr>
                        <td>${new Date(t.measured_at).toLocaleString("pt-BR")}</td>
                        <td><strong>${escapeHtml(t.tag_uid)}</strong> (#${t.nonce})</td>
                        <td>${t.temperature_c} °C</td>
                        <td>${t.humidity_pct} %</td>
                        <td><span class="badge ${t.seal_intact ? "badge-ok" : "badge-danger"}">${window.icon(t.seal_intact ? "lock" : "unlock", 12)} ${t.seal_intact ? "INTACTO" : "VIOLADO"}</span></td>
                        <td>${t.battery_mv} mV</td>
                        <td>${escapeHtml(t.gateway_id)}${t.merkle_root ? `<div><span class="badge badge-river">${window.icon("layers", 11)} Merkle Proof (${(t.merkle_proof || []).length})</span></div>` : ""}</td>
                        <td><span class="badge ${t.validation_status === "validado" ? "badge-ok" : "badge-warn"}">${window.icon(t.validation_status === "validado" ? "checkCircle" : "alertTriangle", 12)} ${escapeHtml(t.validation_status.toUpperCase())}</span></td>
                      </tr>`
                    )
                    .join("")}
                </tbody>
              </table></div>`
            : `<p class="muted">Nenhuma leitura de sensor registrada para este lote.</p>`
        }
      </div>

      <div class="card">
        <div class="card-head">
          <h3>${window.icon("layers", 18)} Linha do Tempo EPCIS 2.0 &amp; Provas Criptográficas</h3>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>#</th><th>Evento</th><th>Ator / Dispositivo</th><th>Local</th><th>Hash On-Chain</th><th>Auditoria</th></tr></thead>
            <tbody>
              ${events
                .map((ev) => {
                  const a = auditMap.get(ev.id);
                  const match = a?.status === "INTEGRO";
                  return `<tr>
                    <td>#${ev.chain_index ?? "?"}</td>
                    <td><strong>${escapeHtml(ev.event_type)}</strong><div class="muted">${escapeHtml(ev.payload?.notes || ev.biz_step || "")}</div></td>
                    <td>${escapeHtml(ev.actor_name)}<div class="mono muted">${shortHash(ev.author_address)}</div></td>
                    <td>${escapeHtml(ev.location_name || "—")}</td>
                    <td class="mono">${shortHash(a?.onchainHash || ev.payload_hash)}</td>
                    <td><span class="badge ${match ? "badge-ok" : "badge-danger"}">${window.icon(match ? "checkCircle" : "xCircle", 12)} ${match ? "VERIFICADO" : "ADULTERADO"}</span></td>
                  </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;

    const points = [];
    if (lot.origin_lat != null && lot.origin_lng != null) {
      points.push({ lat: lot.origin_lat, lng: lot.origin_lng, label: `Origem: ${lot.origin_community}` });
    }
    for (const ev of events) {
      if (ev.lat != null && ev.lng != null) {
        points.push({ lat: ev.lat, lng: ev.lng, label: `${ev.event_type}: ${ev.location_name || ev.actor_name}` });
      }
    }

    if (typeof L !== "undefined" && points.length) {
      const map = L.map("map").setView([points[0].lat, points[0].lng], 8);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18,
        attribution: "&copy; OpenStreetMap",
      }).addTo(map);

      const latlngs = points.map((p) => [p.lat, p.lng]);
      points.forEach((p, idx) => {
        L.marker([p.lat, p.lng]).addTo(map).bindPopup(`<strong>${idx + 1}.</strong> ${escapeHtml(p.label)}`);
      });
      if (lot.origin_polygon && lot.origin_polygon.type === "Polygon") {
        L.geoJSON(lot.origin_polygon, {
          style: { color: "#0f764a", weight: 2.2, fillColor: "#10b981", fillOpacity: 0.22 },
        })
          .addTo(map)
          .bindPopup(`<strong>Polígono EUDR (${lot.origin_area_ha} ha)</strong><br/>Livre de desmatamento pós-31/12/2020`);
      }
      // Pins de alerta de viagens fluviais salvas
      for (const v of voyages) {
        for (const pin of v.alert_pins || []) {
          L.circleMarker([pin.lat, pin.lng], {
            radius: 7,
            color: "#fff",
            weight: 2,
            fillColor: pin.severity === "danger" ? "#be123c" : "#d97706",
            fillOpacity: 0.95,
          })
            .addTo(map)
            .bindPopup(`<strong>${escapeHtml(pin.title)}</strong><br/>${escapeHtml(pin.detail)} (Km ${pin.km})`);
          latlngs.push([pin.lat, pin.lng]);
        }
      }
      if (latlngs.length > 1) {
        L.polyline(latlngs, { color: "#0f764a", weight: 3.5 }).addTo(map);
        map.fitBounds(latlngs, { padding: [30, 30] });
      }
    }
  } catch (err) {
    root.innerHTML = `<div class="banner banner-danger">${window.icon("alertTriangle", 16)} ${escapeHtml(err.message)}</div>`;
  }
}

initPassport();
