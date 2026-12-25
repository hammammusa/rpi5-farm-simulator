// avr/io.h: the ATmega328P register definitions are not available in the simulator (the CPU is
// not emulated at register level). Sketches that use PORTB, DDRD, TCCR1A ... directly will not
// compile; the Arduino API (pinMode, digitalWrite, analogWrite ...) works.
#pragma once
#include <avr/pgmspace.h>
#include <avr/interrupt.h>
