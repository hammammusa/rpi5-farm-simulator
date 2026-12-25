// avr/pgmspace.h: on the ATmega328P, PROGMEM data stays in flash and is read with pgm_read_*().
// In the simulator flash and RAM share one address space, so the macros read memory directly.
#pragma once
#include <stdint.h>
#include <stddef.h>

#define PROGMEM
#define PGM_P const char *
#define PGM_VOID_P const void *
#define PSTR(s) (s)
typedef char prog_char;
typedef uint8_t prog_uchar;

#define pgm_read_byte(addr) (*(const uint8_t *)(addr))
#define pgm_read_word(addr) (*(const uint16_t *)(addr))
#define pgm_read_dword(addr) (*(const uint32_t *)(addr))
#define pgm_read_float(addr) (*(const float *)(addr))
#define pgm_read_ptr(addr) (*(void *const *)(addr))
#define pgm_read_byte_near(addr) pgm_read_byte(addr)
#define pgm_read_word_near(addr) pgm_read_word(addr)
#define pgm_read_dword_near(addr) pgm_read_dword(addr)
#define pgm_read_float_near(addr) pgm_read_float(addr)
#define pgm_read_ptr_near(addr) pgm_read_ptr(addr)
#define pgm_read_byte_far(addr) pgm_read_byte(addr)
#define pgm_read_word_far(addr) pgm_read_word(addr)

#define strlen_P(s) strlen(s)
#define strcpy_P(d, s) strcpy(d, s)
#define strncpy_P(d, s, n) strncpy(d, s, n)
#define strcmp_P(a, b) strcmp(a, b)
#define strncmp_P(a, b, n) strncmp(a, b, n)
#define strcat_P(d, s) strcat(d, s)
#define memcpy_P(d, s, n) memcpy(d, s, n)
#define sprintf_P sprintf
#define snprintf_P snprintf
#define vsnprintf_P vsnprintf

class __FlashStringHelper;
#define F(string_literal) (reinterpret_cast<const __FlashStringHelper *>(PSTR(string_literal)))
