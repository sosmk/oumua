/* Oumua Core. See oumua.h for how to use it and README.md for how it works. */
#include "oumua.h"
#include <math.h>
#include <setjmp.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifndef OUMUA_MAX_FRAMES
#define OUMUA_MAX_FRAMES 20000 /* deepest recursion */
#endif
#ifndef OUMUA_ERROR_SIZE
#define OUMUA_ERROR_SIZE 1024
#endif

/* ================================================================ values */
typedef struct Obj Obj;
typedef enum { T_NIL, T_BOOL, T_INT, T_FLOAT, T_NONE, T_UNINIT, T_OBJ } Tag;
typedef struct { uint8_t t; union { int b; int64_t i; double f; Obj *o; } u; } Value;
typedef enum { O_STR, O_LIST, O_MAP, O_SET, O_SOME, O_OK, O_ERR, O_CELL, O_OBJECT, O_CLOSURE, O_TASK, O_FIBER } OType;
struct Obj { Obj *next, *gray; uint8_t type, mark; };

typedef struct { Obj h; uint32_t len, hash; const char *p; } Str;           /* UTF-8; `p` may point into the program itself */
typedef struct { Obj h; uint32_t len, cap; Value *v; } List;
typedef struct { Obj h; uint32_t used, cap, live, nidx; Value *k, *v; uint32_t *idx; } Map; /* insertion ordered; also used for sets */
typedef struct { Obj h; Value v; } Box;                                     /* Some, Ok, Err, Cell */
typedef struct { const char *name; uint32_t nlen, nfields, nmethods; int32_t init; const uint8_t *fields, *methods, *types; uint32_t tlen; } Class;
typedef struct { Obj h; Class *cls; Value f[]; } Object;
typedef struct { Obj h; uint32_t fn, n; Box *cells[]; } Closure;
typedef struct Fiber Fiber;
typedef struct { Obj h; uint8_t done; Value v; Fiber *first, *last; } Task;
typedef struct { uint32_t fn, ip, base; Closure *clo; } Frame;
struct Fiber { Obj h; Task *task; Fiber *qnext; Value *stack; uint32_t sp, scap; Frame *frames; uint32_t nf, fcap; };

typedef struct { const uint8_t *name, *code, *lines; uint32_t nlen, file, arity, nlocals, ncode, nlines; uint16_t *ops; uint8_t async; } Func;
typedef struct Timer { struct Timer *next; double due; Task *task; } Timer;
typedef Value (*Native)(oumua_vm *, Value *);
typedef struct { const char *name; uint8_t argc; Native fn; } NativeDef;

struct oumua_vm {
  oumua_host host;
  uint8_t *arena; uint32_t arena_size, used, peak, goal, bins[32], binmap;
  Obj *objs, *safe, *gray;          /* objects made since `safe` can't be collected yet */
  jmp_buf jmp;
  char err[OUMUA_ERROR_SIZE]; int errlen, state;
  uint32_t nconst, nnative, nfile, nglobal, nclass, nfunc, entry;
  Value *consts, *globals; const NativeDef **natives; const char **native_names; Str **files; const uint8_t **gnames; Class *classes; Func *funcs;
  Fiber *qfirst, *qlast, *cur; Task *main; Timer *timers; double wait;
  uint32_t ip; int64_t fuel; uint64_t rng; Value pin; /* one extra value the collector must keep */
  char *sb; uint32_t sblen, sbcap;  /* text being built */
  const uint8_t *code; size_t codelen, pos;
};
typedef oumua_vm VM;

#define NIL ((Value){T_NIL, {0}})
#define NONEV ((Value){T_NONE, {0}})
#define UNINITV ((Value){T_UNINIT, {0}})
static inline Value BOOLV(int b) { Value v = {T_BOOL, {0}}; v.u.b = b != 0; return v; }
static inline Value INTV(int64_t i) { Value v; v.t = T_INT; v.u.i = i; return v; }
static inline Value FLT(double f) { Value v; v.t = T_FLOAT; v.u.f = f; return v; }
static inline Value OBJV(void *o) { Value v; v.t = T_OBJ; v.u.o = (Obj *)o; return v; }
static inline int isobj(Value v, OType t) { return v.t == T_OBJ && v.u.o->type == t; }

/** 64-bit multiply that notices overflow. Small devices have no instruction for it, so multiply in halves. */
static int mul_over(int64_t a, int64_t b, int64_t *r) {
#if UINTPTR_MAX > 0xffffffffu
  return __builtin_mul_overflow(a, b, r);
#else
  int neg = (a < 0) != (b < 0); uint64_t x = a < 0 ? 0 - (uint64_t)a : (uint64_t)a, y = b < 0 ? 0 - (uint64_t)b : (uint64_t)b;
  uint32_t xh = (uint32_t)(x >> 32), yh = (uint32_t)(y >> 32), xl = (uint32_t)x, yl = (uint32_t)y;
  uint64_t mid = (uint64_t)xh * yl + (uint64_t)yh * xl, low = (uint64_t)xl * yl, all = (mid << 32) + low;
  if ((xh && yh) || mid >> 32 || all < low || all > (uint64_t)INT64_MAX + (uint64_t)neg) return 1;
  *r = (int64_t)(neg ? 0 - all : all); return 0;
#endif
}

/* ================================================================ errors */
#if defined(__GNUC__)
__attribute__((noreturn, format(printf, 2, 3)))
#endif
static void panic(VM *vm, const char *fmt, ...) {
  va_list a; va_start(a, fmt);
  int n = vsnprintf(vm->err, sizeof vm->err, fmt, a);
  va_end(a);
  vm->errlen = n < 0 ? 0 : n >= (int)sizeof vm->err ? (int)sizeof vm->err - 1 : n;
  longjmp(vm->jmp, 1);
}
#define BAD(vm) panic(vm, "invalid bytecode")

/* ================================================================ memory
 * One block, split into chunks. Each chunk starts with its size (lowest bit: in use) and the size of the one before it,
 * so neighbours join up again when they are freed. */
typedef struct { uint32_t size, prev; } Chunk;
typedef struct { Chunk c; uint32_t fd, bk; } Free;
#define CH(off) ((Chunk *)(vm->arena + (off)))
#define FR(off) ((Free *)(vm->arena + (off)))
#define NOFF 0xffffffffu

static int bin_of(uint32_t size) {
  if (size < 272) return (int)(size >> 4) - 1;
  int b = 16; uint32_t s = size >> 9;
  while (s && b < 31) { s >>= 1; b++; }
  return b;
}
static void bin_add(VM *vm, uint32_t off) {
  int b = bin_of(CH(off)->size); Free *f = FR(off);
  f->bk = NOFF; f->fd = vm->bins[b];
  if (f->fd != NOFF) FR(f->fd)->bk = off;
  vm->bins[b] = off; vm->binmap |= 1u << b;
}
static void bin_del(VM *vm, uint32_t off) {
  int b = bin_of(CH(off)->size); Free *f = FR(off);
  if (f->bk != NOFF) FR(f->bk)->fd = f->fd; else { vm->bins[b] = f->fd; if (f->fd == NOFF) vm->binmap &= ~(1u << b); }
  if (f->fd != NOFF) FR(f->fd)->bk = f->bk;
}
static void set_size(VM *vm, uint32_t off, uint32_t size, uint32_t used) {
  CH(off)->size = size | used; CH(off + size)->prev = size; /* the last chunk is a guard, so this is always inside */
}
static void *take(VM *vm, uint32_t off, uint32_t need) {
  uint32_t have = CH(off)->size;
  bin_del(vm, off);
  if (have - need >= sizeof(Free)) { set_size(vm, off + need, have - need, 0); bin_add(vm, off + need); have = need; }
  set_size(vm, off, have, 1);
  vm->used += have; if (vm->used > vm->peak) vm->peak = vm->used;
  return vm->arena + off + sizeof(Chunk);
}
static void collect(VM *vm);
static void *raw_alloc(VM *vm, size_t n) {
#ifdef OUMUA_STRESS /* for tests: collect before every allocation, so a missing root shows up at once */
  static int busy; if (!busy) { busy = 1; collect(vm); busy = 0; }
#endif
  if (n > 0x7fffff00u) return NULL;
  uint32_t need = ((uint32_t)n + sizeof(Chunk) + 7) & ~7u;
  if (need < sizeof(Free)) need = sizeof(Free);
  int b = bin_of(need);
  for (uint32_t off = vm->bins[b]; off != NOFF; off = FR(off)->fd) if (CH(off)->size >= need) return take(vm, off, need);
  uint32_t rest = b < 31 ? vm->binmap & ~((2u << b) - 1) : 0;
  if (!rest) return NULL;
  b = 0; while (!(rest & 1)) { rest >>= 1; b++; }
  return take(vm, vm->bins[b], need);
}
static void raw_free(VM *vm, void *p) {
  if (!p) return;
  uint32_t off = (uint32_t)((uint8_t *)p - vm->arena) - sizeof(Chunk), size = CH(off)->size & ~1u;
  vm->used -= size;
#ifdef OUMUA_STRESS
  memset(p, 0xDD, size - sizeof(Chunk));
#endif
  uint32_t nx = off + size;
  if (!(CH(nx)->size & 1)) { bin_del(vm, nx); size += CH(nx)->size; }
  if (CH(off)->prev && !(CH(off - CH(off)->prev)->size & 1)) { uint32_t pv = CH(off)->prev; off -= pv; bin_del(vm, off); size += pv; }
  set_size(vm, off, size, 0); bin_add(vm, off);
}

