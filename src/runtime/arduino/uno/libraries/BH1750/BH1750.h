// BH1750 (Christopher Laws, 1.3.0): ROHM BH1750FVI ambient light sensor over I2C (0x23 / 0x5C).
#ifndef BH1750_h
#define BH1750_h

#include <Arduino.h>
#include <Wire.h>

#define BH1750_POWER_DOWN 0x00
#define BH1750_POWER_ON 0x01
#define BH1750_RESET 0x07
#define BH1750_DEFAULT_MTREG 69
#define BH1750_MTREG_MIN 31
#define BH1750_MTREG_MAX 254

class BH1750 {
 public:
  enum Mode {
    UNCONFIGURED = 0,
    CONTINUOUS_HIGH_RES_MODE = 0x10,
    CONTINUOUS_HIGH_RES_MODE_2 = 0x11,
    CONTINUOUS_LOW_RES_MODE = 0x13,
    ONE_TIME_HIGH_RES_MODE = 0x20,
    ONE_TIME_HIGH_RES_MODE_2 = 0x21,
    ONE_TIME_LOW_RES_MODE = 0x23
  };
  BH1750(byte addr = 0x23);
  bool begin(Mode mode = CONTINUOUS_HIGH_RES_MODE, byte addr = 0x00, TwoWire *i2c = nullptr);
  bool configure(Mode mode);
  bool setMTreg(byte MTreg);
  bool measurementReady(bool maxWait = false);
  float readLightLevel();

 private:
  byte BH1750_I2CADDR;
  byte BH1750_MTreg = (byte)BH1750_DEFAULT_MTREG;
  const float BH1750_CONV_FACTOR = 1.2;
  Mode BH1750_MODE = UNCONFIGURED;
  TwoWire *I2C;
  unsigned long lastReadTimestamp;
};

#endif
