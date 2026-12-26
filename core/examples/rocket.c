/* Putting Oumua inside something: here, a simulated rocket. The rocket is C, its brain is an Oumua program.
 *
 *   oumua build --release examples/rocket_landing.oum -o rocket.oumb
 *   cc -O2 -o rocket core/examples/rocket.c core/oumua.c -lm
 *   ./rocket rocket.oumb [wind 0-3] [metres off course]
 *
 * To use a real sensor or motor instead, change what read() and set() do. The physics is a toy, and is the same as
 * website/demos/rocket/world.js: a test checks that both land in the same place. */
#include "../oumua.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define DT 0.01
#define DEG 57.29577951308232
typedef struct { long ms; double x, y, vx, vy, tilt, spin, fuel, engine, steer, power, wind; int result; } Rocket;

static double gust(Rocket *r) {
  double t = r->ms / 1000.0;
  return r->wind * (0.9 + 0.8 * sin(t * 0.7) + 0.5 * sin(t * 1.9 + 1)) * (r->y < 150 ? 0.2 + r->y / 187.5 : 1);
}
static void tick(Rocket *r) {
  r->ms += 10;
  if (r->result) return;
  r->power += ((r->fuel > 0 ? r->engine : 0) - r->power) * 0.06;
  r->fuel -= r->power * 5.2 * DT; if (r->fuel < 0) r->fuel = 0;
  double push = (r->power * 1000) / (26 + r->fuel * 0.16);
  r->spin += (r->steer * (0.3 + r->power) * 1.6 - r->spin * 0.5 + gust(r) * 0.012) * DT;
  r->tilt += r->spin * DT;
  r->vx += (push * sin(r->tilt) + gust(r) - r->vx * 0.012) * DT;
  r->vy += (push * cos(r->tilt) - 9.81 - r->vy * 0.012) * DT;
  r->x += r->vx * DT; r->y += r->vy * DT;
  if (r->y <= 0) { r->y = 0; r->power = 0; r->result = r->vy > -4 && fabs(r->vx) < 2 && fabs(r->tilt) < 0.12 && fabs(r->x) < 20 ? 1 : -1; }
  else if (r->ms > 180000) r->result = -1;
}

/* ---- the four things the program can do to the outside world ---- */
static int read(void *ctx, const char *name, double *v) {
  Rocket *r = ctx;
  if (!strcmp(name, "altitude")) *v = r->y; else if (!strcmp(name, "speed")) *v = r->vy;
  else if (!strcmp(name, "offset")) *v = r->x; else if (!strcmp(name, "drift")) *v = r->vx;
  else if (!strcmp(name, "tilt")) *v = r->tilt * DEG; else if (!strcmp(name, "spin")) *v = r->spin * DEG;
  else if (!strcmp(name, "fuel")) *v = r->fuel; else if (!strcmp(name, "landed")) *v = r->result;
  else return 0;
  return 1;
}
static int set(void *ctx, const char *name, double v) {
  Rocket *r = ctx;
  if (!strcmp(name, "engine")) r->engine = v > 0 ? (v < 1 ? v : 1) : 0;
  else if (!strcmp(name, "steer")) r->steer = v > -1 ? (v < 1 ? v : 1) : -1;
  else return 0;
  return 1;
}
static int say(void *ctx, const char *name, const char *text, size_t n) {
  if (strcmp(name, "radio")) return 0;
  printf("%6.2f s  %.*s\n", ((Rocket *)ctx)->ms / 1000.0, (int)n, text); return 1;
}
static double millis(void *ctx) { return (double)((Rocket *)ctx)->ms; }

static uint8_t memory[16 * 1024];   /* everything the program will ever use */
static uint8_t program[16 * 1024];

int main(int argc, char **argv) {
  FILE *f = argc > 1 ? fopen(argv[1], "rb") : NULL;
  if (!f) { fprintf(stderr, "usage: rocket rocket.oumb [wind] [offset]\n"); return 2; }
  size_t size = fread(program, 1, sizeof program, f); fclose(f);

  Rocket r = {.x = argc > 3 ? atof(argv[3]) : 260, .y = 1500, .vx = -12, .vy = -90, .tilt = 0.12, .fuel = 100, .wind = argc > 2 ? atof(argv[2]) : 1};
  oumua_host host = {.ctx = &r, .millis = millis, .read = read, .set = set, .send = say};
  oumua_vm *vm = oumua_open(memory, sizeof memory, &host);
  int state = oumua_load(vm, program, size);
  while (state < OUMUA_DONE) {
    state = oumua_step(vm, 1000);
    if (state == OUMUA_WAITING) { long until = r.ms + (long)ceil(oumua_wait_ms(vm)); while (r.ms < until) tick(&r); } /* a real device would do its other work here */
  }
  if (state == OUMUA_FAILED) { fprintf(stderr, "panic: %s\n", oumua_error(vm)); return 1; }
  printf("%s: %.3f m from the centre, %.3f m/s, %.1f%% fuel left\n", r.result > 0 ? "LANDED" : "LOST", r.x, r.vy, r.fuel);
  return r.result < 0;
}