/* Tidies up well before memory is full. Waiting until then would leave what's still in use scattered everywhere, and a
 * program that has run for hours could find no gap big enough for one long text. */
static void *xalloc(VM *vm, size_t n) {
  if (vm->used + n > vm->goal) { collect(vm); vm->goal = vm->used + (vm->used >> 1) + (vm->arena_size >> 3) + (uint32_t)(n < vm->arena_size ? n : 0); }
  void *p = raw_alloc(vm, n);
  if (!p) { collect(vm); p = raw_alloc(vm, n); }
  if (!p) panic(vm, "out of memory");
  return p;
}
/** Grows a block. The old one stays valid (and reachable) until the new one exists. */
static void *xgrow(VM *vm, void *old, size_t oldn, size_t newn) {
  void *p = xalloc(vm, newn);
  if (oldn) memcpy(p, old, oldn);
  raw_free(vm, old);
  return p;
}
static uint32_t more(VM *vm, uint32_t cap, uint32_t need, uint32_t first) {
  uint32_t c = cap ? cap + (cap >> 1) + 1 : first;
  if (c < need) c = need;
  if (c > 0x04000000u) panic(vm, "out of memory");
  return c;
}
static void *newobj(VM *vm, OType type, size_t size) {
  Obj *o = xalloc(vm, size);
  memset(o, 0, size);
  o->type = (uint8_t)type; o->next = vm->objs; vm->objs = o;
  return o;
}

static void mark_obj(VM *vm, void *p) {
  Obj *o = p;
  if (!o || o->mark) return;
  o->mark = 1; o->gray = vm->gray; vm->gray = o;
}
static inline void mark(VM *vm, Value v) { if (v.t == T_OBJ) mark_obj(vm, v.u.o); }
static void collect(VM *vm) {
  for (Obj *o = vm->objs; o && o != vm->safe; o = o->next) mark_obj(vm, o);
  if (vm->consts) for (uint32_t i = 0; i < vm->nconst; i++) mark(vm, vm->consts[i]);
  if (vm->globals) for (uint32_t i = 0; i < vm->nglobal; i++) mark(vm, vm->globals[i]);
  if (vm->files) for (uint32_t i = 0; i < vm->nfile; i++) mark_obj(vm, vm->files[i]);
  for (Fiber *f = vm->qfirst; f; f = f->qnext) mark_obj(vm, f);
  for (Timer *t = vm->timers; t; t = t->next) mark_obj(vm, t->task);
  mark_obj(vm, vm->cur); mark_obj(vm, vm->main); mark(vm, vm->pin);
  while (vm->gray) {
    Obj *o = vm->gray; vm->gray = o->gray;
    switch (o->type) {
      case O_LIST: { List *l = (List *)o; for (uint32_t i = 0; i < l->len; i++) mark(vm, l->v[i]); break; }
      case O_MAP: case O_SET: { Map *m = (Map *)o; for (uint32_t i = 0; i < m->used; i++) { mark(vm, m->k[i]); if (m->v) mark(vm, m->v[i]); } break; }
      case O_SOME: case O_OK: case O_ERR: case O_CELL: mark(vm, ((Box *)o)->v); break;
      case O_OBJECT: { Object *x = (Object *)o; for (uint32_t i = 0; i < x->cls->nfields; i++) mark(vm, x->f[i]); break; }
      case O_CLOSURE: { Closure *c = (Closure *)o; for (uint32_t i = 0; i < c->n; i++) mark_obj(vm, c->cells[i]); break; }
      case O_TASK: { Task *t = (Task *)o; mark(vm, t->v); for (Fiber *f = t->first; f; f = f->qnext) mark_obj(vm, f); break; }
      case O_FIBER: { Fiber *f = (Fiber *)o; mark_obj(vm, f->task); for (uint32_t i = 0; i < f->sp; i++) mark(vm, f->stack[i]); for (uint32_t i = 0; i < f->nf; i++) mark_obj(vm, f->frames[i].clo); break; }
    }
  }
  Obj **at = &vm->objs;
  while (*at) {
    Obj *o = *at;
    if (o->mark) { o->mark = 0; at = &o->next; continue; }
    *at = o->next;
    if (vm->safe == o) vm->safe = o->next;
    if (o->type == O_LIST) raw_free(vm, ((List *)o)->v);
    else if (o->type == O_MAP || o->type == O_SET) { raw_free(vm, ((Map *)o)->k); raw_free(vm, ((Map *)o)->v); raw_free(vm, ((Map *)o)->idx); }
    else if (o->type == O_FIBER) { raw_free(vm, ((Fiber *)o)->stack); raw_free(vm, ((Fiber *)o)->frames); }
    raw_free(vm, o);
  }
}

/* ================================================================ text */
static void sb_add(VM *vm, const char *p, size_t n) {
  if (n > 0x03000000u) panic(vm, "out of memory");
  if (vm->sblen + n > vm->sbcap) {
    uint32_t cap = more(vm, vm->sbcap, vm->sblen + (uint32_t)n, 64);
    vm->sb = xgrow(vm, vm->sb, vm->sblen, cap); vm->sbcap = cap;
  }
  memcpy(vm->sb + vm->sblen, p, n); vm->sblen += (uint32_t)n;
}
static void sb_ch(VM *vm, char c) { sb_add(vm, &c, 1); }
static void sb_z(VM *vm, const char *s) { sb_add(vm, s, strlen(s)); }

static Str *str_alloc(VM *vm, uint32_t n) { /* one block: header, then the text and a zero */
  Str *s = newobj(vm, O_STR, sizeof(Str) + n + 1);
  s->len = n; s->p = (char *)(s + 1);
  return s;
}
static Str *str_new(VM *vm, const char *p, size_t n) {
  if (n > 0x03000000u) panic(vm, "out of memory");
  Str *s = str_alloc(vm, (uint32_t)n);
  memcpy((char *)(s + 1), p, n);
  return s;
}
static Value STR(VM *vm, const char *p, size_t n) { return OBJV(str_new(vm, p, n)); }
static Value sb_take(VM *vm, uint32_t from) {
  Value v = STR(vm, vm->sb ? vm->sb + from : "", vm->sblen - from);
  vm->sblen = from;
  if (!from && vm->sbcap > 256) { raw_free(vm, vm->sb); vm->sb = NULL; vm->sbcap = 0; }
  return v;
}
static uint32_t str_hash(Str *s) {
  if (!s->hash) { uint32_t h = 2166136261u; for (uint32_t i = 0; i < s->len; i++) h = (h ^ (uint8_t)s->p[i]) * 16777619u; s->hash = h ? h : 1; }
  return s->hash;
}
static int str_eq(Str *a, Str *b) { return a == b || (a->len == b->len && !memcmp(a->p, b->p, a->len)); }
static int str_cmp(Str *a, Str *b) {
  int c = memcmp(a->p, b->p, a->len < b->len ? a->len : b->len);
  return c ? c : a->len < b->len ? -1 : a->len > b->len;
}
/* Characters. Broken UTF-8 counts one byte as one character and never reads past the end. */
static uint32_t ch_len(const char *p, const char *end) {
  uint8_t c = (uint8_t)*p; uint32_t n = c < 0x80 ? 1 : c >= 0xf0 && c < 0xf8 ? 4 : c >= 0xe0 && c < 0xf0 ? 3 : c >= 0xc0 && c < 0xe0 ? 2 : 1;
  if ((size_t)(end - p) < n) return 1;
  for (uint32_t i = 1; i < n; i++) if (((uint8_t)p[i] & 0xc0) != 0x80) return 1;
  return n;
}
static uint32_t ch_get(const char *p, uint32_t n) {
  const uint8_t *u = (const uint8_t *)p;
  return n == 1 ? u[0] : n == 2 ? (u[0] & 31u) << 6 | (u[1] & 63u) : n == 3 ? (u[0] & 15u) << 12 | (u[1] & 63u) << 6 | (u[2] & 63u)
    : (u[0] & 7u) << 18 | (u[1] & 63u) << 12 | (u[2] & 63u) << 6 | (u[3] & 63u);
}
static uint32_t ch_put(char *b, uint32_t c) {
  if (c < 0x80) { b[0] = (char)c; return 1; }
  if (c < 0x800) { b[0] = (char)(0xc0 | c >> 6); b[1] = (char)(0x80 | (c & 63)); return 2; }
  if (c < 0x10000) { b[0] = (char)(0xe0 | c >> 12); b[1] = (char)(0x80 | (c >> 6 & 63)); b[2] = (char)(0x80 | (c & 63)); return 3; }
  b[0] = (char)(0xf0 | c >> 18); b[1] = (char)(0x80 | (c >> 12 & 63)); b[2] = (char)(0x80 | (c >> 6 & 63)); b[3] = (char)(0x80 | (c & 63)); return 4;
}
static uint32_t ch_count(const char *p, uint32_t n) { const char *e = p + n; uint32_t c = 0; while (p < e) { p += ch_len(p, e); c++; } return c; }
/** Byte position of character `i` (or the end). */
static uint32_t ch_at(Str *s, int64_t i) { const char *p = s->p, *e = p + s->len; while (i-- > 0 && p < e) p += ch_len(p, e); return (uint32_t)(p - s->p); }
static int is_space(uint32_t c) { return (c >= 9 && c <= 13) || c == 32 || c == 0xa0 || c == 0x1680 || (c >= 0x2000 && c <= 0x200a) || c == 0x2028 || c == 0x2029 || c == 0x202f || c == 0x205f || c == 0x3000 || c == 0xfeff; }

