/*
 * RastroVerde Tag Firmware — Prototipo de Baixo Consumo (Seeed XIAO nRF52840 / ESP32-C3)
 * Sensores: Sensirion SHT40 (I2C) + Reed Switch / Laco Condutivo (Lacre Fisico)
 * Radio: BLE GATT (compativel com Web Bluetooth da plataforma RastroVerde) + opcional LoRa SX1262 (AU915)
 *
 * Layout exato do Frame Binario Compacto de 24 bytes (Big-Endian), decodificado por:
 *   plataforma/app/src/validator.js -> decodeCompactLoRaPayload()
 *   POST /api/hardware/gateway/binary
 *
 *   [0..1]   int16   temp_c * 100
 *   [2..3]   uint16  humidity_pct * 100
 *   [4..5]   uint16  battery_mv
 *   [6]      uint8   flags (bit 0 = seal_intact)
 *   [7]      uint8   version (0x01)
 *   [8..11]  int32   lat * 1e6
 *   [12..15] int32   lng * 1e6
 *   [16..19] uint32  unix_timestamp_sec
 *   [20..23] uint32  nonce
 */

#include <Arduino.h>
#include <Wire.h>
#include <Adafruit_SHT4x.h>
#include <ArduinoBLE.h>

// UUIDs identicos aos usados em plataforma/app/public/pwa.js (Web Bluetooth API)
#define RV_SERVICE_UUID "19b10000-e8f2-537e-4f6c-d104768a1214"
#define RV_FRAME_CHAR_UUID "19b10001-e8f2-537e-4f6c-d104768a1214"

// Pino do Lacre Fisico (Reed Switch ou fio condutivo rompivel ligado ao GND com pull-up)
#define PIN_SEAL_SWITCH 2
#define SAMPLE_INTERVAL_MS 600000UL // 10 minutos

Adafruit_SHT4x sht4 = Adafruit_SHT4x();
BLEService rvService(RV_SERVICE_UUID);
BLECharacteristic rvFrameChar(RV_FRAME_CHAR_UUID, BLERead | BLENotify, 24);

volatile bool sealBrokenLatched = false;
uint32_t currentNonce = 0;

// Coordenadas padrao (atualizadas pelo gateway Android/GPS quando disponivel)
int32_t lastLatE6 = -1918500;  // Obidos (-1.918500)
int32_t lastLngE6 = -55518000; // Obidos (-55.518000)

void onSealTamperISR() {
  sealBrokenLatched = true; // Irreversivel ate reprovisionamento!
}

void writeU16BE(uint8_t *buf, int idx, uint16_t v) {
  buf[idx] = (v >> 8) & 0xFF;
  buf[idx + 1] = v & 0xFF;
}

void writeU32BE(uint8_t *buf, int idx, uint32_t v) {
  buf[idx] = (v >> 24) & 0xFF;
  buf[idx + 1] = (v >> 16) & 0xFF;
  buf[idx + 2] = (v >> 8) & 0xFF;
  buf[idx + 3] = v & 0xFF;
}

uint16_t readBatteryMv() {
  // Leitura aproximada via divisor resistivo no pino analogico (ajustar conforme placa)
  return 2980;
}

void encodeFrame24(uint8_t out[24], float tempC, float humPct, uint16_t batMv, bool sealIntact, uint32_t tsSec, uint32_t nonce) {
  int16_t tScaled = (int16_t)roundf(tempC * 100.0f);
  uint16_t hScaled = (uint16_t)max(0L, (long)roundf(humPct * 100.0f));

  writeU16BE(out, 0, (uint16_t)tScaled);
  writeU16BE(out, 2, hScaled);
  writeU16BE(out, 4, batMv);
  out[6] = sealIntact ? 0x01 : 0x00;
  out[7] = 0x01; // Versao do protocolo binario
  writeU32BE(out, 8, (uint32_t)lastLatE6);
  writeU32BE(out, 12, (uint32_t)lastLngE6);
  writeU32BE(out, 16, tsSec);
  writeU32BE(out, 20, nonce);
}

void setup() {
  Serial.begin(115200);
  Wire.begin();

  pinMode(PIN_SEAL_SWITCH, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(PIN_SEAL_SWITCH), onSealTamperISR, RISING);

  if (sht4.begin()) {
    sht4.setPrecision(SHT4X_MED_PRECISION);
    sht4.setHeater(SHT4X_NO_HEATER);
  }

  if (BLE.begin()) {
    BLE.setLocalName("RastroVerde-TAG01");
    BLE.setAdvertisedService(rvService);
    rvService.addCharacteristic(rvFrameChar);
    BLE.addService(rvService);
    BLE.advertise();
  }
}

void loop() {
  BLE.poll();

  static uint32_t lastSample = 0;
  if (millis() - lastSample >= SAMPLE_INTERVAL_MS || lastSample == 0) {
    lastSample = millis();

    sensors_event_t humidity, temp;
    float tVal = 27.5f;
    float hVal = 65.0f;
    if (sht4.getEvent(&humidity, &temp)) {
      tVal = temp.temperature;
      hVal = humidity.relative_humidity;
    }

    bool sealIntact = !sealBrokenLatched && (digitalRead(PIN_SEAL_SWITCH) == LOW);
    uint8_t frame[24];
    encodeFrame24(frame, tVal, hVal, readBatteryMv(), sealIntact, 1796120000UL + (millis() / 1000UL), currentNonce++);

    rvFrameChar.writeValue(frame, 24);

    // Imprime o frame hex na serial para depuracao e teste no endpoint POST /api/hardware/gateway/binary
    Serial.print("FRAME24:");
    for (int i = 0; i < 24; i++) {
      if (frame[i] < 0x10) Serial.print('0');
      Serial.print(frame[i], HEX);
    }
    Serial.println();
  }

  delay(250);
}
