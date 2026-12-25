// Shared by the ESP32 and Uno cores: a small C library (heap, strings, printf), String, Print and Stream.
// Included by core.cpp after Arduino.h. On ARDUINO_ARCH_AVR, printf-style float conversion prints "?"
// like avr-libc's default vfprintf, and Print::printf does not exist (as in the AVR core).
// ------------------------------------------------------------------ heap (first-fit free list)
extern "C" unsigned char __heap_base;
namespace {
struct Block {
  size_t size;  // payload bytes
  Block *next;  // next free block (only while free)
};
unsigned char *heapTop = nullptr;
unsigned char *heapEnd = nullptr;
Block *freeList = nullptr;
size_t heapUsed = 0;
const size_t ALIGN = 8;

size_t roundUp(size_t n) { return (n + ALIGN - 1) & ~(ALIGN - 1); }

bool growTo(unsigned char *need) {
  while (need > heapEnd) {
    if (__builtin_wasm_memory_grow(0, 1) == (size_t)-1) return false;
    heapEnd += 65536;
  }
  return true;
}
}  // namespace

extern "C" void *malloc(size_t n) {
  if (!heapTop) {
    heapTop = (unsigned char *)roundUp((size_t)&__heap_base);
    heapEnd = (unsigned char *)(__builtin_wasm_memory_size(0) * 65536);
  }
  n = roundUp(n ? n : 1);
  Block **pp = &freeList;
  while (*pp) {
    if ((*pp)->size >= n) {
      Block *b = *pp;
      *pp = b->next;
      heapUsed += b->size;
      return (unsigned char *)b + sizeof(Block);
    }
    pp = &(*pp)->next;
  }
  unsigned char *p = heapTop;
  if (!growTo(p + sizeof(Block) + n)) return nullptr;
  heapTop = p + sizeof(Block) + n;
  Block *b = (Block *)p;
  b->size = n;
  heapUsed += n;
  return p + sizeof(Block);
}

extern "C" void free(void *p) {
  if (!p) return;
  Block *b = (Block *)((unsigned char *)p - sizeof(Block));
  heapUsed -= b->size;
  b->next = freeList;
  freeList = b;
}

extern "C" void *calloc(size_t a, size_t b) {
  void *p = malloc(a * b);
  if (p) memset(p, 0, a * b);
  return p;
}

extern "C" void *realloc(void *p, size_t n) {
  if (!p) return malloc(n);
  Block *b = (Block *)((unsigned char *)p - sizeof(Block));
  if (b->size >= n) return p;
  void *q = malloc(n);
  if (q) memcpy(q, p, b->size);
  free(p);
  return q;
}

void *operator new(size_t n) { return malloc(n); }
void *operator new[](size_t n) { return malloc(n); }
void operator delete(void *p) noexcept { free(p); }
void operator delete[](void *p) noexcept { free(p); }
void operator delete(void *p, size_t) noexcept { free(p); }
void operator delete[](void *p, size_t) noexcept { free(p); }
extern "C" void __cxa_pure_virtual() { __builtin_trap(); }
extern "C" int __cxa_atexit(void (*)(void *), void *, void *) { return 0; }
void *__dso_handle = nullptr;

