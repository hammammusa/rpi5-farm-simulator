#include "Wire.h"

uint8_t TwoWire::rxBuffer[BUFFER_LENGTH];
uint8_t TwoWire::rxBufferIndex = 0;
uint8_t TwoWire::rxBufferLength = 0;
uint8_t TwoWire::txAddress = 0;
uint8_t TwoWire::txBuffer[BUFFER_LENGTH];
uint8_t TwoWire::txBufferLength = 0;
uint8_t TwoWire::transmitting = 0;
bool TwoWire::started = false;

void TwoWire::begin() {
  rxBufferIndex = rxBufferLength = txBufferLength = 0;
  hal_wire_begin(0, SDA, SCL);
  started = true;
}
void TwoWire::end() { started = false; }
void TwoWire::beginTransmission(uint8_t address) {
  transmitting = 1;
  txAddress = address;
  txBufferLength = 0;
}
uint8_t TwoWire::endTransmission(uint8_t sendStop) {
  (void)sendStop;
  transmitting = 0;
  if (!started) return 4;  // TWI not enabled: Wire.begin() was not called
  int r = hal_wire_xfer(0, txAddress, txBuffer, txBufferLength, nullptr, 0);
  txBufferLength = 0;
  return (uint8_t)r;
}
uint8_t TwoWire::requestFrom(uint8_t address, uint8_t quantity, uint8_t sendStop) {
  (void)sendStop;
  if (quantity > BUFFER_LENGTH) quantity = BUFFER_LENGTH;
  rxBufferIndex = 0;
  rxBufferLength = 0;
  if (!started) return 0;
  if (hal_wire_xfer(0, address, nullptr, 0, rxBuffer, quantity) == 0) rxBufferLength = quantity;
  return rxBufferLength;
}
size_t TwoWire::write(uint8_t data) {
  if (!transmitting || txBufferLength >= BUFFER_LENGTH) return 0;
  txBuffer[txBufferLength++] = data;
  return 1;
}
size_t TwoWire::write(const uint8_t *data, size_t quantity) {
  for (size_t i = 0; i < quantity; ++i)
    if (!write(data[i])) return i;
  return quantity;
}

TwoWire Wire = TwoWire();
