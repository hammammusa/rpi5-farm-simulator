// Stepper library (Arduino, 1.1.3): unipolar/bipolar steppers through a driver (ULN2003,
// L298N ...) on 2 or 4 pins. step() blocks until all steps are done.
#pragma once
#include <Arduino.h>

class Stepper {
 public:
  Stepper(int number_of_steps, int motor_pin_1, int motor_pin_2);
  Stepper(int number_of_steps, int motor_pin_1, int motor_pin_2, int motor_pin_3, int motor_pin_4);
  void setSpeed(long whatSpeed);
  void step(int number_of_steps);
  int version(void) { return 5; }

 private:
  void stepMotor(int this_step);
  int direction;
  unsigned long step_delay;
  int number_of_steps;
  int pin_count;
  int step_number;
  int motor_pin_1, motor_pin_2, motor_pin_3, motor_pin_4;
  unsigned long last_step_time;
};
