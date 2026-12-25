// EEPROM library of the Arduino AVR core (V2.0): 1024 bytes of EEPROM on the ATmega328P.
// The contents survive reset and upload, like the real chip (a fresh chip reads 0xFF).
#pragma once
#include <Arduino.h>

struct EERef {
  EERef(const int index) : index(index) {}
  uint8_t operator*() const { return (uint8_t)hal_eeprom_read(index); }
  operator uint8_t() const { return **this; }
  EERef &operator=(const EERef &ref) { return *this = *ref; }
  EERef &operator=(uint8_t in) { return hal_eeprom_write(index, in), *this; }
  EERef &operator+=(uint8_t in) { return *this = **this + in; }
  EERef &operator-=(uint8_t in) { return *this = **this - in; }
  EERef &operator*=(uint8_t in) { return *this = **this * in; }
  EERef &operator/=(uint8_t in) { return *this = **this / in; }
  EERef &operator^=(uint8_t in) { return *this = **this ^ in; }
  EERef &operator%=(uint8_t in) { return *this = **this % in; }
  EERef &operator&=(uint8_t in) { return *this = **this & in; }
  EERef &operator|=(uint8_t in) { return *this = **this | in; }
  EERef &operator<<=(uint8_t in) { return *this = **this << in; }
  EERef &operator>>=(uint8_t in) { return *this = **this >> in; }
  EERef &update(uint8_t in) { return in != *this ? *this = in : *this; }
  EERef &operator++() { return *this += 1; }
  EERef &operator--() { return *this -= 1; }
  uint8_t operator++(int) {
    uint8_t ret = **this;
    return ++(*this), ret;
  }
  uint8_t operator--(int) {
    uint8_t ret = **this;
    return --(*this), ret;
  }
  int index;
};

struct EEPtr {
  EEPtr(const int index) : index(index) {}
  operator int() const { return index; }
  EEPtr &operator=(int in) { return index = in, *this; }
  bool operator!=(const EEPtr &ptr) { return index != ptr.index; }
  EERef operator*() { return index; }
  EEPtr &operator++() { return ++index, *this; }
  EEPtr &operator--() { return --index, *this; }
  EEPtr operator++(int) { return index++; }
  EEPtr operator--(int) { return index--; }
  int index;
};

struct EEPROMClass {
  EERef operator[](const int idx) { return idx; }
  uint8_t read(int idx) { return EERef(idx); }
  void write(int idx, uint8_t val) { (EERef(idx)) = val; }
  void update(int idx, uint8_t val) { EERef(idx).update(val); }
  EEPtr begin() { return 0x00; }
  EEPtr end() { return length(); }
  uint16_t length() { return 1024; }

  template <typename T>
  T &get(int idx, T &t) {
    EEPtr e = idx;
    uint8_t *ptr = (uint8_t *)&t;
    for (int count = sizeof(T); count; --count, ++e) *ptr++ = *e;
    return t;
  }

  template <typename T>
  const T &put(int idx, const T &t) {
    EEPtr e = idx;
    const uint8_t *ptr = (const uint8_t *)&t;
    for (int count = sizeof(T); count; --count, ++e) (*e).update(*ptr++);
    return t;
  }
};

static EEPROMClass EEPROM;
