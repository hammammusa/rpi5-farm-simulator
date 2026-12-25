// Servo library (Arduino, 1.2.2): hobby servos on any pin, 50 Hz pulses of 544–2400 µs.
// On the Uno the library takes over Timer1: analogWrite() on D9 and D10 no longer gives PWM.
#pragma once
#include <Arduino.h>

#define Servo_VERSION 2
#define MIN_PULSE_WIDTH 544
#define MAX_PULSE_WIDTH 2400
#define DEFAULT_PULSE_WIDTH 1500
#define REFRESH_INTERVAL 20000
#define SERVOS_PER_TIMER 12
#define MAX_SERVOS 12
#define INVALID_SERVO 255

class Servo {
 public:
  Servo();
  uint8_t attach(int pin);
  uint8_t attach(int pin, int min, int max);
  void detach();
  void write(int value);
  void writeMicroseconds(int value);
  int read();
  int readMicroseconds();
  bool attached();

 private:
  uint8_t servoIndex;
  int8_t min;
  int8_t max;
};
