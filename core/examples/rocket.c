/* Putting Oumua inside something: here, a simulated rocket. The rocket is C, its brain is an Oumua program.
 *
 *   oumua build --release examples/rocket_landing.oum -o rocket.oumb
 *   cc -O2 -o rocket core/examples/rocket.c core/oumua.c -lm
 *   ./rocket rocket.oumb wind=-26 gusts=11 cut=600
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
typedef struct {
  double wind, gusts, gravity, air, pad, cut; /* the day it's having. `cut`: an engine fails at this height */
  long ms; double x, y, vx, vy, tilt, spin, fuel, engine, steer, power, engines, felt; int result;
} Rocket;

static double sign(double v) { return v < 0 ? -1 : 1; }
static double mass(Rocket *r) { return 26 + r->fuel * 0.16; }
static double pad_x(Rocket *r) { return r->pad * sin(r->ms / 1000.0 * 0.35); }
static double pad_speed(Rocket *r) { return r->pad * 0.35 * cos(r->ms / 1000.0 * 0.35); }
static double wind(Rocket *r) {
  double t = r->ms / 1000.0, low = r->y < 400 ? 0.35 + (r->y / 400) * 0.65 : 1;
  return (r->wind + r->gusts * (0.6 * sin(t * 0.7) + 0.4 * sin(t * 1.9 + 1))) * low;
}
static void tick(Rocket *r) {
  if (r->result) { r->ms += 10; return; }
  r->ms += 10;
  double m = mass(r), side = r->vx - wind(r);
  r->power += ((r->fuel > 0 ? r->engine : 0) - r->power) * 0.06;
  double share = r->engines / 3, push = (r->power * share * 1000) / m;
  r->fuel -= r->power * share * 5.2 * DT; if (r->fuel < 0) r->fuel = 0;
  double drag_x = (-0.115 * r->air * side * fabs(side)) / m, drag_y = (-0.0155 * r->air * r->vy * fabs(r->vy)) / m;
  r->spin += (r->steer * (0.3 + r->power * share) * 1.6 - r->spin * 0.5 - r->air * side * fabs(side) * 0.00012) * DT;
  r->tilt += r->spin * DT; r->felt = push + drag_x * sin(r->tilt) + drag_y * cos(r->tilt);
  r->vx += (push * sin(r->tilt) + drag_x) * DT;
  r->vy += (push * cos(r->tilt) - r->gravity + drag_y) * DT;
  r->x += r->vx * DT; r->y += r->vy * DT;
  if (r->y <= 0) { r->y = 0; r->power = 0; r->result = r->vy > -4 && fabs(r->vx - pad_speed(r)) < 2 && fabs(r->tilt) < 0.12 && fabs(r->x - pad_x(r)) < 20 ? 1 : -1; }
  else if (r->ms > 240000) r->result = -1;
}

/* ---- the four things the program can do to the outside world ---- */
static int read(void *ctx, const char *name, double *v) {
  Rocket *r = ctx;
#define IS(n, value) if (!strcmp(name, n)) { *v = (value); return 1; }
  IS("altitude", r->y) IS("speed", r->vy) IS("offset", r->x - pad_x(r)) IS("drift", r->vx) IS("tilt", r->tilt * DEG) IS("spin", r->spin * DEG)
  IS("gravity", r->gravity) IS("air", r->air) IS("wind speed", fabs(wind(r))) IS("wind direction", sign(wind(r))) IS("pad speed", pad_speed(r))
  IS("weight", mass(r)) IS("fuel", r->fuel) IS("engines", r->engines) IS("engine power", r->power) IS("felt push", r->felt) IS("landed", r->result)
  return 0;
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
  if (!f) { fprintf(stderr, "usage: rocket rocket.oumb [wind=20] [gusts=8] [gravity=9.8] [air=1] [pad=5] [offset=260] [fuel=100] [cut=600]\n"); return 2; }
  size_t size = fread(program, 1, sizeof program, f); fclose(f);

  Rocket r = {.wind = 14, .gusts = 4, .gravity = 9.8, .air = 1, .x = 260, .y = 1500, .vx = -12, .vy = -90, .tilt = 0.12, .fuel = 100, .engines = 3};
  struct { const char *name; double *value; } settings[] = {{"wind=", &r.wind}, {"gusts=", &r.gusts}, {"gravity=", &r.gravity}, {"air=", &r.air}, {"pad=", &r.pad}, {"offset=", &r.x}, {"fuel=", &r.fuel}, {"cut=", &r.cut}};
  for (int i = 2; i < argc; i++) {
    int known = 0;
    for (size_t k = 0; k < sizeof settings / sizeof *settings; k++) if (!strncmp(argv[i], settings[k].name, strlen(settings[k].name))) { *settings[k].value = atof(argv[i] + strlen(settings[k].name)); known = 1; }
    if (!known) { fprintf(stderr, "don't know '%s'\n", argv[i]); return 2; }
  }
  oumua_host host = {.ctx = &r, .millis = millis, .read = read, .set = set, .send = say};
  oumua_vm *vm = oumua_open(memory, sizeof memory, &host);
  int state = oumua_load(vm, program, size);
  while (state < OUMUA_DONE) {
    state = oumua_step(vm, 1000);
    if (state == OUMUA_WAITING) { /* a real device would do its other work here */
      long until = r.ms + (long)ceil(oumua_wait_ms(vm));
      while (r.ms < until) tick(&r);
      if (r.y < r.cut && r.engines == 3 && !r.result) { r.engines = 2; printf("%6.2f s  An engine just failed\n", r.ms / 1000.0); }
    }
  }
  if (state == OUMUA_FAILED) { fprintf(stderr, "panic: %s\n", oumua_error(vm)); return 1; }
  printf("%s: %.3f m from the centre, %.3f m/s, %.1f%% fuel left\n", r.result > 0 ? "LANDED" : "LOST", r.x - pad_x(&r), r.vy, r.fuel);
  return r.result < 0;
}
