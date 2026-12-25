// OneWire (Paul Stoffregen, 2.3.8): Dallas/Maxim 1-Wire bus master on one pin. The bus is the
// simulated circuit: DS18B20 sensors on this pin (with a pull-up) answer reset/search/select and
// the DS18B20 function commands (0x44 convert, 0xBE read scratchpad).
#ifndef OneWire_h
#define OneWire_h

#include <inttypes.h>
#include <Arduino.h>

#ifndef ONEWIRE_SEARCH
#define ONEWIRE_SEARCH 1
#endif
#ifndef ONEWIRE_CRC
#define ONEWIRE_CRC 1
#endif
#ifndef ONEWIRE_CRC16
#define ONEWIRE_CRC16 1
#endif

class OneWire {
 private:
  uint8_t pin;
  // simulated bus state
  uint8_t roms[8][8];
  uint8_t romCount;
  int8_t selected;       // -1 none, -2 all (skip ROM)
  uint8_t romCmd;        // last ROM command after reset
  uint8_t fnCmd;         // last function command
  uint8_t matchBuf[8];
  uint8_t matchLen;
  uint8_t scratch[9];
  uint8_t readPos;
  uint8_t searchIndex;
  bool searchDone;

  void scan();
  void loadScratchpad();

 public:
  OneWire() : pin(255) {}
  OneWire(uint8_t pin) { begin(pin); }
  void begin(uint8_t pin);
  uint8_t getPin() const { return pin; }
  uint8_t reset(void);
  void select(const uint8_t rom[8]);
  void skip(void);
  void write(uint8_t v, uint8_t power = 0);
  void write_bytes(const uint8_t *buf, uint16_t count, bool power = 0);
  uint8_t read(void);
  void read_bytes(uint8_t *buf, uint16_t count);
  void write_bit(uint8_t v) { (void)v; }
  uint8_t read_bit(void) { return 1; }
  void depower(void) {}
  void reset_search();
  void target_search(uint8_t family_code);
  bool search(uint8_t *newAddr, bool search_mode = true);
  static uint8_t crc8(const uint8_t *addr, uint8_t len);
  static bool check_crc16(const uint8_t *input, uint16_t len, const uint8_t *inverted_crc, uint16_t crc = 0);
  static uint16_t crc16(const uint8_t *input, uint16_t len, uint16_t crc = 0);
};

#endif
