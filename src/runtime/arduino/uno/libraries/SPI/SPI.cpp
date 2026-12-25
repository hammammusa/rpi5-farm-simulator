#include "SPI.h"

SPIClass SPI;
bool SPIClass::initialized = false;
uint8_t SPIClass::order = MSBFIRST;

void SPIClass::begin() {
  // SS must be an output for master mode; SCK and MOSI become outputs driven LOW
  digitalWrite(SS, HIGH);
  pinMode(SS, OUTPUT);
  pinMode(SCK, OUTPUT);
  pinMode(MOSI, OUTPUT);
  initialized = true;
}
static uint8_t reverse8(uint8_t b) {
  uint8_t r = 0;
  for (int i = 0; i < 8; i++) r = (r << 1) | ((b >> i) & 1);
  return r;
}
uint8_t SPIClass::transfer(uint8_t data) {
  if (!initialized) return 0;  // SPCR.SPE is off: nothing is shifted
  uint8_t tx = order == LSBFIRST ? reverse8(data) : data, rx = 0xFF;
  hal_spi_xfer(&tx, &rx, 1);
  return order == LSBFIRST ? reverse8(rx) : rx;
}
uint16_t SPIClass::transfer16(uint16_t data) {
  uint8_t hi = transfer((uint8_t)(data >> 8));
  uint8_t lo = transfer((uint8_t)data);
  return (uint16_t)((hi << 8) | lo);
}
void SPIClass::transfer(void *buf, size_t count) {
  uint8_t *p = (uint8_t *)buf;
  if (!initialized || !count) return;
  if (order == LSBFIRST) {
    for (size_t i = 0; i < count; i++) p[i] = transfer(p[i]);
    return;
  }
  uint8_t *rx = (uint8_t *)malloc(count);
  hal_spi_xfer(p, rx, (int)count);
  memcpy(p, rx, count);
  free(rx);
}
