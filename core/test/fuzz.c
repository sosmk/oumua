/* Damages real programs at random and runs them. Whatever happens, Core must stay inside its memory.
 * Build with -fsanitize=address,undefined.   fuzz <rounds> <seed> program.oumb... */
#include "../oumua.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static double now; static uint64_t s;
static uint32_t rnd(void) { s ^= s << 13; s ^= s >> 7; s ^= s << 17; return (uint32_t)(s >> 16); }
static double ms(void *c) { (void)c; return now; }
static int rd(void *c, const char *n, double *v) { (void)c; *v = (double)strlen(n); return 1; }
static int wr(void *c, const char *n, double v) { (void)c; (void)v; return n[0] != 'x'; }
static int sd(void *c, const char *n, const char *t, size_t k) { (void)c; (void)n; (void)t; (void)k; return 1; }
static int rc(void *c, const char *n, char *b, size_t k) { (void)c; (void)n; memset(b, 'a', k); return (int)(rnd() % (k + 1)); }
static void put(void *c, const char *t, size_t n) { static volatile char sink; (void)c; for (size_t i = 0; i < n; i++) sink = t[i]; (void)sink; }
int main(int argc, char **argv) {
  if (argc < 4) return 2;
  long rounds = atol(argv[1]), count[4] = {0}; s = strtoull(argv[2], 0, 10) * 0x9e3779b97f4a7c15ull + 1;
  oumua_host h = {.write = put, .millis = ms, .unix_millis = ms, .read = rd, .set = wr, .send = sd, .receive = rc};
  for (long r = 0; r < rounds; r++) {
    FILE *f = fopen(argv[3 + rnd() % (uint32_t)(argc - 3)], "rb"); if (!f) return 2;
    static uint8_t buf[1 << 17]; size_t n = fread(buf, 1, sizeof buf, f); fclose(f);
    uint8_t *code = malloc(n ? n : 1); memcpy(code, buf, n); /* exact size, so reading past the end is caught */
    for (uint32_t k = rnd() % 6; k > 0; k--) { size_t at = 5 + rnd() % (n - 5); switch (rnd() % 4) { case 0: code[at] = (uint8_t)rnd(); break; case 1: code[at] ^= (uint8_t)(1u << rnd() % 8); break; case 2: code[at] = (uint8_t)(code[at] + (rnd() & 1 ? 2 : -2)); break; default: code[at] = code[5 + rnd() % (n - 5)]; } }
    if (rnd() % 20 == 0) n = rnd() % n;
    size_t size = 3000 + rnd() % 60000; void *mem = malloc(size);
    oumua_vm *vm = oumua_open(mem, size, &h); int st = OUMUA_FAILED;
    if (vm) { st = oumua_load(vm, code, n); for (int i = 0; i < 40 && st < OUMUA_DONE; i++) { st = oumua_step(vm, 1 + rnd() % 500); if (st == OUMUA_WAITING) now += oumua_wait_ms(vm); if (rnd() % 8 == 0) oumua_memory(vm, NULL, 1); } if (st == OUMUA_FAILED && !oumua_error(vm)[0]) { printf("round %ld: failed without a reason\n", r); return 1; } }
    count[st]++; free(mem); free(code);
  }
  printf("%ld damaged programs: %ld finished, %ld still running, %ld stopped with an error, 0 crashes\n", rounds, count[2], count[0] + count[1], count[3]);
  return 0;
}
