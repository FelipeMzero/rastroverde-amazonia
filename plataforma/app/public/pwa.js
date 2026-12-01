// PWA Offline-First (Service Worker + IndexedDB Queue) + Web Bluetooth (nRF52840) + Web NFC (NTAG 424)
(function () {
  const DB_NAME = "rastroverde_offline";
  const STORE = "pending_events";
  const BLE_SERVICE_UUID = "19b10000-e8f2-537e-4f6c-d104768a1214";
  const BLE_CHAR_UUID = "19b10001-e8f2-537e-4f6c-d104768a1214";

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) {
          req.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function queueOfflineItem(item) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).add({ ...item, queuedAt: new Date().toISOString() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function listOfflineQueue() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteOfflineItem(id) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function refreshOfflineBadge() {
    const el = document.getElementById("pwaQueueCount");
    if (!el) return;
    try {
      const items = await listOfflineQueue();
      el.textContent = `${items.length} pendente(s) no IndexedDB`;
    } catch {
      el.textContent = "IndexedDB indisponível";
    }
  }

  window.pwaQueueDemoEvent = async function () {
    const lotSel = document.getElementById("eventLotSelect");
    const lotCode = lotSel?.value || window.state?.lots?.[0]?.code;
    if (!lotCode) return window.toast("Crie um lote primeiro.");
    await queueOfflineItem({
      endpoint: `/api/lots/${encodeURIComponent(lotCode)}/events`,
      body: {
        event_type: "storing",
        biz_step: "storing",
        location_name: "Comunidade Off-Grid (Fila IndexedDB)",
        notes: `Evento capturado offline no celular em ${new Date().toLocaleTimeString("pt-BR")} e sincronizado posteriormente.`,
      },
    });
    await refreshOfflineBadge();
    window.toast("Evento salvo localmente no IndexedDB (modo offline)!");
  };

  window.pwaFlushQueue = async function () {
    const items = await listOfflineQueue();
    if (!items.length) return window.toast("Fila offline já está vazia.");
    let synced = 0;
    for (const item of items) {
      try {
        await window.api(item.endpoint, {
          method: "POST",
          body: JSON.stringify(item.body),
        });
        await deleteOfflineItem(item.id);
        synced++;
      } catch (err) {
        window.toast(`Falha ao sincronizar item #${item.id}: ${err.message}`);
        break;
      }
    }
    await refreshOfflineBadge();
    if (synced > 0) {
      window.toast(`${synced} evento(s) da fila IndexedDB sincronizados na blockchain!`);
      if (typeof window.loadAll === "function") window.loadAll();
    }
  };

  // Web Bluetooth API real para ler placas nRF52840 / ESP32 (firmware/rastroverde_tag.ino)
  window.connectBleTag = async function () {
    const out = document.getElementById("pwaHardwareOut");
    if (!navigator.bluetooth) {
      out.innerHTML = `<div class="banner banner-warn"><div><strong>Web Bluetooth indisponível neste navegador.</strong> Use Chrome/Edge (Android ou Desktop com Bluetooth) em HTTPS ou localhost para conectar diretamente à placa nRF52840.</div></div>`;
      return;
    }
    try {
      out.innerHTML = `<p class="muted">Procurando tags RastroVerde BLE (Service ${BLE_SERVICE_UUID})...</p>`;
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [BLE_SERVICE_UUID] }, { namePrefix: "RastroVerde" }],
        optionalServices: [BLE_SERVICE_UUID],
      });
      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(BLE_SERVICE_UUID);
      const char = await service.getCharacteristic(BLE_CHAR_UUID);
      const value = await char.readValue();
      const bytes = new Uint8Array(value.buffer);
      const hex = Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
      out.innerHTML = `<div class="banner banner-ok"><div><strong>Tag BLE conectada: ${device.name || device.id}</strong><div class="mono">Frame lido (${bytes.length}B): ${hex}</div></div></div>`;
    } catch (err) {
      out.innerHTML = `<div class="banner banner-warn"><div><strong>Conexão BLE cancelada ou sem placa física por perto:</strong> ${err.message}</div></div>`;
    }
  };

  // Web NFC API real para ler etiquetas NTAG 424 DNA no Chrome Android
  window.scanNfcTag = async function () {
    const out = document.getElementById("pwaHardwareOut");
    if (!("NDEFReader" in window)) {
      out.innerHTML = `<div class="banner banner-warn"><div><strong>Web NFC disponível apenas no Chrome para Android (HTTPS/localhost).</strong> Encoste uma etiqueta NTAG 424 DNA no celular para validar o código SUN/SDM.</div></div>`;
      return;
    }
    try {
      const ndef = new window.NDEFReader();
      await ndef.scan();
      out.innerHTML = `<div class="banner banner-river"><div><strong>Leitor NFC ativo!</strong> Encoste a etiqueta NTAG 424 DNA na traseira do celular...</div></div>`;
      ndef.onreading = ({ serialNumber, message }) => {
        const decoder = new TextDecoder();
        const records = [...message.records].map((r) => decoder.decode(r.data)).join(" | ");
        out.innerHTML = `<div class="banner banner-ok"><div><strong>NFC lido (UID ${serialNumber}):</strong> <span class="mono">${records}</span></div></div>`;
      };
    } catch (err) {
      out.innerHTML = `<div class="banner banner-danger"><div>Erro NFC: ${err.message}</div></div>`;
    }
  };

  window.addEventListener("online", () => {
    window.pwaFlushQueue();
  });

  window.refreshOfflineBadge = refreshOfflineBadge;
  document.addEventListener("DOMContentLoaded", refreshOfflineBadge);
})();
