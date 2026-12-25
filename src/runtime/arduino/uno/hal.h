// Simulator HAL for the Arduino Uno R3 (ATmega328P) core: functions the JavaScript host
// provides to the compiled sketch. Pin numbers are Arduino pin numbers (D0–D13 = 0–13,
// A0–A5 = 14–19).
#pragma once
#include <stdint.h>
#include <stddef.h>

#define HAL(name) __attribute__((import_module("arduino"), import_name(#name)))

extern "C" {
HAL(pin_mode) void hal_pin_mode(int pin, int mode);
HAL(digital_write) void hal_digital_write(int pin, int val);
HAL(digital_read) int hal_digital_read(int pin);
/** voltage on the pin in microvolts (the 10-bit conversion is done by the core) */
HAL(analog_uv) int hal_analog_uv(int pin);
/** voltage on the AREF pin in microvolts (-1 when nothing drives it) */
HAL(aref_uv) int hal_aref_uv(void);
HAL(pwm_set) void hal_pwm_set(int pin, double freq, double duty);
HAL(pwm_stop) void hal_pwm_stop(int pin);
HAL(delay_ms) void hal_delay_ms(double ms);
HAL(millis) double hal_millis(void);
HAL(micros) double hal_micros(void);
HAL(serial_begin) void hal_serial_begin(int port, int baud, int rx, int tx);
HAL(serial_end) void hal_serial_end(int port);
HAL(serial_write) void hal_serial_write(int port, const uint8_t *buf, int len);
HAL(serial_available) int hal_serial_available(int port);
HAL(serial_read) int hal_serial_read(int port);
HAL(wire_begin) int hal_wire_begin(int bus, int sda, int scl);
HAL(wire_xfer) int hal_wire_xfer(int bus, int addr, const uint8_t *w, int wlen, uint8_t *r, int rlen);
HAL(dht_read) int hal_dht_read(int pin, int type, float *t, float *h);
HAL(ow_scan) int hal_ow_scan(int pin, uint8_t *roms, int max);
HAL(ow_temp) int hal_ow_temp(int pin, const uint8_t *rom, float *t);
HAL(neopixel_show) void hal_neopixel_show(int pin, const uint8_t *rgb, int n);
HAL(attach_interrupt) void hal_attach_interrupt(int pin, int mode);
HAL(detach_interrupt) void hal_detach_interrupt(int pin);
HAL(random_u32) uint32_t hal_random_u32(void);
HAL(restart) void hal_restart(void);
HAL(eeprom_read) int hal_eeprom_read(int addr);
HAL(eeprom_write) void hal_eeprom_write(int addr, int value);
/** SPI transfer on D13/D11/D12 (SCK/MOSI/MISO): the device selected by a LOW chip-select answers */
/** width in microseconds of the next pulse at `state` on the pin, measured in simulation time (0 on timeout) */
HAL(pulse_in) double hal_pulse_in(int pin, int state, double timeout_us);
HAL(spi_xfer) int hal_spi_xfer(const uint8_t *tx, uint8_t *rx, int len);
}