static void fmt_int(char *out, int64_t v) {
  char b[24]; int n = 0; uint64_t u = v < 0 ? 0 - (uint64_t)v : (uint64_t)v;
  do { b[n++] = (char)('0' + u % 10); u /= 10; } while (u);
  if (v < 0) *out++ = '-';
  while (n) *out++ = b[--n];
  *out = 0;
}
/** Shortest digits that read back as the same number, laid out the way JavaScript does. `json` leaves off the ".0". */
static void fmt_float(char *out, double v, int json) {
  if (isnan(v)) { strcpy(out, "NaN"); return; }
  if (isinf(v)) { strcpy(out, v < 0 ? "-Infinity" : "Infinity"); return; }
  if (v == 0) { strcpy(out, json ? "0" : signbit(v) ? "-0.0" : "0.0"); return; }
  char b[40], d[24]; int p, e, n = 0;
  if (v < 0) { *out++ = '-'; v = -v; }
  if (v < 1e15 && v == floor(v)) { fmt_int(out, (int64_t)v); if (!json) strcat(out, ".0"); return; }
  for (p = 0; p < 17; p++) { snprintf(b, sizeof b, "%.*e", p, v); if (strtod(b, NULL) == v) break; }
  char *q = b;
  for (; *q && *q != 'e'; q++) if (*q >= '0' && *q <= '9') d[n++] = *q;
  e = atoi(q + 1);
  while (n > 1 && d[n - 1] == '0') n--;
  d[n] = 0;
  if (e >= 21 || e < -6) { /* 1.5e+21 */
    *out++ = d[0]; if (n > 1) { *out++ = '.'; memcpy(out, d + 1, (size_t)n - 1); out += n - 1; }
    snprintf(out, 14, "e%c%d", e < 0 ? '-' : '+', e < 0 ? -e : e); return;
  }
  if (e < 0) { *out++ = '0'; *out++ = '.'; for (int i = -1; i > e; i--) *out++ = '0'; strcpy(out, d); return; }
  for (int i = 0; i <= e; i++) *out++ = i < n ? d[i] : '0';
  if (n > e + 1) { *out++ = '.'; strcpy(out, d + e + 1); return; }
  *out = 0; if (!json) strcpy(out, ".0");
}
static void sb_quoted(VM *vm, const char *p, uint32_t n) {
  sb_ch(vm, '"');
  for (uint32_t i = 0; i < n; i++) {
    uint8_t c = (uint8_t)p[i]; char b[8];
    if (c == '"' || c == '\\') { b[0] = '\\'; b[1] = (char)c; sb_add(vm, b, 2); }
    else if (c == '\n') sb_z(vm, "\\n"); else if (c == '\r') sb_z(vm, "\\r"); else if (c == '\t') sb_z(vm, "\\t");
    else if (c == 8) sb_z(vm, "\\b"); else if (c == 12) sb_z(vm, "\\f");
    else if (c < 32) { snprintf(b, sizeof b, "\\u%04x", c); sb_z(vm, b); }
    else sb_ch(vm, (char)c);
  }
  sb_ch(vm, '"');
}

/* ================================================================ reading the program */
static uint32_t rd_u(VM *vm, const uint8_t **p, const uint8_t *end) {
  uint32_t r = 0; int s = 0; uint8_t b;
  do { if (*p >= end || s > 28) panic(vm, "damaged program file"); b = *(*p)++; if (s == 28 && (b & 0x70)) panic(vm, "damaged program file"); r |= (uint32_t)(b & 0x7f) << s; s += 7; } while (b & 0x80);
  return r;
}
static const uint8_t *rd_s(VM *vm, const uint8_t **p, const uint8_t *end, uint32_t *n) {
  *n = rd_u(vm, p, end); const uint8_t *s = *p;
  if (*n > (size_t)(end - *p)) panic(vm, "damaged program file");
  *p += *n; return s;
}
static uint32_t rd_n(VM *vm, const uint8_t **p, const uint8_t *end) { /* a count: every item takes at least one byte */
  uint32_t n = rd_u(vm, p, end);
  if (n > (size_t)(end - *p)) panic(vm, "damaged program file");
  return n;
}
/** Text that stays inside the program file instead of being copied. */
static Str *str_static(VM *vm, const uint8_t *p, uint32_t n) { Str *s = newobj(vm, O_STR, sizeof(Str)); s->len = n; s->p = (const char *)p; return s; }
static const uint8_t *item(VM *vm, const uint8_t *p, uint32_t i, uint32_t *n) { /* i-th text in a list already checked by load */
  const uint8_t *end = vm->code + vm->codelen; const uint8_t *s;
  do s = rd_s(vm, &p, end, n); while (i--);
  return s;
}

/* ================================================================ printing values */
static void to_text(VM *vm, Value v, int nested, int depth) {
  char b[48];
  if (depth > 200) { sb_z(vm, "..."); return; }
  switch (v.t) {
    case T_NIL: sb_z(vm, "void"); return;
    case T_BOOL: sb_z(vm, v.u.b ? "true" : "false"); return;
    case T_INT: fmt_int(b, v.u.i); sb_z(vm, b); return;
    case T_FLOAT: fmt_float(b, v.u.f, 0); sb_z(vm, b); return;
    case T_NONE: sb_z(vm, "None"); return;
    case T_UNINIT: sb_z(vm, "<uninitialized>"); return;
    default: break;
  }
  Obj *o = v.u.o; depth++;
  switch (o->type) {
    case O_STR: if (nested) sb_quoted(vm, ((Str *)o)->p, ((Str *)o)->len); else sb_add(vm, ((Str *)o)->p, ((Str *)o)->len); return;
    case O_LIST: { List *l = (List *)o; sb_ch(vm, '['); for (uint32_t i = 0; i < l->len; i++) { if (i) sb_z(vm, ", "); to_text(vm, l->v[i], 1, depth); } sb_ch(vm, ']'); return; }
    case O_MAP: case O_SET: {
      Map *m = (Map *)o; int first = 1; sb_z(vm, o->type == O_SET ? "#{" : "{");
      for (uint32_t i = 0; i < m->used; i++) if (m->k[i].t != T_UNINIT) {
        if (!first) sb_z(vm, ", ");
        first = 0; to_text(vm, m->k[i], 1, depth);
        if (m->v) { sb_z(vm, ": "); to_text(vm, m->v[i], 1, depth); }
      }
      sb_ch(vm, '}'); return;
    }
    case O_SOME: sb_z(vm, "Some("); to_text(vm, ((Box *)o)->v, 1, depth); sb_ch(vm, ')'); return;
    case O_OK: sb_z(vm, "Ok("); if (((Box *)o)->v.t != T_NIL) to_text(vm, ((Box *)o)->v, 1, depth); sb_ch(vm, ')'); return;
    case O_ERR: sb_z(vm, "Err("); to_text(vm, ((Box *)o)->v, 1, depth); sb_ch(vm, ')'); return;
    case O_OBJECT: {
      Object *x = (Object *)o; Class *c = x->cls; sb_add(vm, c->name, c->nlen);
      if (!c->nfields) { sb_z(vm, " {}"); return; }
      sb_z(vm, " { ");
      for (uint32_t i = 0; i < c->nfields; i++) { uint32_t n; const uint8_t *s = item(vm, c->fields, i, &n); if (i) sb_z(vm, ", "); sb_add(vm, (const char *)s, n); sb_z(vm, ": "); to_text(vm, x->f[i], 1, depth); }
      sb_z(vm, " }"); return;
    }
    case O_CLOSURE: { Func *f = &vm->funcs[((Closure *)o)->fn]; sb_z(vm, "<function "); sb_add(vm, (const char *)f->name, f->nlen); sb_ch(vm, '>'); return; }
    case O_TASK: sb_z(vm, ((Task *)o)->done ? "<task done>" : "<task pending>"); return;
    default: sb_z(vm, "<value>");
  }
}
static Value text_of(VM *vm, Value v) { if (isobj(v, O_STR)) return v; uint32_t from = vm->sblen; to_text(vm, v, 0, 0); return sb_take(vm, from); }

