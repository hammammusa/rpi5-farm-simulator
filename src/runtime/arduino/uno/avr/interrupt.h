// avr/interrupt.h: global interrupt enable (SREG I-bit). Interrupt handlers of the sketch
// (attachInterrupt) are only run while interrupts are enabled.
#pragma once
extern "C" {
void sei(void);
void cli(void);
}