// ------------------------------------------------------------------ C strings
extern "C" {
void *memcpy(void *d, const void *s, size_t n) {
  unsigned char *a = (unsigned char *)d;
  const unsigned char *b = (const unsigned char *)s;
  while (n--) *a++ = *b++;
  return d;
}
void *memmove(void *d, const void *s, size_t n) {
  unsigned char *a = (unsigned char *)d;
  const unsigned char *b = (const unsigned char *)s;
  if (a < b)
    while (n--) *a++ = *b++;
  else {
    a += n;
    b += n;
    while (n--) *--a = *--b;
  }
  return d;
}
void *memset(void *d, int c, size_t n) {
  unsigned char *a = (unsigned char *)d;
  while (n--) *a++ = (unsigned char)c;
  return d;
}
int memcmp(const void *x, const void *y, size_t n) {
  const unsigned char *a = (const unsigned char *)x, *b = (const unsigned char *)y;
  for (; n; n--, a++, b++)
    if (*a != *b) return *a - *b;
  return 0;
}
size_t strlen(const char *s) {
  size_t n = 0;
  while (s[n]) n++;
  return n;
}
int strcmp(const char *a, const char *b) {
  while (*a && *a == *b) a++, b++;
  return (unsigned char)*a - (unsigned char)*b;
}
int strncmp(const char *a, const char *b, size_t n) {
  for (; n; n--, a++, b++) {
    if (*a != *b) return (unsigned char)*a - (unsigned char)*b;
    if (!*a) return 0;
  }
  return 0;
}
char *strcpy(char *d, const char *s) {
  char *r = d;
  while ((*d++ = *s++)) {
  }
  return r;
}
char *strncpy(char *d, const char *s, size_t n) {
  size_t i = 0;
  for (; i < n && s[i]; i++) d[i] = s[i];
  for (; i < n; i++) d[i] = 0;
  return d;
}
char *strcat(char *d, const char *s) {
  strcpy(d + strlen(d), s);
  return d;
}
const char *strchr(const char *s, int c) {
  for (; *s; s++)
    if (*s == (char)c) return s;
  return c ? nullptr : s;
}
const char *strstr(const char *h, const char *n) {
  size_t k = strlen(n);
  if (!k) return h;
  for (; *h; h++)
    if (!strncmp(h, n, k)) return h;
  return nullptr;
}
static bool isSpace(char c) { return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\f' || c == '\v'; }
long strtol(const char *s, char **end, int base) {
  while (isSpace(*s)) s++;
  int sign = 1;
  if (*s == '-' || *s == '+') sign = (*s++ == '-') ? -1 : 1;
  if ((base == 0 || base == 16) && s[0] == '0' && (s[1] == 'x' || s[1] == 'X')) s += 2, base = 16;
  if (base == 0) base = 10;
  long v = 0;
  for (;; s++) {
    int d = *s >= '0' && *s <= '9' ? *s - '0' : *s >= 'a' && *s <= 'z' ? *s - 'a' + 10 : *s >= 'A' && *s <= 'Z' ? *s - 'A' + 10 : 99;
    if (d >= base) break;
    v = v * base + d;
  }
  if (end) *end = (char *)s;
  return sign * v;
}
double strtod(const char *s, char **end) {
  while (isSpace(*s)) s++;
  double sign = 1;
  if (*s == '-' || *s == '+') sign = (*s++ == '-') ? -1 : 1;
  double v = 0;
  while (*s >= '0' && *s <= '9') v = v * 10 + (*s++ - '0');
  if (*s == '.') {
    double f = 0.1;
    for (s++; *s >= '0' && *s <= '9'; s++, f /= 10) v += (*s - '0') * f;
  }
  if (*s == 'e' || *s == 'E') {
    char *e;
    long x = strtol(s + 1, &e, 10);
    if (e != s + 1) {
      s = e;
      v *= pow(10.0, (double)x);
    }
  }
  if (end) *end = (char *)s;
  return sign * v;
}
int atoi(const char *s) { return (int)strtol(s, nullptr, 10); }
long atol(const char *s) { return strtol(s, nullptr, 10); }
double atof(const char *s) { return strtod(s, nullptr); }
int abs(int x) { return x < 0 ? -x : x; }
long labs(long x) { return x < 0 ? -x : x; }

static char *utoaBase(unsigned long v, char *buf, int base, bool upper = false) {
  char tmp[34];
  int i = 0;
  if (base < 2 || base > 36) base = 10;
  do {
    int d = v % base;
    tmp[i++] = (char)(d < 10 ? '0' + d : (upper ? 'A' : 'a') + d - 10);
    v /= base;
  } while (v);
  int j = 0;
  while (i) buf[j++] = tmp[--i];
  buf[j] = 0;
  return buf;
}
char *ltoa(long v, char *buf, int base) {
  if (v < 0 && base == 10) {
    buf[0] = '-';
    utoaBase((unsigned long)(-v), buf + 1, base);
    return buf;
  }
  return utoaBase((unsigned long)v, buf, base);
}
char *itoa(int v, char *buf, int base) { return ltoa(v, buf, base); }
char *utoa(unsigned v, char *buf, int base) { return utoaBase(v, buf, base); }

/** fixed-point formatting of a double with `prec` decimals */
static int fmtFloat(char *out, double v, int prec) {
  char *p = out;
  if (__builtin_isnan(v)) return (int)(strcpy(out, "nan"), 3);
  if (__builtin_isinf(v)) return (int)(strcpy(out, v < 0 ? "-inf" : "inf"), v < 0 ? 4 : 3);
  if (v < 0) *p++ = '-', v = -v;
  if (prec > 9) prec = 9;
  double scale = 1;
  for (int i = 0; i < prec; i++) scale *= 10;
  double r = v * scale + 0.5;
  if (r > 1.8e19) {  // too large for 64-bit integer formatting
    strcpy(p, "ovf");
    return (int)(p - out) + 3;
  }
  unsigned long long whole = (unsigned long long)r;
  unsigned long long ip = whole / (unsigned long long)scale, fp = whole % (unsigned long long)scale;
  char tmp[24];
  int i = 0;
  do tmp[i++] = (char)('0' + ip % 10), ip /= 10;
  while (ip);
  while (i) *p++ = tmp[--i];
  if (prec > 0) {
    *p++ = '.';
    for (int k = prec - 1; k >= 0; k--) {
      p[k] = (char)('0' + fp % 10);
      fp /= 10;
    }
    p += prec;
  }
  *p = 0;
  return (int)(p - out);
}

char *dtostrf(double v, signed char width, unsigned char prec, char *buf) {
  char tmp[40];
  int n = fmtFloat(tmp, v, prec);
  int pad = width > n ? width - n : 0;
  for (int i = 0; i < pad; i++) buf[i] = ' ';
  memcpy(buf + pad, tmp, n + 1);
  return buf;
}

int vsnprintf(char *out, size_t cap, const char *f, va_list ap) {
  size_t n = 0;
  auto put = [&](char c) {
    if (n + 1 < cap) out[n] = c;
    n++;
  };
  for (; *f; f++) {
    if (*f != '%') {
      put(*f);
      continue;
    }
    f++;
    bool left = false, zero = false, plus = false;
    for (;; f++) {
      if (*f == '-') left = true;
      else if (*f == '0') zero = true;
      else if (*f == '+') plus = true;
      else if (*f == ' ') {
      } else break;
    }
    int width = 0, prec = -1;
    if (*f == '*') width = va_arg(ap, int), f++;
    while (*f >= '0' && *f <= '9') width = width * 10 + (*f++ - '0');
    if (*f == '.') {
      f++;
      prec = 0;
      if (*f == '*') prec = va_arg(ap, int), f++;
      while (*f >= '0' && *f <= '9') prec = prec * 10 + (*f++ - '0');
    }
    int lng = 0;
    while (*f == 'l' || *f == 'h' || *f == 'z') {
      if (*f == 'l') lng++;
      f++;
    }
    char buf[72];
    const char *s = buf;
    int len = 0;
    switch (*f) {
      case 'd':
      case 'i': {
        long long v = lng >= 2 ? va_arg(ap, long long) : lng == 1 ? va_arg(ap, long) : va_arg(ap, int);
        char *b = buf;
        if (v < 0) *b++ = '-', v = -v;
        else if (plus) *b++ = '+';
        utoaBase((unsigned long)v, b, 10);
        len = (int)strlen(buf);
        break;
      }
      case 'u':
      case 'x':
      case 'X':
      case 'o': {
        unsigned long long v = lng >= 2 ? va_arg(ap, unsigned long long) : lng == 1 ? va_arg(ap, unsigned long) : va_arg(ap, unsigned int);
        utoaBase((unsigned long)v, buf, *f == 'u' ? 10 : *f == 'o' ? 8 : 16, *f == 'X');
        len = (int)strlen(buf);
        break;
      }
      case 'f':
      case 'F':
      case 'g':
      case 'e': {
        double v = va_arg(ap, double);
#ifdef ARDUINO_ARCH_AVR
        (void)v;  // avr-libc's default printf has no float support: it prints '?'
        strcpy(buf, "?");
#else
        char *b = buf;
        if (plus && v >= 0) *b++ = '+';
        fmtFloat(b, v, prec < 0 ? 6 : prec);
#endif
        len = (int)strlen(buf);
        break;
      }
      case 'c':
        buf[0] = (char)va_arg(ap, int);
        buf[1] = 0;
        len = 1;
        break;
      case 's':
        s = va_arg(ap, const char *);
        if (!s) s = "(null)";
        len = (int)strlen(s);
        if (prec >= 0 && len > prec) len = prec;
        break;
      case 'p':
        buf[0] = '0', buf[1] = 'x';
        utoaBase((unsigned long)va_arg(ap, void *), buf + 2, 16);
        len = (int)strlen(buf);
        break;
      case '%':
        buf[0] = '%', buf[1] = 0, len = 1;
        break;
      default:
        buf[0] = '%', buf[1] = *f, buf[2] = 0, len = 2;
        if (!*f) f--;
    }
    int pad = width > len ? width - len : 0;
    if (!left)
      for (int i = 0; i < pad; i++) put(zero && *f != 's' ? '0' : ' ');
    for (int i = 0; i < len; i++) put(s[i]);
    if (left)
      for (int i = 0; i < pad; i++) put(' ');
  }
  if (cap) out[n < cap ? n : cap - 1] = 0;
  return (int)n;
}
int snprintf(char *out, size_t cap, const char *f, ...) {
  va_list ap;
  va_start(ap, f);
  int n = vsnprintf(out, cap, f, ap);
  va_end(ap);
  return n;
}
int sprintf(char *out, const char *f, ...) {
  va_list ap;
  va_start(ap, f);
  int n = vsnprintf(out, 4096, f, ap);
  va_end(ap);
  return n;
}
}  // extern "C"

// ------------------------------------------------------------------ String
void String::set(const char *s, unsigned int n) {
  reserve(n);
  if (buf_) {
    memcpy(buf_, s, n);
    buf_[n] = 0;
    len_ = n;
  }
}
bool String::reserve(unsigned int n) {
  if (buf_ && cap_ >= n) return true;
  char *nb = (char *)realloc(buf_, n + 1);
  if (!nb) return false;
  if (!buf_) nb[0] = 0;
  buf_ = nb;
  cap_ = n;
  return true;
}
String::String(const char *s) { set(s ? s : "", s ? (unsigned)strlen(s) : 0); }
String::String(const String &s) { set(s.c_str(), s.len_); }
String::String(String &&s) : buf_(s.buf_), len_(s.len_), cap_(s.cap_) { s.buf_ = nullptr, s.len_ = s.cap_ = 0; }
String::String(char c) {
  char b[2] = {c, 0};
  set(b, 1);
}
String::String(int v, unsigned char base) {
  char b[34];
  set(ltoa(v, b, base), (unsigned)strlen(b));
}
String::String(unsigned int v, unsigned char base) {
  char b[34];
  set(utoa(v, b, base), (unsigned)strlen(b));
}
String::String(long v, unsigned char base) {
  char b[34];
  set(ltoa(v, b, base), (unsigned)strlen(b));
}
String::String(unsigned long v, unsigned char base) {
  char b[34];
  set(utoaBase(v, b, base), (unsigned)strlen(b));
}
String::String(float v, unsigned char d) {
  char b[40];
  set(b, (unsigned)fmtFloat(b, v, d));
}
String::String(double v, unsigned char d) {
  char b[40];
  set(b, (unsigned)fmtFloat(b, v, d));
}
String::~String() { free(buf_); }
String &String::operator=(const String &s) {
  if (this != &s) set(s.c_str(), s.len_);
  return *this;
}
String &String::operator=(String &&s) {
  if (this != &s) {
    free(buf_);
    buf_ = s.buf_, len_ = s.len_, cap_ = s.cap_;
    s.buf_ = nullptr, s.len_ = s.cap_ = 0;
  }
  return *this;
}
String &String::operator=(const char *s) {
  set(s ? s : "", s ? (unsigned)strlen(s) : 0);
  return *this;
}
String &String::concat(const char *s) {
  unsigned n = (unsigned)strlen(s);
  if (!reserve(len_ + n)) return *this;
  memcpy(buf_ + len_, s, n + 1);
  len_ += n;
  return *this;
}
String &String::concat(const String &s) {
  String copy(s);  // s may be *this
  return concat(copy.c_str());
}
String &String::concat(char c) {
  char b[2] = {c, 0};
  return concat(b);
}
bool String::equals(const String &s) const { return len_ == s.len_ && !strcmp(c_str(), s.c_str()); }
bool String::equals(const char *s) const { return !strcmp(c_str(), s ? s : ""); }
static char lower(char c) { return c >= 'A' && c <= 'Z' ? c + 32 : c; }
bool String::equalsIgnoreCase(const String &s) const {
  if (len_ != s.len_) return false;
  for (unsigned i = 0; i < len_; i++)
    if (lower(buf_[i]) != lower(s.buf_[i])) return false;
  return true;
}
int String::compareTo(const String &s) const { return strcmp(c_str(), s.c_str()); }
bool String::startsWith(const String &s) const { return s.len_ <= len_ && !strncmp(c_str(), s.c_str(), s.len_); }
bool String::endsWith(const String &s) const { return s.len_ <= len_ && !strcmp(c_str() + len_ - s.len_, s.c_str()); }
int String::indexOf(char c, unsigned from) const {
  for (unsigned i = from; i < len_; i++)
    if (buf_[i] == c) return (int)i;
  return -1;
}
int String::indexOf(const String &s, unsigned from) const {
  if (from > len_) return -1;
  const char *p = strstr(c_str() + from, s.c_str());
  return p ? (int)(p - c_str()) : -1;
}
int String::lastIndexOf(char c) const {
  for (int i = (int)len_ - 1; i >= 0; i--)
    if (buf_[i] == c) return i;
  return -1;
}
String String::substring(unsigned from, unsigned to) const {
  if (from > to) {
    unsigned t = from;
    from = to, to = t;
  }
  if (from > len_) from = len_;
  if (to > len_) to = len_;
  String r;
  r.set(c_str() + from, to - from);
  return r;
}
void String::replace(const String &find, const String &repl) {
  if (!find.len_) return;
  String out;
  unsigned i = 0;
  while (i < len_) {
    if (!strncmp(c_str() + i, find.c_str(), find.len_)) {
      out.concat(repl);
      i += find.len_;
    } else out.concat(buf_[i++]);
  }
  *this = out;
}
void String::remove(unsigned index, unsigned count) {
  if (index >= len_) return;
  if (count > len_ - index) count = len_ - index;
  memmove(buf_ + index, buf_ + index + count, len_ - index - count + 1);
  len_ -= count;
}
void String::toUpperCase() {
  for (unsigned i = 0; i < len_; i++)
    if (buf_[i] >= 'a' && buf_[i] <= 'z') buf_[i] -= 32;
}
void String::toLowerCase() {
  for (unsigned i = 0; i < len_; i++) buf_[i] = lower(buf_[i]);
}
void String::trim() {
  unsigned a = 0, b = len_;
  while (a < b && isSpace(buf_[a])) a++;
  while (b > a && isSpace(buf_[b - 1])) b--;
  *this = substring(a, b);
}
long String::toInt() const { return atol(c_str()); }
float String::toFloat() const { return (float)atof(c_str()); }
double String::toDouble() const { return atof(c_str()); }
String operator+(const String &a, const String &b) {
  String r(a);
  return r.concat(b), r;
}
String operator+(const String &a, const char *b) {
  String r(a);
  return r.concat(b), r;
}
String operator+(const char *a, const String &b) {
  String r(a);
  return r.concat(b), r;
}
String operator+(const String &a, char b) { return a + String(b); }
String operator+(const String &a, int b) { return a + String(b); }
String operator+(const String &a, unsigned int b) { return a + String(b); }
String operator+(const String &a, long b) { return a + String(b); }
String operator+(const String &a, unsigned long b) { return a + String(b); }
String operator+(const String &a, float b) { return a + String(b); }
String operator+(const String &a, double b) { return a + String(b); }

// ------------------------------------------------------------------ Print / Stream / Serial
size_t Print::write(const uint8_t *buf, size_t n) {
  size_t k = 0;
  while (n--) k += write(*buf++);
  return k;
}
size_t Print::write(const char *s) { return s ? write((const uint8_t *)s, strlen(s)) : 0; }
size_t Print::print(long v, int base) {
  char b[40];
  return write(ltoa(v, b, base));
}
size_t Print::print(unsigned long v, int base) {
  char b[40];
  return write(utoaBase(v, b, base));
}
size_t Print::print(double v, int digits) {
  char b[48];
  fmtFloat(b, v, digits);
  return write(b);
}
#ifndef ARDUINO_ARCH_AVR
size_t Print::printf(const char *fmt, ...) {
  char small[256];
  va_list ap;
  va_start(ap, fmt);
  int n = vsnprintf(small, sizeof small, fmt, ap);
  va_end(ap);
  if (n < (int)sizeof small) return write((const uint8_t *)small, n);
  char *big = (char *)malloc(n + 1);
  va_start(ap, fmt);
  vsnprintf(big, n + 1, fmt, ap);
  va_end(ap);
  size_t k = write((const uint8_t *)big, n);
  free(big);
  return k;
}
#endif

