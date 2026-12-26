/* Oumua Core: a small engine that runs compiled Oumua programs (.oumb) inside anything that can run C.
 *
 *   static uint8_t memory[64 * 1024];
 *   oumua_host host = { .write = my_print, .millis = my_clock, .read = my_sensor, .set = my_motor };
 *   oumua_vm *vm = oumua_open(memory, sizeof memory, &host);
 *   oumua_load(vm, program, program_size);
 *   while (oumua_step(vm, 1000) < OUMUA_DONE) { ...the rest of your firmware, game or app... }
 *
 * Core never calls malloc, never blocks and never uses memory beyond the block you give it.
 * It has no global state, so you can run as many programs side by side as you have memory for.
 */
#ifndef OUMUA_H
#define OUMUA_H
#include <stddef.h>
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif

#define OUMUA_CORE_VERSION "0.1.0"

typedef struct oumua_vm oumua_vm;

/** How the program reaches the outside world. Every function is optional: leave out what a device doesn't have. */
typedef struct {
  void *ctx;                                                   /* passed back to every function below */
  void (*write)(void *ctx, const char *text, size_t length);   /* print() */
  double (*millis)(void *ctx);                                 /* a clock that only goes forward, in ms. sleep() needs it */
  double (*unix_millis)(void *ctx);                            /* the date and time, for time.now() */
  double (*random)(void *ctx);                                 /* 0 up to (not including) 1 */
  int (*read)(void *ctx, const char *name, double *value);     /* device.read(name).  Return 0 if there's no such input */
  int (*set)(void *ctx, const char *name, double value);       /* device.write(name). Return 0 if there's no such output */
  int (*send)(void *ctx, const char *name, const char *text, size_t length);           /* device.send. Return 0 if there's no such channel */
  /* device.receive: copy one waiting message into `buffer` and return its length, -1 if none is waiting, -2 if there's no such channel */
  int (*receive)(void *ctx, const char *name, char *buffer, size_t size);
  int argc; const char *const *argv;                           /* env.args() */
} oumua_host;

enum {
  OUMUA_MORE = 0,     /* there is more to do: call oumua_step again */
  OUMUA_WAITING = 1,  /* the program is sleeping for oumua_wait_ms() more milliseconds */
  OUMUA_DONE = 2,     /* finished */
  OUMUA_FAILED = 3    /* stopped by an error: see oumua_error() */
};

/** Starts an engine inside `memory`. Returns NULL if the block is too small to hold it. */
oumua_vm *oumua_open(void *memory, size_t size, const oumua_host *host);
/** Loads a program. `code` must stay where it is (it can be in flash). Returns OUMUA_MORE, or OUMUA_FAILED. */
int oumua_load(oumua_vm *vm, const uint8_t *code, size_t length);
/** Runs for about `max_steps` loop turns and calls, then comes back to you. */
int oumua_step(oumua_vm *vm, uint32_t max_steps);
/** After OUMUA_WAITING: milliseconds until the program wants to continue. */
double oumua_wait_ms(oumua_vm *vm);
/** After OUMUA_FAILED: what went wrong, then one line for each function it happened in. */
const char *oumua_error(oumua_vm *vm);
/** Memory in use now, and the most ever used, in bytes. Collects garbage first if `collect` is not 0. */
size_t oumua_memory(oumua_vm *vm, size_t *peak, int collect);

#ifdef __cplusplus
}
#endif
#endif
