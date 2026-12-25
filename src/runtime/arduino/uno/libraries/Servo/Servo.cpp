#include "Servo.h"

void __uno_timer1_servo(bool on);

namespace {
struct ServoSlot {
  int8_t pin = -1;
  bool active = false;
  unsigned int ticks = DEFAULT_PULSE_WIDTH;
};
ServoSlot servos[MAX_SERVOS];
uint8_t ServoCount = 0;
bool anyActive() {
  for (uint8_t i = 0; i < ServoCount; i++)
    if (servos[i].active) return true;
  return false;
}
}  // namespace

#define SERVO_MIN() (MIN_PULSE_WIDTH - this->min * 4)
#define SERVO_MAX() (MAX_PULSE_WIDTH - this->max * 4)

Servo::Servo() {
  if (ServoCount < MAX_SERVOS) {
    servoIndex = ServoCount++;
    servos[servoIndex].ticks = DEFAULT_PULSE_WIDTH;
  } else servoIndex = INVALID_SERVO;
  min = max = 0;
}
uint8_t Servo::attach(int pin) { return attach(pin, MIN_PULSE_WIDTH, MAX_PULSE_WIDTH); }
uint8_t Servo::attach(int pin, int min, int max) {
  if (servoIndex >= MAX_SERVOS) return INVALID_SERVO;
  pinMode(pin, OUTPUT);
  servos[servoIndex].pin = (int8_t)pin;
  this->min = (int8_t)((MIN_PULSE_WIDTH - min) / 4);
  this->max = (int8_t)((MAX_PULSE_WIDTH - max) / 4);
  servos[servoIndex].active = true;
  __uno_timer1_servo(true);
  hal_pwm_set(pin, 1e6 / REFRESH_INTERVAL, servos[servoIndex].ticks / (double)REFRESH_INTERVAL);
  return servoIndex;
}
void Servo::detach() {
  if (servoIndex >= MAX_SERVOS || !servos[servoIndex].active) return;
  servos[servoIndex].active = false;
  hal_pwm_stop(servos[servoIndex].pin);
  digitalWrite(servos[servoIndex].pin, LOW);
  if (!anyActive()) __uno_timer1_servo(false);
}
void Servo::write(int value) {
  // values below the minimum pulse width are angles in degrees
  if (value < MIN_PULSE_WIDTH) {
    if (value < 0) value = 0;
    else if (value > 180) value = 180;
    value = (int)map(value, 0, 180, SERVO_MIN(), SERVO_MAX());
  }
  writeMicroseconds(value);
}
void Servo::writeMicroseconds(int value) {
  if (servoIndex >= MAX_SERVOS) return;
  if (value < SERVO_MIN()) value = SERVO_MIN();
  else if (value > SERVO_MAX()) value = SERVO_MAX();
  servos[servoIndex].ticks = (unsigned int)value;
  if (servos[servoIndex].active) hal_pwm_set(servos[servoIndex].pin, 1e6 / REFRESH_INTERVAL, value / (double)REFRESH_INTERVAL);
}
int Servo::read() { return (int)map(readMicroseconds() + 1, SERVO_MIN(), SERVO_MAX(), 0, 180); }
int Servo::readMicroseconds() { return servoIndex < MAX_SERVOS ? (int)servos[servoIndex].ticks : 0; }
bool Servo::attached() { return servoIndex < MAX_SERVOS && servos[servoIndex].active; }
