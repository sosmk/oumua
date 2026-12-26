/* The few standard C functions Core needs, for places without a C library (web browsers). */
#pragma once
#include <stddef.h>
#include <stdint.h>
#include <stdarg.h>
#define memcpy __builtin_memcpy
#define memset __builtin_memset
#define memmove __builtin_memmove
int memcmp(const void *, const void *, size_t); void *memchr(const void *, int, size_t);
size_t strlen(const char *); int strcmp(const char *, const char *); char *strcpy(char *, const char *); char *strcat(char *, const char *); char *strchr(const char *, int);
int atoi(const char *); double strtod(const char *, char **); int snprintf(char *, size_t, const char *, ...); int vsnprintf(char *, size_t, const char *, va_list);
#define NAN __builtin_nan("")
#define INFINITY __builtin_inf()
#define isnan(x) __builtin_isnan(x)
#define isinf(x) __builtin_isinf(x)
#define signbit(x) __builtin_signbit(x)
#define fabs __builtin_fabs
#define floor __builtin_floor
#define ceil __builtin_ceil
#define sqrt __builtin_sqrt
#define copysign __builtin_copysign
double sin(double), cos(double), tan(double), atan2(double, double), log(double), exp(double), pow(double, double), fmod(double, double);
/* An Oumua error unwinds by throwing in JavaScript instead of longjmp. */
typedef int jmp_buf[1];
#define setjmp(b) ((void)(b), 0)
__attribute__((noreturn)) void core_throw(void);
#define longjmp(b, v) core_throw()
