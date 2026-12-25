// util/delay.h: busy-wait delays of avr-libc
#pragma once
void delay(unsigned long ms);
void delayMicroseconds(unsigned int us);
#define _delay_ms(ms) delay((unsigned long)(ms))
#define _delay_us(us) delayMicroseconds((unsigned int)(us))