/* ================================================================ lists, maps and comparing */
static List *list_new(VM *vm, uint32_t cap) {
  List *l = newobj(vm, O_LIST, sizeof(List));
  if (cap) { if (cap > 0x04000000u) panic(vm, "out of memory"); l->v = xalloc(vm, cap * sizeof(Value)); l->cap = cap; }
  return l;
}
static void list_push(VM *vm, List *l, Value v) {
  if (l->len == l->cap) { uint32_t c = more(vm, l->cap, l->len + 1, 4); l->v = xgrow(vm, l->v, l->len * sizeof(Value), c * sizeof(Value)); l->cap = c; }
  l->v[l->len++] = v;
}
static uint32_t hash_of(Value v) {
  uint64_t x;
  switch (v.t) {
    case T_BOOL: return v.u.b ? 7u : 3u;
    case T_INT: x = (uint64_t)v.u.i; break;
    case T_FLOAT: { double f = v.u.f == 0 ? 0 : v.u.f; if (isnan(f)) return 11; memcpy(&x, &f, 8); break; }
    case T_OBJ: if (v.u.o->type == O_STR) return str_hash((Str *)v.u.o); x = (uint64_t)(uintptr_t)v.u.o; break;
    default: return v.t;
  }
  x ^= x >> 33; x *= 0xff51afd7ed558ccdull; x ^= x >> 33; return (uint32_t)x;
}
static int same_key(Value a, Value b) {
  if (a.t != b.t) return 0;
  switch (a.t) {
    case T_BOOL: return a.u.b == b.u.b;
    case T_INT: return a.u.i == b.u.i;
    case T_FLOAT: return a.u.f == b.u.f || (isnan(a.u.f) && isnan(b.u.f));
    case T_OBJ: return a.u.o == b.u.o || (a.u.o->type == O_STR && b.u.o->type == O_STR && str_eq((Str *)a.u.o, (Str *)b.u.o));
    default: return a.t != T_UNINIT;
  }
}
static Map *map_new(VM *vm, OType t) { return newobj(vm, t, sizeof(Map)); }
static int64_t map_find(Map *m, Value k) {
  if (!m->nidx) { for (uint32_t i = 0; i < m->used; i++) if (same_key(m->k[i], k)) return i; return -1; }
  uint32_t mask = m->nidx - 1;
  for (uint32_t h = hash_of(k) & mask;; h = (h + 1) & mask) { uint32_t e = m->idx[h]; if (!e) return -1; if (same_key(m->k[e - 1], k)) return e - 1; }
}
static void map_index(Map *m) {
  memset(m->idx, 0, m->nidx * sizeof(uint32_t));
  for (uint32_t i = 0; i < m->used; i++) if (m->k[i].t != T_UNINIT) { uint32_t mask = m->nidx - 1, h = hash_of(m->k[i]) & mask; while (m->idx[h]) h = (h + 1) & mask; m->idx[h] = i + 1; }
}
static void map_set(VM *vm, Map *m, Value k, Value v) {
  int64_t at = map_find(m, k);
  if (at >= 0) { if (m->v) m->v[at] = v; return; }
  if (m->used == m->cap) {
    if (m->live <= m->used / 2 && m->used) { /* squeeze out removed entries */
      uint32_t j = 0;
      for (uint32_t i = 0; i < m->used; i++) if (m->k[i].t != T_UNINIT) { m->k[j] = m->k[i]; if (m->v) m->v[j] = m->v[i]; j++; }
      m->used = j; if (m->nidx) map_index(m);
    } else {
      uint32_t c = more(vm, m->cap, m->used + 1, 4), nidx = 0;
      if (c > 8) { nidx = 16; while (nidx < c * 2) nidx *= 2; }
      /* allocate everything first, so running out of memory leaves the map as it was */
      Value *nk = xalloc(vm, c * sizeof(Value)), *nv = NULL; uint32_t *ni = NULL;
      if (m->h.type == O_MAP && !(nv = raw_alloc(vm, c * sizeof(Value)))) { collect(vm); nv = raw_alloc(vm, c * sizeof(Value)); if (!nv) { raw_free(vm, nk); panic(vm, "out of memory"); } }
      if (nidx && !(ni = raw_alloc(vm, nidx * sizeof(uint32_t)))) { collect(vm); ni = raw_alloc(vm, nidx * sizeof(uint32_t)); if (!ni) { raw_free(vm, nk); raw_free(vm, nv); panic(vm, "out of memory"); } }
      if (m->used) { memcpy(nk, m->k, m->used * sizeof(Value)); if (nv) memcpy(nv, m->v, m->used * sizeof(Value)); }
      raw_free(vm, m->k); raw_free(vm, m->v); m->k = nk; m->v = nv; m->cap = c;
      if (nidx) { raw_free(vm, m->idx); m->idx = ni; m->nidx = nidx; map_index(m); }
    }
  }
  uint32_t i = m->used++; m->k[i] = k; if (m->v) m->v[i] = v; m->live++;
  if (m->nidx) { uint32_t mask = m->nidx - 1, h = hash_of(k) & mask; while (m->idx[h]) h = (h + 1) & mask; m->idx[h] = i + 1; }
}
static int map_del(Map *m, Value k) {
  int64_t at = map_find(m, k);
  if (at < 0) return 0;
  m->k[at] = UNINITV; if (m->v) m->v[at] = NIL;
  m->live--;
  if (m->nidx) map_index(m);
  if (!m->live) m->used = 0;
  return 1;
}
static List *map_list(VM *vm, Map *m, Value *from) { List *l = list_new(vm, m->live); for (uint32_t i = 0; i < m->used; i++) if (m->k[i].t != T_UNINIT) l->v[l->len++] = from[i]; return l; }

static int equal(VM *vm, Value a, Value b, int depth) {
  if (a.t != T_OBJ || b.t != T_OBJ) { if (a.t == T_FLOAT && b.t == T_FLOAT) return a.u.f == b.u.f; return same_key(a, b); }
  if (a.u.o == b.u.o) return 1;
  if (a.u.o->type != b.u.o->type) return 0;
  if (depth > 1000) panic(vm, "stack overflow (recursion too deep)");
  switch (a.u.o->type) {
    case O_STR: return str_eq((Str *)a.u.o, (Str *)b.u.o);
    case O_LIST: { List *x = (List *)a.u.o, *y = (List *)b.u.o; if (x->len != y->len) return 0; for (uint32_t i = 0; i < x->len; i++) if (!equal(vm, x->v[i], y->v[i], depth + 1)) return 0; return 1; }
    case O_MAP: case O_SET: {
      Map *x = (Map *)a.u.o, *y = (Map *)b.u.o; if (x->live != y->live) return 0;
      for (uint32_t i = 0; i < x->used; i++) if (x->k[i].t != T_UNINIT) { int64_t j = map_find(y, x->k[i]); if (j < 0 || (x->v && !equal(vm, x->v[i], y->v[j], depth + 1))) return 0; }
      return 1;
    }
    case O_SOME: case O_OK: case O_ERR: return equal(vm, ((Box *)a.u.o)->v, ((Box *)b.u.o)->v, depth + 1);
    default: return 0;
  }
}
static Value box(VM *vm, OType t, Value v) { vm->pin = v; Box *b = newobj(vm, t, sizeof(Box)); b->v = v; return OBJV(b); }
#define SOME(v) box(vm, O_SOME, v)
#define OKV(v) box(vm, O_OK, v)
#define ERRZ(z) box(vm, O_ERR, STR(vm, z, strlen(z)))

