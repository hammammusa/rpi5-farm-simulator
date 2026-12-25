// HardwareSerial (USART0 of the ATmega328P on D0/RX and D1/TX, also connected to the USB
// interface chip): the Serial object of the Arduino Uno. 64-byte RX buffer like the AVR core.
#pragma once
#include "Stream.h"

#define SERIAL_5N1 0x00
#define SERIAL_6N1 0x02
#define SERIAL_7N1 0x04
#define SERIAL_8N1 0x06
#define SERIAL_5N2 0x08
#define SERIAL_6N2 0x0A
#define SERIAL_7N2 0x0C
#define SERIAL_8N2 0x0E
#define SERIAL_5E1 0x20
#define SERIAL_6E1 0x22
#define SERIAL_7E1 0x24
#define SERIAL_8E1 0x26
#define SERIAL_5E2 0x28
#define SERIAL_6E2 0x2A
#define SERIAL_7E2 0x2C
#define SERIAL_8E2 0x2E
#define SERIAL_5O1 0x30
#define SERIAL_6O1 0x32
#define SERIAL_7O1 0x34
#define SERIAL_8O1 0x36
#define SERIAL_5O2 0x38
#define SERIAL_6O2 0x3A
#define SERIAL_7O2 0x3C
#define SERIAL_8O2 0x3E

#define SERIAL_TX_BUFFER_SIZE 64
#define SERIAL_RX_BUFFER_SIZE 64

class HardwareSerial : public Stream {
 public:
  void begin(unsigned long baud) { begin(baud, SERIAL_8N1); }
  void begin(unsigned long baud, uint8_t config);
  void end();
  virtual int available(void);
  virtual int peek(void);
  virtual int read(void);
  virtual int availableForWrite(void) { return SERIAL_TX_BUFFER_SIZE - 1; }
  virtual void flush(void) {}
  virtual size_t write(uint8_t c);
  virtual size_t write(const uint8_t *buffer, size_t size);
  inline size_t write(unsigned long n) { return write((uint8_t)n); }
  inline size_t write(long n) { return write((uint8_t)n); }
  inline size_t write(unsigned int n) { return write((uint8_t)n); }
  inline size_t write(int n) { return write((uint8_t)n); }
  using Print::write;
  operator bool() { return true; }
  bool _active() const { return on_; }

 private:
  bool on_ = false;
  int peeked_ = -1;
};

extern HardwareSerial Serial;
#define HAVE_HWSERIAL0

extern void serialEventRun(void) __attribute__((weak));
