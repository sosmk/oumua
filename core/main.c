/* oumua-core: runs a compiled Oumua program on a computer.  oumua-core program.oumb [args]   (OUMUA_MEMORY=64k limits its memory) */
#define _DEFAULT_SOURCE
#include "oumua.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
static void put(void *c, const char *s, size_t n) { (void)c; fwrite(s, 1, n, stdout); }
static double clock_ms(clockid_t id) { struct timespec t; clock_gettime(id, &t); return (double)t.tv_sec * 1e3 + (double)t.tv_nsec / 1e6; }
static double ms(void *c) { (void)c; return clock_ms(CLOCK_MONOTONIC); }
static double wall(void *c) { (void)c; return clock_ms(CLOCK_REALTIME); }
static double rnd(void *c) { (void)c; return drand48(); }
int main(int argc, char **argv) {
  if (argc < 2) { fprintf(stderr, "usage: oumua-core program.oumb [arguments]\n"); return 2; }
  FILE *f = fopen(argv[1], "rb"); if (!f) { fprintf(stderr, "can't open %s\n", argv[1]); return 2; }
  size_t n = 0, cap = 65536; uint8_t *code = malloc(cap);
  for (size_t r; code && (r = fread(code + n, 1, cap - n, f)) > 0;) if ((n += r) == cap) code = realloc(code, cap *= 2);
  fclose(f);
  const char *m = getenv("OUMUA_MEMORY"); char *e; size_t size = 256u << 20;
  if (m) { size = strtoul(m, &e, 10); if (*e == 'k' || *e == 'K') size <<= 10; if (*e == 'm' || *e == 'M') size <<= 20; }
  void *mem = malloc(size); if (!mem || !code) { fprintf(stderr, "out of memory\n"); return 1; }
  srand48((long)time(NULL));
  oumua_host host = {.write = put, .millis = ms, .unix_millis = wall, .random = rnd, .argc = argc - 2, .argv = (const char *const *)argv + 2};
  oumua_vm *vm = oumua_open(mem, size, &host); if (!vm) { fprintf(stderr, "OUMUA_MEMORY is too small\n"); return 2; }
  int s = oumua_load(vm, code, n);
  while (s < OUMUA_DONE) {
    s = oumua_step(vm, 100000);
    if (s == OUMUA_WAITING) { double w = oumua_wait_ms(vm); struct timespec t = {(time_t)(w / 1e3), (long)((w - (double)((time_t)(w / 1e3)) * 1e3) * 1e6)}; fflush(stdout); nanosleep(&t, NULL); }
  }
  fflush(stdout);
  if (s == OUMUA_FAILED) fprintf(stderr, "panic: %s\n", oumua_error(vm));
  if (getenv("OUMUA_STATS")) { size_t peak; oumua_memory(vm, &peak, 0); fprintf(stderr, "[%zu bytes of memory used at most]\n", peak); }
  free(mem); free(code); return s == OUMUA_FAILED;
}