/* ================================================================ tasks */
static void enqueue(VM *vm, Fiber *f) { f->qnext = NULL; if (vm->qlast) vm->qlast->qnext = f; else vm->qfirst = f; vm->qlast = f; }
static void push_value(VM *vm, Fiber *f, Value v) {
  if (f->sp == f->scap) { uint32_t c = more(vm, f->scap, f->sp + 1, 16); if (v.t == T_OBJ) vm->pin = v; f->stack = xgrow(vm, f->stack, f->sp * sizeof(Value), c * sizeof(Value)); f->scap = c; }
  f->stack[f->sp++] = v;
}
static void push_frame(VM *vm, Fiber *f, uint32_t fn, uint32_t base, Closure *clo) {
  if (f->nf >= OUMUA_MAX_FRAMES) panic(vm, "stack overflow (recursion too deep)");
  if (f->nf == f->fcap) { uint32_t c = more(vm, f->fcap, f->nf + 1, 4); f->frames = xgrow(vm, f->frames, f->nf * sizeof(Frame), c * sizeof(Frame)); f->fcap = c; }
  f->frames[f->nf++] = (Frame){fn, 0, base, clo};
}
static Fiber *spawn(VM *vm, uint32_t fn, const Value *args, uint32_t argc, Closure *clo) {
  Fiber *f = newobj(vm, O_FIBER, sizeof(Fiber)); Func *fu = &vm->funcs[fn];
  f->task = newobj(vm, O_TASK, sizeof(Task));
  f->stack = xalloc(vm, (fu->nlocals + 8) * sizeof(Value)); f->scap = fu->nlocals + 8;
  for (uint32_t i = 0; i < argc; i++) f->stack[f->sp++] = args[i];
  while (f->sp < fu->nlocals) f->stack[f->sp++] = NIL;
  push_frame(vm, f, fn, 0, clo);
  enqueue(vm, f);
  return f;
}
static void finish_task(VM *vm, Task *t, Value v) {
  t->done = 1; t->v = v;
  while (t->first) { Fiber *f = t->first; t->first = f->qnext; enqueue(vm, f); push_value(vm, f, v); }
  t->last = NULL;
}
static Value done_task(VM *vm, Value v) { Task *t = newobj(vm, O_TASK, sizeof(Task)); t->done = 1; t->v = v; return OBJV(t); }

#include "natives.inc"

/* ================================================================ the interpreter */
enum {
  NOP = 0, CONST, LNIL, LTRUE, LFALSE, POP, DUP, DUP2,
  LOAD_LOCAL = 10, STORE_LOCAL, LOAD_GLOBAL, STORE_GLOBAL, BOX, LOAD_CELL, STORE_CELL, LOAD_UPVAL, STORE_UPVAL,
  ADD_I = 20, SUB_I, MUL_I, DIV_I, MOD_I, NEG_I, ADD_F, SUB_F, MUL_F, DIV_F, MOD_F, NEG_F,
  CONCAT = 35, EQ, NE, LT, LE, GT, GE, NOT,
  JUMP = 45, JUMP_IF_FALSE, JUMP_IF_TRUE,
  CALL = 50, CALL_NATIVE, CALL_CLOSURE, CALL_METHOD, RETURN, CLOSURE,
  NEW_LIST = 60, NEW_MAP, NEW_SET, INDEX_GET, INDEX_SET, NEW_OBJECT, GET_FIELD, SET_FIELD,
  SOME_ = 70, NONE_, OK_, ERR_, IS_SOME, IS_OK, UNWRAP,
  STRINGIFY = 80, ITER_ARRAY, LEN, ARRAY_GET, AWAIT, LAST_OP
};
/* operands per instruction; 9 = not an instruction. CLOSURE has 2 more for each captured variable. */
static const uint8_t OPERANDS[LAST_OP] = {
  0, 1, 0, 0, 0, 0, 0, 0, 9, 9,  1, 1, 1, 1, 1, 1, 1, 1, 1, 9,  0, 0, 0, 0, 0, 0, 0, 0, 0, 0,  0, 0, 9, 9, 9, 0, 0, 0, 0, 0,
  0, 0, 0, 9, 9, 1, 1, 1, 9, 9,  2, 2, 1, 2, 0, 2, 9, 9, 9, 9,  1, 1, 1, 0, 0, 1, 1, 1, 9, 9,  0, 0, 0, 0, 0, 0, 0, 9, 9, 9,  0, 0, 0, 0, 0,
};

/** Unpacks and checks a function the first time it is called, so unused library code costs no memory. */
static uint16_t *prepare(VM *vm, uint32_t fi) {
  Func *f = &vm->funcs[fi]; const uint8_t *p = f->code, *end = vm->code + vm->codelen;
  uint32_t n = f->ncode;
  uint16_t *c = xalloc(vm, (n + 1) * sizeof(uint16_t)); uint8_t *starts = raw_alloc(vm, n / 8 + 1);
  if (!starts) { collect(vm); starts = raw_alloc(vm, n / 8 + 1); }
  const char *why = !starts ? "out of memory" : NULL;
  if (!why) {
    for (uint32_t i = 0; i < n; i++) { uint32_t z = rd_u(vm, &p, end); if (z & 1 || z > 131070) { why = "this function is too big for Oumua Core"; z = 0; } c[i] = (uint16_t)(z >> 1); }
    c[n] = 0xffff; memset(starts, 0, n / 8 + 1);
  }
  for (int pass = 0; pass < 2 && !why; pass++) for (uint32_t pc = 0; pc < n && !why;) {
    uint32_t op = c[pc], k = op < LAST_OP ? OPERANDS[op] : 9, a = pc + 1 < n ? c[pc + 1] : 0, max = 0xffffffffu;
    if (k == 9) { why = "invalid bytecode"; break; }
    if (op == CLOSURE) { if (pc + 2 >= n) { why = "invalid bytecode"; break; } k = 2 + 2u * c[pc + 2]; }
    if (pc + k >= n) { why = "invalid bytecode"; break; }
    if (!pass) starts[pc / 8] |= (uint8_t)(1 << pc % 8);
    switch (op) {
      case CONST: case CALL_METHOD: max = vm->nconst; break;
      case LOAD_LOCAL: case STORE_LOCAL: case BOX: case LOAD_CELL: case STORE_CELL: max = f->nlocals; break;
      case LOAD_GLOBAL: case STORE_GLOBAL: max = vm->nglobal; break;
      case CALL: case CLOSURE: max = vm->nfunc; break;
      case CALL_NATIVE: max = vm->nnative; break;
      case NEW_OBJECT: max = vm->nclass; break;
      case JUMP: case JUMP_IF_FALSE: case JUMP_IF_TRUE: if (pass && (a >= n || !(starts[a / 8] >> a % 8 & 1))) why = "invalid bytecode"; break;
    }
    if (a >= max) why = "invalid bytecode";
    if (op == CLOSURE) for (uint32_t i = 0; i < c[pc + 2]; i++) if (c[pc + 3 + 2 * i] == 0 && c[pc + 4 + 2 * i] >= f->nlocals) why = "invalid bytecode";
    pc += 1 + k;
  }
  raw_free(vm, starts);
  if (why) { raw_free(vm, c); panic(vm, "%s", why); }
  return f->ops = c;
}

static int32_t find_method(VM *vm, Class *c, Str *name) {
  const uint8_t *p = c->methods, *end = vm->code + vm->codelen; uint32_t n;
  for (uint32_t i = 0; i < c->nmethods; i++) { const uint8_t *s = rd_s(vm, &p, end, &n); uint32_t fn = rd_u(vm, &p, end); if (n == name->len && !memcmp(s, name->p, n)) return (int32_t)fn; }
  return -1;
}
static uint32_t list_at(VM *vm, List *l, int64_t i) { if (i < 0 || i >= (int64_t)l->len) panic(vm, "list index %lld out of bounds (length %u)", (long long)i, (unsigned)l->len); return (uint32_t)i; }

static Value index_get(VM *vm, Value o, Value i) {
  if (isobj(o, O_LIST) && i.t == T_INT) return ((List *)o.u.o)->v[list_at(vm, (List *)o.u.o, i.u.i)];
  if (isobj(o, O_MAP)) {
    int64_t at = map_find((Map *)o.u.o, i);
    if (at < 0) { uint32_t from = vm->sblen; to_text(vm, i, 1, 0); int n = (int)(vm->sblen - from); vm->sblen = from; panic(vm, "key %.*s not found in map", n, vm->sb + from); }
    return ((Map *)o.u.o)->v[at];
  }
  if (isobj(o, O_STR) && i.t == T_INT) {
    Str *s = (Str *)o.u.o; uint32_t n = ch_count(s->p, s->len);
    if (i.u.i < 0 || i.u.i >= n) panic(vm, "string index %lld out of bounds (length %u)", (long long)i.u.i, (unsigned)n);
    uint32_t at = ch_at(s, i.u.i); return STR(vm, s->p + at, ch_len(s->p + at, s->p + s->len));
  }
  BAD(vm);
}

