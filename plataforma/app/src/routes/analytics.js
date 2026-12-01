const express = require("express");
const { pool } = require("../db");
const { buildAuditReport } = require("./lots");
const { PRODUCT_RULES, calcBovineThi } = require("../validator");

const router = express.Router();

/**
 * Painel analitico consolidado para:
 *  - Transportador (medias de tempo de viagem, velocidade media km/h e nos, atrasos, rotas)
 *  - Exportador / Pecuarista (prontidao EUDR / Selo Verde, fornecedores indiretos, ITU bovino, SLA)
 */
router.get("/overview", async (req, res, next) => {
  try {
    const [{ rows: lots }, { rows: voyages }, { rows: telemetry }, { rows: tags }] =
      await Promise.all([
        pool.query("SELECT * FROM lots ORDER BY created_at DESC"),
        pool.query("SELECT * FROM voyages ORDER BY started_at DESC"),
        pool.query("SELECT * FROM telemetry_readings ORDER BY measured_at DESC"),
        pool.query("SELECT * FROM hardware_tags"),
      ]);

    // 1) Metricas de Tempo de Viagem e Logistica Fluvial (para quem transporta e para quem exporta)
    const completedVoyages = voyages.filter((v) => Number(v.duration_hours) > 0);
    const avgTravelHours = completedVoyages.length
      ? Number((completedVoyages.reduce((a, v) => a + Number(v.duration_hours), 0) / completedVoyages.length).toFixed(1))
      : 49.5;
    const avgEstimatedHours = completedVoyages.length
      ? Number((completedVoyages.reduce((a, v) => a + Number(v.estimated_hours), 0) / completedVoyages.length).toFixed(1))
      : 49.5;
    const avgSpeedKmh = completedVoyages.length
      ? Number((completedVoyages.reduce((a, v) => a + Number(v.avg_speed_kmh), 0) / completedVoyages.length).toFixed(1))
      : 20.5;
    const avgSpeedKnots = Number((avgSpeedKmh / 1.852).toFixed(1));
    const avgDelayHours = completedVoyages.length
      ? Number((completedVoyages.reduce((a, v) => a + Number(v.delay_hours || 0), 0) / completedVoyages.length).toFixed(1))
      : 0;
    const totalKmNavigated = Number(
      voyages.reduce((a, v) => a + Number(v.km_traveled || 0), 0).toFixed(1)
    );

    // Agrupamento de tempo medio por rota fluvial
    const byRouteMap = new Map();
    for (const v of completedVoyages) {
      const key = v.route_name || `${v.origin_port} → ${v.destination_port}`;
      if (!byRouteMap.has(key)) {
        byRouteMap.set(key, { route: key, count: 0, totalHours: 0, totalEst: 0, totalKm: 0, totalSpeed: 0, totalComp: 0 });
      }
      const g = byRouteMap.get(key);
      g.count++;
      g.totalHours += Number(v.duration_hours);
      g.totalEst += Number(v.estimated_hours);
      g.totalKm += Number(v.km_traveled);
      g.totalSpeed += Number(v.avg_speed_kmh);
      g.totalComp += Number(v.compliance_pct ?? 100);
    }
    const routeAverages = [...byRouteMap.values()].map((g) => ({
      route: g.route,
      voyagesCount: g.count,
      avgKm: Number((g.totalKm / g.count).toFixed(0)),
      avgHours: Number((g.totalHours / g.count).toFixed(1)),
      estimatedHours: Number((g.totalEst / g.count).toFixed(1)),
      avgSpeedKmh: Number((g.totalSpeed / g.count).toFixed(1)),
      avgCompliancePct: Number((g.totalComp / g.count).toFixed(1)),
    }));

    // 2) Prontidao de Exportacao e Pecuaria por Lote (6 criterios objetivos!)
    const exportReadiness = [];
    let totalCattleHeads = 0;
    let totalIndirectFarms = 0;

    for (const lot of lots) {
      const lotTelemetry = telemetry.filter((t) => t.lot_code === lot.code);
      const lotTags = tags.filter((t) => t.lot_code === lot.code);
      const lotVoyages = voyages.filter((v) => v.lot_code === lot.code);
      const audit = await buildAuditReport(lot.code);

      const isLivestock = lot.product_type === "bovino-vivo" || lot.product_type === "carne-bovina-resfriada";
      if (lot.animal_count) totalCattleHeads += Number(lot.animal_count);
      const indirect = Array.isArray(lot.indirect_suppliers) ? lot.indirect_suppliers : [];
      totalIndirectFarms += indirect.length;

      const alertsCount = lotTelemetry.filter((t) => t.validation_status === "alerta").length;
      const compliancePct = lotTelemetry.length
        ? Number((((lotTelemetry.length - alertsCount) / lotTelemetry.length) * 100).toFixed(1))
        : 100;

      // Calcula ITU medio e maximo se for gado vivo
      let maxThi = null;
      if (lot.product_type === "bovino-vivo" && lotTelemetry.length) {
        const thisArr = lotTelemetry.map((t) => calcBovineThi(Number(t.temperature_c), Number(t.humidity_pct)));
        maxThi = Math.max(...thisArr);
      }

      const sealIntact = !lotTags.some((t) => t.seal_status === "violado");
      const eudrGeoOk = Number(lot.origin_area_ha) <= 4 || Boolean(lot.origin_polygon);
      const chainOk = audit?.overallStatus === "INTEGRO";
      const indirectOk = !isLivestock || (Boolean(lot.car_code) && indirect.every((s) => (s.status || "REGULAR") === "REGULAR"));
      const docsOk = !isLivestock || (Boolean(lot.gta_number) && (!lot.animal_count || (lot.ear_tags || []).length > 0));
      const telemetryOk = compliancePct >= 80;

      const checks = [
        { name: "Blockchain Íntegra", ok: chainOk },
        { name: "GeoJSON / EUDR", ok: eudrGeoOk },
        { name: "CAR & Indiretos", ok: indirectOk },
        { name: "Lacre Físico", ok: sealIntact },
        { name: "Telemetria/ITU", ok: telemetryOk },
        { name: isLivestock ? "GTA & SRBIPA" : "EPCIS 2.0", ok: docsOk },
      ];
      const passedCount = checks.filter((c) => c.ok).length;
      const score = Math.round((passedCount / checks.length) * 100);

      let readinessStatus = "APTO";
      if (!chainOk || !sealIntact || !eudrGeoOk || !indirectOk) {
        readinessStatus = "BLOQUEADO";
      } else if (!telemetryOk || !docsOk) {
        readinessStatus = "ATENCAO";
      }

      const avgLotVoyageHours = lotVoyages.length
        ? Number((lotVoyages.reduce((a, v) => a + Number(v.duration_hours), 0) / lotVoyages.length).toFixed(1))
        : null;

      exportReadiness.push({
        code: lot.code,
        productType: lot.product_type,
        productLabel: lot.product_label,
        isLivestock,
        originCommunity: lot.origin_community,
        weightKg: lot.weight_kg,
        animalCount: lot.animal_count,
        earTagsCount: (lot.ear_tags || []).length,
        carCode: lot.car_code,
        gtaNumber: lot.gta_number,
        indirectSuppliers: indirect,
        exportDestination: lot.export_destination || "Porto de Belém (PA)",
        hasPolygon: Boolean(lot.origin_polygon),
        areaHa: lot.origin_area_ha,
        readingsCount: lotTelemetry.length,
        alertsCount,
        compliancePct,
        maxThi,
        avgVoyageHours: avgLotVoyageHours,
        score,
        readinessStatus,
        checks,
      });
    }

    const totalTelemetry = telemetry.length;
    const totalAlerts = telemetry.filter((t) => t.validation_status === "alerta").length;
    const globalCompliancePct = totalTelemetry
      ? Number((((totalTelemetry - totalAlerts) / totalTelemetry) * 100).toFixed(1))
      : 100;

    res.json({
      logistics: {
        voyagesCount: voyages.length,
        avgTravelHours,
        avgEstimatedHours,
        avgSpeedKmh,
        avgSpeedKnots,
        avgDelayHours,
        totalKmNavigated,
        globalCompliancePct,
        routeAverages,
      },
      livestock: {
        livestockLotsCount: exportReadiness.filter((x) => x.isLivestock).length,
        totalCattleHeads,
        totalIndirectFarms,
        srbipaRuleNote: PRODUCT_RULES["bovino-vivo"].alertNote,
      },
      exportSummary: {
        totalLots: exportReadiness.length,
        aptoCount: exportReadiness.filter((x) => x.readinessStatus === "APTO").length,
        atencaoCount: exportReadiness.filter((x) => x.readinessStatus === "ATENCAO").length,
        bloqueadoCount: exportReadiness.filter((x) => x.readinessStatus === "BLOQUEADO").length,
      },
      lots: exportReadiness,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
