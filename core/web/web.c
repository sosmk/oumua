/* Oumua Core for web browsers: the same engine, compiled to WebAssembly. core.js is the other half. */
#include "../oumua.c"
#undef memcpy
#undef memset
#undef memmove
void *memcpy(void *d, const void *s, size_t n) { char *a = d; const char *b = s; while (n--) *a++ = *b++; return d; }
void *memset(void *d, int c, size_t n) { char *a = d; while (n--) *a++ = (char)c; return d; }
void *memmove(void *d, const void *s, size_t n) { char *a = d; const char *b = s; if (a < b) while (n--) *a++ = *b++; else while (n--) a[n] = b[n]; return d; }
int memcmp(const void *x, const void *y, size_t n) { const uint8_t *a = x, *b = y; for (; n--; a++, b++) if (*a != *b) return *a - *b; return 0; }
void *memchr(const void *x, int c, size_t n) { const uint8_t *a = x; for (; n--; a++) if (*a == (uint8_t)c) return (void *)a; return 0; }
size_t strlen(const char *s) { size_t n = 0; while (s[n]) n++; return n; }
int strcmp(const char *a, const char *b) { while (*a && *a == *b) a++, b++; return (uint8_t)*a - (uint8_t)*b; }
char *strcpy(char *d, const char *s) { memcpy(d, s, strlen(s) + 1); return d; }
char *strcat(char *d, const char *s) { strcpy(d + strlen(d), s); return d; }
char *strchr(const char *s, int c) { for (;; s++) { if (*s == (char)c) return (char *)s; if (!*s) return 0; } }
int atoi(const char *s) { int n = 0, neg = *s == '-'; if (*s == '-' || *s == '+') s++; while (*s >= '0' && *s <= '9') n = n * 10 + *s++ - '0'; return neg ? -n : n; }

extern double core_parse(const char *, size_t); extern int core_exponential(char *, int, double);
double strtod(const char *s, char **end) {
  const char *p = s; if (*p == '-' || *p == '+') p++;
  while (*p >= '0' && *p <= '9') p++;
  if (*p == '.') { p++; while (*p >= '0' && *p <= '9') p++; }
  if ((*p == 'e' || *p == 'E') && ((p[1] >= '0' && p[1] <= '9') || ((p[1] == '-' || p[1] == '+') && p[2] >= '0' && p[2] <= '9'))) { p += 2; while (*p >= '0' && *p <= '9') p++; }
  if (end) *end = (char *)p;
  return core_parse(s, (size_t)(p - s));
}
int vsnprintf(char *o, size_t size, const char *f, va_list a) { /* only what Core uses */
  size_t n = 0; char b[48];
#define OUT(c) do { char c_ = (char)(c); if (n + 1 < size) o[n] = c_; n++; } while (0)
  for (; *f; f++) {
    if (*f != '%') { OUT(*f); continue; }
    int prec = -1, width = 0, longs = 0; f++;
    if (*f == '.') { prec = va_arg(a, int); f += 2; }
    while (*f >= '0' && *f <= '9') width = width * 10 + *f++ - '0';
    while (*f == 'l') { longs++; f++; }
    if (*f == 's') { const char *s = va_arg(a, const char *); for (int i = 0; prec < 0 ? s[i] : i < prec; i++) OUT(s[i]); }
    else if (*f == 'c') OUT(va_arg(a, int));
    else if (*f == 'e') { int k = core_exponential(b, prec, va_arg(a, double)); for (int i = 0; i < k; i++) OUT(b[i]); }
    else if (*f == 'x') { uint32_t v = va_arg(a, uint32_t); while (width-- > 0) OUT("0123456789abcdef"[v >> (width * 4) & 15]); }
    else { fmt_int(b, *f == 'u' ? (int64_t)va_arg(a, uint32_t) : longs == 2 ? va_arg(a, long long) : va_arg(a, int)); for (char *s = b; *s; s++) OUT(*s); }
  }
  if (size) o[n < size ? n : size - 1] = 0;
  return (int)n;
}
int snprintf(char *o, size_t n, const char *f, ...) { va_list a; va_start(a, f); int r = vsnprintf(o, n, f, a); va_end(a); return r; }

extern void core_write(void *, const char *, size_t); extern double core_millis(void *), core_unix(void *), core_random(void *);
extern int core_read(void *, const char *, double *), core_set(void *, const char *, double), core_send(void *, const char *, const char *, size_t), core_receive(void *, const char *, char *, size_t);
extern uint8_t __heap_base; static VM *vm; static uint8_t *code;
#define EXPORT __attribute__((visibility("default")))
/** Makes room for a program and its memory, and returns where to put the program. NULL if the browser has no memory to give. */
EXPORT uint8_t *web_open(size_t program, size_t memory) {
  static oumua_host h = {0, core_write, core_millis, core_unix, core_random, core_read, core_set, core_send, core_receive, 0, 0};
  size_t top = (size_t)&__heap_base + program + memory + 32, have = (size_t)__builtin_wasm_memory_size(0) << 16;
  if (top > have && __builtin_wasm_memory_grow(0, (top - have + 65535) >> 16) == (size_t)-1) return 0;
  code = &__heap_base; vm = oumua_open(code + program, memory, &h); return vm ? code : 0;
}
EXPORT int web_load(size_t n) { return oumua_load(vm, code, n); }
EXPORT int web_step(uint32_t n) { return oumua_step(vm, n); }
EXPORT double web_wait(void) { return oumua_wait_ms(vm); }
EXPORT const char *web_error(void) { return oumua_error(vm); }
EXPORT int web_failed(void) { if (vm->state != OUMUA_FAILED) { vm->state = OUMUA_FAILED; trace(vm); } return OUMUA_FAILED; }
EXPORT size_t web_memory(int peak) { size_t p, n = oumua_memory(vm, &p, 0); return peak ? p : n; }