/** Runs one fiber until it finishes, waits, or the steps run out. Returns 1 only when the steps ran out. */
static int run_fiber(VM *vm, Fiber *F) {
  Frame *fr; Func *fn; uint16_t *code; uint32_t ip, base, sp, floor_; Value *st;
#define LOADF() (fr = &F->frames[F->nf - 1], fn = &vm->funcs[fr->fn], code = fn->ops ? fn->ops : prepare(vm, fr->fn), fr = &F->frames[F->nf - 1], ip = fr->ip, base = fr->base, st = F->stack, sp = F->sp, floor_ = base + fn->nlocals)
#define SAVE() (F->sp = sp, fr->ip = ip)
#define NEED(n) do { if (sp < floor_ + (uint32_t)(n)) BAD(vm); } while (0)
#define PUSH(x) do { Value x_ = (x); if (sp == F->scap) { F->sp = sp; push_value(vm, F, x_); sp = F->sp; st = F->stack; } else st[sp++] = x_; } while (0)
#define A st[sp - 2]
#define B st[sp - 1]
#define INTS() do { NEED(2); if (A.t != T_INT || B.t != T_INT) BAD(vm); } while (0)
#define FLTS() do { NEED(2); if (A.t != T_FLOAT || B.t != T_FLOAT) BAD(vm); } while (0)
  LOADF();
  for (;;) {
    vm->safe = vm->objs; vm->ip = ip;
    uint32_t op = code[ip++];
    switch (op) {
      case NOP: break;
      case CONST: PUSH(vm->consts[code[ip++]]); break;
      case LNIL: PUSH(NIL); break;
      case LTRUE: PUSH(BOOLV(1)); break;
      case LFALSE: PUSH(BOOLV(0)); break;
      case POP: NEED(1); sp--; break;
      case DUP: NEED(1); PUSH(B); break;
      case DUP2: { NEED(2); Value a = A, b = B; PUSH(a); PUSH(b); break; }
      case LOAD_LOCAL: PUSH(st[base + code[ip++]]); break;
      case STORE_LOCAL: NEED(1); st[base + code[ip++]] = st[--sp]; break;
      case LOAD_GLOBAL: {
        uint32_t g = code[ip++], n;
        if (vm->globals[g].t == T_UNINIT) { const uint8_t *q = vm->gnames[g], *s = rd_s(vm, &q, vm->code + vm->codelen, &n); panic(vm, "global '%.*s' was used before it was initialised", (int)n, (const char *)s); }
        PUSH(vm->globals[g]); break;
      }
      case STORE_GLOBAL: NEED(1); vm->globals[code[ip++]] = st[--sp]; break;
      case BOX: { uint32_t s = base + code[ip++]; SAVE(); Value c = box(vm, O_CELL, st[s]); st[s] = c; break; }
      case LOAD_CELL: { Value c = st[base + code[ip++]]; if (!isobj(c, O_CELL)) BAD(vm); PUSH(((Box *)c.u.o)->v); break; }
      case STORE_CELL: { NEED(1); Value c = st[base + code[ip++]]; if (!isobj(c, O_CELL)) BAD(vm); ((Box *)c.u.o)->v = st[--sp]; break; }
      case LOAD_UPVAL: { uint32_t i = code[ip++]; if (!fr->clo || i >= fr->clo->n) BAD(vm); PUSH(fr->clo->cells[i]->v); break; }
      case STORE_UPVAL: { NEED(1); uint32_t i = code[ip++]; if (!fr->clo || i >= fr->clo->n) BAD(vm); fr->clo->cells[i]->v = st[--sp]; break; }

      case ADD_I: INTS(); if (__builtin_add_overflow(A.u.i, B.u.i, &A.u.i)) panic(vm, "integer overflow"); sp--; break;
      case SUB_I: INTS(); if (__builtin_sub_overflow(A.u.i, B.u.i, &A.u.i)) panic(vm, "integer overflow"); sp--; break;
      case MUL_I: INTS(); if (mul_over(A.u.i, B.u.i, &A.u.i)) panic(vm, "integer overflow"); sp--; break;
      case DIV_I: INTS(); if (!B.u.i) panic(vm, "integer division by zero"); if (B.u.i == -1) { if (A.u.i == INT64_MIN) panic(vm, "integer overflow"); A.u.i = -A.u.i; } else A.u.i /= B.u.i; sp--; break;
      case MOD_I: INTS(); if (!B.u.i) panic(vm, "integer modulo by zero"); A.u.i = B.u.i == -1 ? 0 : A.u.i % B.u.i; sp--; break;
      case NEG_I: NEED(1); if (B.t != T_INT) BAD(vm); if (B.u.i == INT64_MIN) panic(vm, "integer overflow"); B.u.i = -B.u.i; break;
      case ADD_F: FLTS(); A.u.f += B.u.f; sp--; break;
      case SUB_F: FLTS(); A.u.f -= B.u.f; sp--; break;
      case MUL_F: FLTS(); A.u.f *= B.u.f; sp--; break;
      case DIV_F: FLTS(); A.u.f /= B.u.f; sp--; break;
      case MOD_F: FLTS(); A.u.f = fmod(A.u.f, B.u.f); sp--; break;
      case NEG_F: NEED(1); if (B.t != T_FLOAT) BAD(vm); B.u.f = -B.u.f; break;
      case CONCAT: {
        NEED(2); if (!isobj(A, O_STR) || !isobj(B, O_STR)) BAD(vm);
        Str *a = (Str *)A.u.o, *b = (Str *)B.u.o; if ((uint64_t)a->len + b->len > 0x03000000u) panic(vm, "out of memory");
        SAVE(); Str *s = str_alloc(vm, a->len + b->len); memcpy((char *)(s + 1), a->p, a->len); memcpy((char *)(s + 1) + a->len, b->p, b->len);
        sp--; B = OBJV(s); break;
      }
      case EQ: case NE: { NEED(2); int e = equal(vm, A, B, 0); sp--; B = BOOLV(op == EQ ? e : !e); break; }
      case LT: case LE: case GT: case GE: {
        NEED(2); int r;
#define CMP(x, y) (op == LT ? (x) < (y) : op == LE ? (x) <= (y) : op == GT ? (x) > (y) : (x) >= (y))
        if (A.t == T_INT && B.t == T_INT) r = CMP(A.u.i, B.u.i);
        else if (A.t == T_FLOAT && B.t == T_FLOAT) r = CMP(A.u.f, B.u.f);
        else if (isobj(A, O_STR) && isobj(B, O_STR)) { int c = str_cmp((Str *)A.u.o, (Str *)B.u.o); r = CMP(c, 0); }
        else BAD(vm);
        sp--; B = BOOLV(r); break;
      }
      case NOT: NEED(1); if (B.t != T_BOOL) BAD(vm); B.u.b = !B.u.b; break;

/* Every jump backwards costs a step, so no loop can keep the device to itself. */
#define GO(t_) do { uint32_t t = (t_); int back = t < ip; ip = t; if (back && --vm->fuel <= 0) { SAVE(); return 1; } } while (0)
      case JUMP: GO(code[ip]); break;
      case JUMP_IF_FALSE: { uint32_t to = code[ip++]; NEED(1); if (B.t != T_BOOL) BAD(vm); if (!st[--sp].u.b) GO(to); break; }
      case JUMP_IF_TRUE: { uint32_t to = code[ip++]; NEED(1); if (B.t != T_BOOL) BAD(vm); if (st[--sp].u.b) GO(to); break; }

      case CALL: case CALL_CLOSURE: case CALL_METHOD: {
        uint32_t target, argc; Closure *clo = NULL;
        if (op == CALL) { target = code[ip++]; argc = code[ip++]; NEED(argc); }
        else if (op == CALL_CLOSURE) {
          argc = code[ip++]; NEED(argc + 1); uint32_t at = sp - argc - 1;
          if (!isobj(st[at], O_CLOSURE)) BAD(vm);
          clo = (Closure *)st[at].u.o; target = clo->fn;
          memmove(st + at, st + at + 1, argc * sizeof(Value)); sp--;
          vm->pin = OBJV(clo); /* it just left the stack; keep it until its frame holds it */
        } else {
          Value nm = vm->consts[code[ip++]]; argc = code[ip++] + 1u; NEED(argc); Value r = st[sp - argc];
          if (!isobj(r, O_OBJECT) || !isobj(nm, O_STR)) BAD(vm);
          Class *c = ((Object *)r.u.o)->cls; int32_t m = find_method(vm, c, (Str *)nm.u.o);
          if (m < 0) panic(vm, "object of class %.*s has no method '%.*s'", (int)c->nlen, c->name, (int)((Str *)nm.u.o)->len, ((Str *)nm.u.o)->p);
          target = (uint32_t)m;
        }
        Func *tf = &vm->funcs[target];
        if (argc != tf->arity) BAD(vm);
        SAVE();
        if (tf->async) {
          Fiber *child = spawn(vm, target, st + sp - argc, argc, clo);
          sp -= argc; PUSH(OBJV(child->task));
        } else {
          for (uint32_t i = argc; i < tf->nlocals; i++) push_value(vm, F, NIL);
          push_frame(vm, F, target, F->sp - tf->nlocals, clo);
          LOADF();
        }
        if (--vm->fuel <= 0) { SAVE(); return 1; }
        break;
      }
      case CALL_NATIVE: {
        uint32_t ni = code[ip++], argc = code[ip++]; NEED(argc); SAVE();
        const NativeDef *d = vm->natives[ni];
        if (!d) panic(vm, "this program uses '%s', which this device doesn't have", vm->native_names[ni]);
        if (d->argc != argc) BAD(vm);
        Value r = d->fn(vm, st + sp - argc);
        sp -= argc; PUSH(r); vm->fuel--; break;
      }
      case RETURN: {
        NEED(1); Value v = B; F->nf--; F->sp = base;
        if (!F->nf) { finish_task(vm, F->task, v); return 0; }
        LOADF(); PUSH(v); break;
      }
      case CLOSURE: {
        uint32_t f = code[ip++], n = code[ip++]; SAVE();
        Closure *c = newobj(vm, O_CLOSURE, sizeof(Closure) + n * sizeof(Box *)); c->fn = f;
        for (uint32_t i = 0; i < n; i++) {
          uint32_t kind = code[ip++], idx = code[ip++];
          if (kind == 0) { Value b = st[base + idx]; if (!isobj(b, O_CELL)) BAD(vm); c->cells[i] = (Box *)b.u.o; }
          else { if (!fr->clo || idx >= fr->clo->n) BAD(vm); c->cells[i] = fr->clo->cells[idx]; }
        }
        c->n = n; PUSH(OBJV(c)); break;
      }

      case NEW_LIST: { uint32_t n = code[ip++]; NEED(n); SAVE(); List *l = list_new(vm, n); if (n) memcpy(l->v, st + sp - n, n * sizeof(Value)); l->len = n; sp -= n; PUSH(OBJV(l)); break; }
      case NEW_SET: { uint32_t n = code[ip++]; NEED(n); SAVE(); Map *m = map_new(vm, O_SET); for (uint32_t i = sp - n; i < sp; i++) map_set(vm, m, st[i], NIL); sp -= n; PUSH(OBJV(m)); break; }
      case NEW_MAP: { uint32_t n = 2u * code[ip++]; NEED(n); SAVE(); Map *m = map_new(vm, O_MAP); for (uint32_t i = sp - n; i < sp; i += 2) map_set(vm, m, st[i], st[i + 1]); sp -= n; PUSH(OBJV(m)); break; }
      case INDEX_GET: { NEED(2); SAVE(); Value v = index_get(vm, A, B); sp--; B = v; break; }
      case INDEX_SET: {
        NEED(3); SAVE(); Value o = st[sp - 3];
        if (isobj(o, O_LIST) && A.t == T_INT) ((List *)o.u.o)->v[list_at(vm, (List *)o.u.o, A.u.i)] = B;
        else if (isobj(o, O_MAP)) map_set(vm, (Map *)o.u.o, A, B);
        else BAD(vm);
        sp -= 3; break;
      }
      case NEW_OBJECT: {
        Class *c = &vm->classes[code[ip++]]; SAVE(); Object *o = newobj(vm, O_STR, sizeof(Object) + c->nfields * sizeof(Value));
        o->cls = c; for (uint32_t i = 0; i < c->nfields; i++) o->f[i] = UNINITV;
        o->h.type = O_OBJECT; PUSH(OBJV(o)); break;
      }
      case GET_FIELD: {
        uint32_t i = code[ip++]; NEED(1); if (!isobj(B, O_OBJECT)) BAD(vm);
        Object *o = (Object *)B.u.o; if (i >= o->cls->nfields) BAD(vm);
        if (o->f[i].t == T_UNINIT) { uint32_t n; const uint8_t *s = item(vm, o->cls->fields, i, &n); panic(vm, "field '%.*s' of %.*s was read before it was initialised", (int)n, (const char *)s, (int)o->cls->nlen, o->cls->name); }
        B = o->f[i]; break;
      }
      case SET_FIELD: { uint32_t i = code[ip++]; NEED(2); if (!isobj(A, O_OBJECT) || i >= ((Object *)A.u.o)->cls->nfields) BAD(vm); ((Object *)A.u.o)->f[i] = B; sp -= 2; break; }

      case SOME_: case OK_: case ERR_: { NEED(1); SAVE(); Value v = box(vm, op == SOME_ ? O_SOME : op == OK_ ? O_OK : O_ERR, B); B = v; break; }
      case NONE_: PUSH(NONEV); break;
      case IS_SOME: NEED(1); B = BOOLV(isobj(B, O_SOME)); break;
      case IS_OK: NEED(1); B = BOOLV(isobj(B, O_OK)); break;
      case UNWRAP: NEED(1); if (!isobj(B, O_SOME) && !isobj(B, O_OK) && !isobj(B, O_ERR)) BAD(vm); B = ((Box *)B.u.o)->v; break;
      case STRINGIFY: { NEED(1); SAVE(); Value v = text_of(vm, B); B = v; break; }
      case ITER_ARRAY: {
        NEED(1); SAVE(); Value v = B;
        if (isobj(v, O_LIST)) break;
        if (isobj(v, O_MAP) || isobj(v, O_SET)) v = OBJV(map_list(vm, (Map *)v.u.o, ((Map *)v.u.o)->k));
        else if (isobj(v, O_STR)) v = n_chars(vm, &v);
        else BAD(vm);
        B = v; break;
      }
      case LEN: NEED(1); if (!isobj(B, O_LIST)) BAD(vm); B = FLT(((List *)B.u.o)->len); break;
      case ARRAY_GET: { NEED(2); if (!isobj(A, O_LIST) || B.t != T_FLOAT || !(B.u.f >= 0 && B.u.f < ((List *)A.u.o)->len)) BAD(vm); Value v = ((List *)A.u.o)->v[(uint32_t)B.u.f]; sp--; B = v; break; }
      case AWAIT: {
        NEED(1); if (!isobj(B, O_TASK)) BAD(vm);
        Task *t = (Task *)B.u.o;
        if (t->done) { B = t->v; break; }
        sp--; SAVE(); F->qnext = NULL;
        if (t->last) t->last->qnext = F; else t->first = F;
        t->last = F; return 0;
      }
      default: BAD(vm);
    }
  }
}

