# Firmware da Tag de Baixo Consumo (`rastroverde_tag.ino`)

Firmware de referência para **Seeed XIAO nRF52840** (ou **XIAO ESP32-C3**) com sensor **Sensirion SHT40** e **lacre físico (reed switch / laço condutivo)**.

## Integração direta com a Plataforma Web
1. **Web Bluetooth (BLE GATT):** expõe o serviço `19b10000-e8f2-537e-4f6c-d104768a1214` lido diretamente pelo botão **"Conectar Tag BLE Real (nRF52)"** na aba *Hardware & Tags* da plataforma PWA.
2. **Protocolo Binário de 24 bytes (LoRa AU915):** cada leitura é empacotada em exatamente 24 bytes Big-Endian (cabe com folga no limite de 51 bytes do LoRa SF10–SF12) e decodificada por `POST /api/hardware/gateway/binary`.
3. **Próximo passo no hardware final:** adicionar assinatura ECDSA `secp256k1` via `micro-ecc` ou `ATECC608B` + modo `System ON Sleep` no Zephyr/nRF Connect SDK para atingir ~7 µA médios (validados em bancada com PPK2/INA219).
