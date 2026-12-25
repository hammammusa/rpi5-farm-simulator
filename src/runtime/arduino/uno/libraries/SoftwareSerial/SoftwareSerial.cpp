#include "SoftwareSerial.h"

SoftwareSerial *SoftwareSerial::active_object = nullptr;
uint8_t SoftwareSerial::next_port = 10;

SoftwareSerial::SoftwareSerial(uint8_t receivePin, uint8_t transmitPin, bool inverse_logic) : _receivePin(receivePin), _transmitPin(transmitPin), _inverse(inverse_logic) { _port = next_port++; }

void SoftwareSerial::begin(long speed) {
  _baud = speed > 0 ? speed : 1;
  if (_receivePin >= NUM_DIGITAL_PINS || _transmitPin >= NUM_DIGITAL_PINS) return;
  hal_serial_begin(_port, (int)speed, _receivePin, _transmitPin);
  _begun = true;
  listen();
}
bool SoftwareSerial::listen() {
  if (!_begun || active_object == this) return false;
  active_object = this;
  _peeked = -1;
  return true;
}
bool SoftwareSerial::stopListening() {
  if (active_object != this) return false;
  active_object = nullptr;
  return true;
}
void SoftwareSerial::end() {
  stopListening();
  if (_begun) hal_serial_end(_port);
  _begun = false;
}
int SoftwareSerial::available() {
  if (!isListening()) return 0;
  return (_peeked >= 0 ? 1 : 0) + hal_serial_available(_port);
}
int SoftwareSerial::read() {
  if (!isListening()) return -1;
  if (_peeked >= 0) {
    int c = _peeked;
    _peeked = -1;
    return c;
  }
  return hal_serial_read(_port);
}
int SoftwareSerial::peek() {
  if (!isListening()) return -1;
  if (_peeked < 0) _peeked = hal_serial_read(_port);
  return _peeked;
}
size_t SoftwareSerial::write(uint8_t b) { return write(&b, 1); }
size_t SoftwareSerial::write(const uint8_t *buffer, size_t size) {
  if (!_begun) return 0;
  hal_serial_write(_port, buffer, (int)size);
  hal_delay_ms(10000.0 * (double)size / (double)_baud);  // bit-banged with interrupts off
  return size;
}