/* ================================================================ public functions */
static void trace(VM *vm) {
  Fiber *f = vm->cur;
  if (!f) return;
  if (f->nf) f->frames[f->nf - 1].ip = vm->ip + 1;
  for (uint32_t i = f->nf, shown = 0; i-- > 0 && shown < 12; shown++) {
    Func *fn = &vm->funcs[f->frames[i].fn]; const uint8_t *p = fn->lines, *end = vm->code + vm->codelen;
    uint32_t pc = f->frames[i].ip ? f->frames[i].ip - 1 : 0, line = 0, seen = 0;
    for (uint32_t r = 0; r < fn->nlines; r++) { line = rd_u(vm, &p, end); seen += rd_u(vm, &p, end); if (pc < seen) break; }
    Str *file = vm->files[fn->file];
    int n = snprintf(vm->err + vm->errlen, sizeof vm->err - (size_t)vm->errlen, "\n  at %.*s (%.*s:%u)", (int)fn->nlen, (const char *)fn->name, (int)file->len, file->p, (unsigned)line);
    if (n < 0 || vm->errlen + n >= (int)sizeof vm->err) { vm->err[vm->errlen] = 0; return; }
    vm->errlen += n;
  }
}

oumua_vm *oumua_open(void *memory, size_t size, const oumua_host *host) {
  uintptr_t at = ((uintptr_t)memory + 15) & ~(uintptr_t)15; size_t lost = at - (uintptr_t)memory;
  size_t head = (sizeof(VM) + 15) & ~(size_t)15;
  if (!memory || size < lost + head + 1024) return NULL;
  VM *vm = (VM *)at; memset(vm, 0, sizeof *vm);
  if (host) vm->host = *host;
  vm->arena = (uint8_t *)at + head;
  size -= lost + head; if (size > 0x7ffffff0u) size = 0x7ffffff0u;
  vm->arena_size = (uint32_t)size & ~7u;
  for (int i = 0; i < 32; i++) vm->bins[i] = NOFF;
  CH(0)->prev = 0; CH(vm->arena_size - 8)->size = 1; /* the guard: always "in use" */
  set_size(vm, 0, vm->arena_size - 8, 0); bin_add(vm, 0);
  vm->rng = 0x9e3779b97f4a7c15ull; vm->state = OUMUA_FAILED; strcpy(vm->err, "no program loaded");
  return vm;
}

