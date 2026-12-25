// avr/power.h: clock prescaler and module power control (no effect in the simulator)
#pragma once
typedef enum { clock_div_1 = 0, clock_div_2, clock_div_4, clock_div_8, clock_div_16, clock_div_32, clock_div_64, clock_div_128, clock_div_256 } clock_div_t;
#define clock_prescale_set(x) ((void)(x))
#define power_all_enable()
#define power_all_disable()
