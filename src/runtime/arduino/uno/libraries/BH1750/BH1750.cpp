#include "BH1750.h"

BH1750::BH1750(byte addr) : BH1750_I2CADDR(addr), I2C(&Wire), lastReadTimestamp(0) {}

bool BH1750::begin(Mode mode, byte addr, TwoWire *i2c) {
  if (i2c) I2C = i2c;
  if (addr) BH1750_I2CADDR = addr;
  return configure(mode);
}
bool BH1750::configure(Mode mode) {
  byte ack = 5;
  switch (mode) {
    case CONTINUOUS_HIGH_RES_MODE:
    case CONTINUOUS_HIGH_RES_MODE_2:
    case CONTINUOUS_LOW_RES_MODE:
    case ONE_TIME_HIGH_RES_MODE:
    case ONE_TIME_HIGH_RES_MODE_2:
    case ONE_TIME_LOW_RES_MODE:
      I2C->beginTransmission(BH1750_I2CADDR);
      I2C->write((uint8_t)mode);
      ack = I2C->endTransmission();
      delay(10);
      break;
    default:
      Serial.println(F("[BH1750] ERROR: Invalid mode"));
      break;
  }
  switch (ack) {
    case 0:
      BH1750_MODE = mode;
      lastReadTimestamp = millis();
      return true;
    case 1:
      Serial.println(F("[BH1750] ERROR: too long for transmit buf"));
      break;
    case 2:
      Serial.println(F("[BH1750] ERROR: received NACK on transmit of address"));
      break;
    case 3:
      Serial.println(F("[BH1750] ERROR: received NACK on transmit of data"));
      break;
    case 4:
      Serial.println(F("[BH1750] ERROR: other error"));
      break;
    default:
      Serial.println(F("[BH1750] ERROR: undefined error"));
      break;
  }
  return false;
}
bool BH1750::setMTreg(byte MTreg) {
  if (MTreg < BH1750_MTREG_MIN || MTreg > BH1750_MTREG_MAX) return false;
  BH1750_MTreg = MTreg;
  return true;
}
bool BH1750::measurementReady(bool maxWait) {
  unsigned long delaytime = (BH1750_MODE == CONTINUOUS_LOW_RES_MODE || BH1750_MODE == ONE_TIME_LOW_RES_MODE) ? (maxWait ? 24 : 16) : (maxWait ? 180 : 120);
  delaytime = delaytime * BH1750_MTreg / (byte)BH1750_DEFAULT_MTREG;
  return millis() - lastReadTimestamp >= delaytime;
}
float BH1750::readLightLevel() {
  if (BH1750_MODE == UNCONFIGURED) {
    Serial.println(F("[BH1750] Device is not configured!"));
    return -2.0;
  }
  float level = -1.0;
  if (2 == I2C->requestFrom((int)BH1750_I2CADDR, (int)2)) {
    unsigned int tmp = 0;
    tmp = I2C->read();
    tmp <<= 8;
    tmp |= I2C->read();
    level = tmp;
  }
  lastReadTimestamp = millis();
  if (level != -1.0) {
    if (BH1750_MTreg != BH1750_DEFAULT_MTREG) level *= (float)((byte)BH1750_DEFAULT_MTREG / (float)BH1750_MTreg);
    if (BH1750_MODE == ONE_TIME_HIGH_RES_MODE_2 || BH1750_MODE == CONTINUOUS_HIGH_RES_MODE_2) level /= 2;
    level /= BH1750_CONV_FACTOR;
  }
  return level;
}
