// SoftwareSerial library of the Arduino AVR core: a bit-banged UART on any two pins. Only one
// instance listens at a time; sending blocks the sketch for the whole frame (10 bits per byte).
#pragma once
#include <Arduino.h>

#define _SS_MAX_RX_BUFF 64

class SoftwareSerial : public Stream {
 private:
  uint8_t _receivePin, _transmitPin;
  bool _inverse;
  long _baud = 0;
  uint8_t _port;
  bool _begun = false;
  bool _overflow = false;
  int _peeked = -1;
  static SoftwareSerial *active_object;
  static uint8_t next_port;

 public:
  SoftwareSerial(uint8_t receivePin, uint8_t transmitPin, bool inverse_logic = false);
  ~SoftwareSerial() { end(); }
  void begin(long speed);
  bool listen();
  void end();
  bool isListening() { return this == active_object; }
  bool stopListening();
  bool overflow() {
    bool ret = _overflow;
    if (ret) _overflow = false;
    return ret;
  }
  int peek();
  virtual size_t write(uint8_t byte);
  virtual size_t write(const uint8_t *buffer, size_t size);
  virtual int read();
  virtual int available();
  virtual void flush() {}
  operator bool() { return true; }
  using Print::write;
};
