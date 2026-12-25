// SPI library of the Arduino AVR core: hardware SPI master on D13 (SCK), D11 (MOSI),
// D12 (MISO). The device whose chip-select pin the sketch holds LOW answers.
#pragma once
#include <Arduino.h>

#define SPI_HAS_TRANSACTION 1
#define SPI_MODE0 0x00
#define SPI_MODE1 0x04
#define SPI_MODE2 0x08
#define SPI_MODE3 0x0C
#define SPI_CLOCK_DIV4 0x00
#define SPI_CLOCK_DIV16 0x01
#define SPI_CLOCK_DIV64 0x02
#define SPI_CLOCK_DIV128 0x03
#define SPI_CLOCK_DIV2 0x04
#define SPI_CLOCK_DIV8 0x05
#define SPI_CLOCK_DIV32 0x06

class SPISettings {
 public:
  SPISettings(uint32_t clock = 4000000, uint8_t bitOrder = MSBFIRST, uint8_t dataMode = SPI_MODE0) : clock(clock), bitOrder(bitOrder), dataMode(dataMode) {}
  uint32_t clock;
  uint8_t bitOrder, dataMode;
};

class SPIClass {
 public:
  static void begin();
  static void end() { initialized = false; }
  static void beginTransaction(SPISettings settings) { order = settings.bitOrder; }
  static void endTransaction(void) {}
  static uint8_t transfer(uint8_t data);
  static uint16_t transfer16(uint16_t data);
  static void transfer(void *buf, size_t count);
  static void setBitOrder(uint8_t bitOrder) { order = bitOrder; }
  static void setDataMode(uint8_t) {}
  static void setClockDivider(uint8_t) {}
  static void usingInterrupt(uint8_t) {}
  static void notUsingInterrupt(uint8_t) {}

 private:
  static bool initialized;
  static uint8_t order;
};

extern SPIClass SPI;
