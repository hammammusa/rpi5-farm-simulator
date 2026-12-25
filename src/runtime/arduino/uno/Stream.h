// Stream.h of the Arduino AVR core: parsing helpers with a timeout (default 1000 ms)
#pragma once
#include "Print.h"

enum LookaheadMode {
  SKIP_ALL,         // all invalid characters are ignored
  SKIP_NONE,        // nothing is skipped: the stream is not touched unless the first character is valid
  SKIP_WHITESPACE,  // only tabs, spaces, line feeds & carriage returns are skipped
};
#define NO_IGNORE_CHAR '\x01'

class Stream : public Print {
 protected:
  unsigned long _timeout = 1000;
  unsigned long _startMillis = 0;
  int timedRead();
  int timedPeek();
  int peekNextDigit(LookaheadMode lookahead, bool detectDecimal);

 public:
  virtual int available() = 0;
  virtual int read() = 0;
  virtual int peek() = 0;

  void setTimeout(unsigned long timeout) { _timeout = timeout; }
  unsigned long getTimeout(void) { return _timeout; }

  bool find(const char *target);
  bool find(const uint8_t *target) { return find((const char *)target); }
  bool find(char target) {
    char t[2] = {target, 0};
    return find(t);
  }
  bool findUntil(const char *target, const char *terminator);

  long parseInt(LookaheadMode lookahead = SKIP_ALL, char ignore = NO_IGNORE_CHAR);
  float parseFloat(LookaheadMode lookahead = SKIP_ALL, char ignore = NO_IGNORE_CHAR);

  size_t readBytes(char *buffer, size_t length);
  size_t readBytes(uint8_t *buffer, size_t length) { return readBytes((char *)buffer, length); }
  size_t readBytesUntil(char terminator, char *buffer, size_t length);
  size_t readBytesUntil(char terminator, uint8_t *buffer, size_t length) { return readBytesUntil(terminator, (char *)buffer, length); }

  String readString();
  String readStringUntil(char terminator);
};
