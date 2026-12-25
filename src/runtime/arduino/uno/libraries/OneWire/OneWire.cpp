#include "OneWire.h"

void OneWire::begin(uint8_t p) {
  pin = p;
  romCount = 0;
  selected = -1;
  romCmd = fnCmd = 0;
  matchLen = readPos = 0;
  searchIndex = 0;
  searchDone = false;
  pinMode(pin, INPUT);
}
void OneWire::scan() { romCount = (uint8_t)hal_ow_scan(pin, &roms[0][0], 8); }

uint8_t OneWire::reset(void) {
  // 480 µs reset pulse + presence detect window
  hal_delay_ms(0.96);
  scan();
  selected = -1;
  romCmd = fnCmd = 0;
  matchLen = 0;
  return romCount ? 1 : 0;
}
void OneWire::select(const uint8_t rom[8]) {
  write(0x55);
  for (int i = 0; i < 8; i++) write(rom[i]);
}
void OneWire::skip() { write(0xCC); }

void OneWire::loadScratchpad() {
  // DS18B20 scratchpad: temperature LSB/MSB, TH, TL, config (12-bit), reserved, CRC
  int idx = selected >= 0 ? selected : 0;
  float t = 85.0f;
  if (romCount == 0 || hal_ow_temp(pin, roms[idx], &t) != 0) {
    for (int i = 0; i < 9; i++) scratch[i] = 0xFF;  // nobody answers: the pull-up reads all ones
    return;
  }
  int16_t raw = (int16_t)(t * 16.0f + (t >= 0 ? 0.5f : -0.5f));
  scratch[0] = (uint8_t)(raw & 0xFF);
  scratch[1] = (uint8_t)((raw >> 8) & 0xFF);
  scratch[2] = 0x4B;
  scratch[3] = 0x46;
  scratch[4] = 0x7F;
  scratch[5] = 0xFF;
  scratch[6] = 0x0C;
  scratch[7] = 0x10;
  scratch[8] = crc8(scratch, 8);
}

void OneWire::write(uint8_t v, uint8_t power) {
  (void)power;
  hal_delay_ms(0.56);  // 8 time slots of ~70 µs
  if (romCmd == 0) {
    romCmd = v;
    if (v == 0xCC) selected = romCount == 1 ? 0 : -2;
    if (v == 0x55) matchLen = 0;
    return;
  }
  if (romCmd == 0x55 && matchLen < 8) {
    matchBuf[matchLen++] = v;
    if (matchLen == 8) {
      selected = -1;
      for (uint8_t i = 0; i < romCount; i++)
        if (memcmp(roms[i], matchBuf, 8) == 0) selected = (int8_t)i;
    }
    return;
  }
  fnCmd = v;
  readPos = 0;
  if (v == 0xBE) loadScratchpad();
}
void OneWire::write_bytes(const uint8_t *buf, uint16_t count, bool power) {
  for (uint16_t i = 0; i < count; i++) write(buf[i], power);
}
uint8_t OneWire::read() {
  hal_delay_ms(0.56);
  if (fnCmd == 0xBE && selected != -1) return readPos < 9 ? scratch[readPos++] : 0xFF;
  if (fnCmd == 0x44) return 0xFF;  // conversion finished (the simulator converts at once)
  if (fnCmd == 0xB4) return 0xFF;  // read power supply: externally powered
  return 0xFF;
}
void OneWire::read_bytes(uint8_t *buf, uint16_t count) {
  for (uint16_t i = 0; i < count; i++) buf[i] = read();
}
void OneWire::reset_search() {
  searchIndex = 0;
  searchDone = false;
}
void OneWire::target_search(uint8_t family_code) {
  (void)family_code;
  reset_search();
}
bool OneWire::search(uint8_t *newAddr, bool search_mode) {
  (void)search_mode;
  if (searchIndex == 0) {
    if (!reset()) {
      reset_search();
      return false;
    }
  }
  if (searchDone || searchIndex >= romCount) {
    reset_search();
    searchDone = true;
    return false;
  }
  hal_delay_ms(13);  // 64 ROM bits, 3 slots each
  memcpy(newAddr, roms[searchIndex], 8);
  searchIndex++;
  return true;
}

// Dallas Semiconductor 8-bit CRC (polynomial X^8 + X^5 + X^4 + 1)
uint8_t OneWire::crc8(const uint8_t *addr, uint8_t len) {
  uint8_t crc = 0;
  while (len--) {
    uint8_t inbyte = *addr++;
    for (uint8_t i = 8; i; i--) {
      uint8_t mix = (crc ^ inbyte) & 0x01;
      crc >>= 1;
      if (mix) crc ^= 0x8C;
      inbyte >>= 1;
    }
  }
  return crc;
}
bool OneWire::check_crc16(const uint8_t *input, uint16_t len, const uint8_t *inverted_crc, uint16_t crc) {
  crc = ~crc16(input, len, crc);
  return (crc & 0xFF) == inverted_crc[0] && (crc >> 8) == inverted_crc[1];
}
uint16_t OneWire::crc16(const uint8_t *input, uint16_t len, uint16_t crc) {
  static const uint8_t oddparity[16] = {0, 1, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 1, 0};
  for (uint16_t i = 0; i < len; i++) {
    uint16_t cdata = input[i];
    cdata = (cdata ^ crc) & 0xff;
    crc >>= 8;
    if (oddparity[cdata & 0x0F] ^ oddparity[cdata >> 4]) crc ^= 0xC001;
    cdata <<= 6;
    crc ^= cdata;
    cdata <<= 1;
    crc ^= cdata;
  }
  return crc;
}