int oumua_load(oumua_vm *vm, const uint8_t *code, size_t length) {
  if (vm->nfunc || vm->codelen) { strcpy(vm->err, "a program is already loaded"); return OUMUA_FAILED; }
  if (setjmp(vm->jmp)) return vm->state = OUMUA_FAILED;
  vm->code = code; vm->codelen = length; vm->cur = NULL;
  const uint8_t *p = code, *end = code + length; uint32_t n;
  if (length < 6 || memcmp(p, "OUMB", 4)) panic(vm, "this isn't an Oumua program (.oumb)");
  if (p[4] != 2) panic(vm, "unsupported program version %u; rebuild it with 'oumua build'", p[4]);
  p += 5;
#define TABLE(field, count, type) do { count = 0; n = rd_n(vm, &p, end); field = xalloc(vm, (n + 1) * sizeof(type)); memset((void *)field, 0, (n + 1) * sizeof(type)); count = n; } while (0)
  TABLE(vm->consts, vm->nconst, Value);
  for (uint32_t i = 0; i < vm->nconst; i++) {
    if (p >= end) panic(vm, "damaged program file");
    uint8_t tag = *p++; uint32_t len; const uint8_t *s;
    if (tag == 0) {
      s = rd_s(vm, &p, end, &len); int neg = len && *s == '-'; uint64_t u = 0;
      if (len == (uint32_t)neg || len > 20) panic(vm, "damaged program file");
      for (uint32_t j = (uint32_t)neg; j < len; j++) { if (s[j] < '0' || s[j] > '9') panic(vm, "damaged program file"); u = u * 10 + (uint64_t)(s[j] - '0'); }
      vm->consts[i] = INTV((int64_t)(neg ? 0 - u : u));
    } else if (tag == 1) {
      if (end - p < 8) panic(vm, "damaged program file");
      uint64_t u = 0; for (int j = 7; j >= 0; j--) u = u << 8 | p[j];
      double d; memcpy(&d, &u, 8); p += 8; vm->consts[i] = FLT(d);
    } else if (tag == 2) { s = rd_s(vm, &p, end, &len); vm->consts[i] = OBJV(str_static(vm, s, len)); }
    else panic(vm, "damaged program file");
  }
  n = rd_n(vm, &p, end); vm->natives = xalloc(vm, (n + 1) * sizeof(void *)); vm->native_names = xalloc(vm, (n + 1) * sizeof(char *));
  for (uint32_t i = 0; i < n; i++) {
    uint32_t len; const uint8_t *s = rd_s(vm, &p, end, &len); vm->natives[i] = NULL;
    for (const NativeDef *d = NATIVES; d->name; d++) if (strlen(d->name) == len && !memcmp(d->name, s, len)) { vm->natives[i] = d; vm->native_names[i] = d->name; break; }
    if (!vm->natives[i]) { char *z = xalloc(vm, len + 1); memcpy(z, s, len); z[len] = 0; vm->native_names[i] = z; }
  }
  vm->nnative = n;
  TABLE(vm->files, vm->nfile, Str *);
  for (uint32_t i = 0; i < vm->nfile; i++) { uint32_t len; const uint8_t *s = rd_s(vm, &p, end, &len); vm->files[i] = str_static(vm, s, len); }
  n = rd_n(vm, &p, end); vm->gnames = xalloc(vm, (n + 1) * sizeof(void *)); vm->globals = xalloc(vm, (n + 1) * sizeof(Value));
  for (uint32_t i = 0; i < n; i++) { uint32_t len; vm->globals[i] = UNINITV; vm->gnames[i] = p; rd_s(vm, &p, end, &len); }
  vm->nglobal = n;
  TABLE(vm->classes, vm->nclass, Class);
  for (uint32_t i = 0; i < vm->nclass; i++) {
    Class *c = &vm->classes[i]; uint32_t len;
    c->name = (const char *)rd_s(vm, &p, end, &c->nlen);
    n = rd_n(vm, &p, end); c->fields = p; for (uint32_t j = 0; j < n; j++) rd_s(vm, &p, end, &len);
    c->nfields = n;
    n = rd_n(vm, &p, end); c->methods = p; for (uint32_t j = 0; j < n; j++) { rd_s(vm, &p, end, &len); rd_u(vm, &p, end); }
    c->nmethods = n;
    uint32_t z = rd_u(vm, &p, end); c->init = z & 1 ? -1 : (int32_t)(z >> 1);
    c->types = rd_s(vm, &p, end, &c->tlen);
  }
  TABLE(vm->funcs, vm->nfunc, Func);
  for (uint32_t i = 0; i < vm->nfunc; i++) {
    Func *f = &vm->funcs[i];
    f->name = rd_s(vm, &p, end, &f->nlen); f->file = rd_u(vm, &p, end); f->arity = rd_u(vm, &p, end); f->nlocals = rd_u(vm, &p, end);
    if (p >= end || f->file >= vm->nfile || f->arity > f->nlocals || f->nlocals > 65535) panic(vm, "damaged program file");
    f->async = *p++ == 1;
    f->ncode = rd_n(vm, &p, end); f->code = p; for (uint32_t j = 0; j < f->ncode; j++) rd_u(vm, &p, end);
    f->nlines = rd_n(vm, &p, end); f->lines = p; for (uint32_t j = 0; j < f->nlines; j++) { rd_u(vm, &p, end); rd_u(vm, &p, end); }
    if (p >= end) panic(vm, "damaged program file");
    if (*p++ == 1) { /* names of variables, for debuggers */
      uint32_t len; n = rd_n(vm, &p, end); for (uint32_t j = 0; j < n; j++) { rd_s(vm, &p, end, &len); rd_u(vm, &p, end); rd_u(vm, &p, end); rd_u(vm, &p, end); }
      n = rd_n(vm, &p, end); for (uint32_t j = 0; j < n; j++) rd_s(vm, &p, end, &len);
    }
  }
  for (uint32_t i = 0; i < vm->nclass; i++) { /* methods must exist */
    const uint8_t *q = vm->classes[i].methods; uint32_t len;
    for (uint32_t j = 0; j < vm->classes[i].nmethods; j++) { rd_s(vm, &q, end, &len); if (rd_u(vm, &q, end) >= vm->nfunc) panic(vm, "damaged program file"); }
  }
  vm->entry = rd_u(vm, &p, end);
  if (vm->entry >= vm->nfunc || vm->funcs[vm->entry].arity) panic(vm, "damaged program file");
  vm->main = spawn(vm, vm->entry, NULL, 0, NULL)->task;
  vm->err[0] = 0; vm->safe = vm->objs;
  return vm->state = OUMUA_MORE;
}

int oumua_step(oumua_vm *vm, uint32_t max_steps) {
  if (vm->state >= OUMUA_DONE) return vm->state;
  if (setjmp(vm->jmp)) {
    if (vm->state != OUMUA_FAILED) { vm->state = OUMUA_FAILED; if (!setjmp(vm->jmp)) trace(vm); }
    return OUMUA_FAILED;
  }
  vm->fuel = max_steps ? max_steps : 1; vm->state = OUMUA_MORE;
  for (;;) {
    if (vm->qfirst) {
      Fiber *f = vm->qfirst; vm->qfirst = f->qnext; if (!vm->qfirst) vm->qlast = NULL;
      f->qnext = NULL; vm->cur = f;
      int again = run_fiber(vm, f);
      vm->safe = vm->objs;
      if (again) { f->qnext = vm->qfirst; vm->qfirst = f; if (!vm->qlast) vm->qlast = f; vm->cur = NULL; return OUMUA_MORE; }
      vm->cur = NULL;
      if (vm->fuel <= 0) return OUMUA_MORE;
      continue;
    }
    Timer *t = vm->timers;
    if (!t) { if (!vm->main->done) panic(vm, "deadlock: the main task is waiting on a task that can never complete"); return vm->state = OUMUA_DONE; }
    double left = t->due - vm->host.millis(vm->host.ctx);
    if (left > 0) { vm->wait = left; return vm->state = OUMUA_WAITING; }
    finish_task(vm, t->task, NIL); vm->timers = t->next; raw_free(vm, t);
    if (--vm->fuel <= 0) return OUMUA_MORE;
  }
}

double oumua_wait_ms(oumua_vm *vm) { return vm->state == OUMUA_WAITING ? vm->wait : 0; }
const char *oumua_error(oumua_vm *vm) { return vm->err; }
size_t oumua_memory(oumua_vm *vm, size_t *peak, int do_collect) {
  if (do_collect && !vm->cur) { vm->safe = vm->objs; collect(vm); }
  if (peak) *peak = vm->peak + sizeof(VM);
  return vm->used + sizeof(VM);
}
