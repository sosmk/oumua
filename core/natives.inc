/* The built-in functions. Part of oumua.c. Arguments stay on the program's stack while a function runs, so they
 * can't be collected; anything new is safe until the function returns. */
#define S(i) (isobj(a[i], O_STR) ? (Str *)a[i].u.o : (BAD(vm), (Str *)0))
#define I(k) (a[k].t == T_INT ? a[k].u.i : (BAD(vm), 0))
#define F(i) (a[i].t == T_FLOAT ? a[i].u.f : (BAD(vm), 0.0))
#define L(i) (isobj(a[i], O_LIST) ? (List *)a[i].u.o : (BAD(vm), (List *)0))
#define M(i) (isobj(a[i], O_MAP) ? (Map *)a[i].u.o : (BAD(vm), (Map *)0))
#define E(i) (isobj(a[i], O_SET) ? (Map *)a[i].u.o : (BAD(vm), (Map *)0))
#define N(name) static Value name(VM *vm, Value *a)
#define NN(name) static Value name(VM *vm, Value *a) { (void)a; (void)vm;

/* ---------- core ---------- */
N(n_print) {
  uint32_t from = vm->sblen; to_text(vm, a[0], 0, 0); sb_ch(vm, '\n');
  if (vm->host.write) vm->host.write(vm->host.ctx, vm->sb + from, vm->sblen - from);
  vm->sblen = from; return NIL;
}
NN(n_input) return NONEV; }
N(n_panic) { Str *s = S(0); panic(vm, "%.*s", (int)s->len, s->p); }
N(n_toString) { return text_of(vm, a[0]); }
N(n_range) {
  int64_t lo = I(0), hi = I(1); if (a[2].t == T_BOOL && a[2].u.b) { if (hi == INT64_MAX) panic(vm, "integer overflow"); hi++; }
  if (hi > lo && (uint64_t)hi - (uint64_t)lo > 50000000u) panic(vm, "range too large to materialise; iterate it in a for loop instead");
  List *l = list_new(vm, hi > lo ? (uint32_t)(hi - lo) : 0); for (int64_t i = lo; i < hi; i++) l->v[l->len++] = INTV(i);
  return OBJV(l);
}
N(n_sleep) {
  int64_t ms = I(0); if (!vm->host.millis) panic(vm, "sleep needs a clock, and this device doesn't have one");
  Task *t = newobj(vm, O_TASK, sizeof(Task)); Timer *x = xalloc(vm, sizeof(Timer)), **at = &vm->timers;
  x->task = t; x->due = vm->host.millis(vm->host.ctx) + (ms > 0 ? (double)ms : 0);
  while (*at && (*at)->due <= x->due) at = &(*at)->next;
  x->next = *at; *at = x; return OBJV(t);
}
/* ---------- numbers ---------- */
N(n_i2f) { return FLT((double)I(0)); }
N(n_ipow) {
  int64_t b = I(0), e = I(1), r = 1; if (e < 0) panic(vm, "negative exponent for Integer.pow; use Float math.pow instead");
  while (e > 0) { if (e & 1 && mul_over(r, b, &r)) panic(vm, "integer overflow"); e >>= 1; if (e && mul_over(b, b, &b)) panic(vm, "integer overflow"); }
  return INTV(r);
}
N(n_f2i) {
  double f = F(0); char b[48];
  if (isnan(f) || isinf(f)) { fmt_float(b, f, 0); panic(vm, "cannot convert %s to Integer", b); }
  if (f >= 9223372036854775808.0 || f < -9223372036854775808.0) { fmt_float(b, f, 0); panic(vm, "%s is out of Integer range", b); }
  return INTV((int64_t)f);
}
N(n_fabs) { return FLT(fabs(F(0))); }
N(n_floor) { return FLT(floor(F(0))); }
N(n_ceil) { return FLT(ceil(F(0))); }
N(n_round) { double x = F(0), r = floor(x); if (x - r >= 0.5) r += 1; return FLT(r == 0 ? copysign(r, x) : r); }
N(n_sqrt) { return FLT(sqrt(F(0))); }
N(n_isnan) { return BOOLV(isnan(F(0))); }
N(n_sin) { return FLT(sin(F(0))); }
N(n_cos) { return FLT(cos(F(0))); }
N(n_tan) { return FLT(tan(F(0))); }
N(n_atan2) { return FLT(atan2(F(0), F(1))); }
N(n_log) { return FLT(log(F(0))); }
N(n_exp) { return FLT(exp(F(0))); }
N(n_pow) { double b = F(0), e = F(1); return FLT(isnan(e) || (fabs(b) == 1 && isinf(e)) ? NAN : pow(b, e)); }
static double rnd(VM *vm) {
  if (vm->host.random) return vm->host.random(vm->host.ctx);
  vm->rng ^= vm->rng << 13; vm->rng ^= vm->rng >> 7; vm->rng ^= vm->rng << 17; return (double)(vm->rng >> 11) / 9007199254740992.0;
}
NN(n_random) return FLT(rnd(vm)); }
N(n_randomInt) { int64_t lo = I(0), hi = I(1); if (hi < lo) panic(vm, "randomInt: high must be >= low"); double k = floor(rnd(vm) * ((double)((uint64_t)hi - (uint64_t)lo) + 1)); return INTV((int64_t)((uint64_t)lo + (k > 0 ? (uint64_t)k : 0))); }

/* ---------- text ---------- */
static int64_t find(Str *s, uint32_t from, Str *p) {
  if (p->len > s->len) return -1;
  for (uint32_t i = from; i + p->len <= s->len; i++) if ((!p->len || s->p[i] == p->p[0]) && !memcmp(s->p + i, p->p, p->len)) return i;
  return -1;
}
N(n_slen) { Str *s = S(0); return INTV(ch_count(s->p, s->len)); }
static Value recase(VM *vm, Str *s, int up) { /* English and Western European letters */
  uint32_t from = vm->sblen; const char *p = s->p, *e = p + s->len; char b[4];
  while (p < e) {
    uint32_t n = ch_len(p, e), c = ch_get(p, n);
    if (n == 1 && c > 127) { sb_add(vm, p, 1); p++; continue; }
    if (up) { if ((c >= 'a' && c <= 'z') || (c >= 0xe0 && c <= 0xfe && c != 0xf7)) c -= 32; else if (c == 0xff) c = 0x178; else if (c == 0xdf) { sb_z(vm, "SS"); p += n; continue; } }
    else if ((c >= 'A' && c <= 'Z') || (c >= 0xc0 && c <= 0xde && c != 0xd7)) c += 32;
    sb_add(vm, b, ch_put(b, c)); p += n;
  }
  return sb_take(vm, from);
}
N(n_upper) { return recase(vm, S(0), 1); }
N(n_lower) { return recase(vm, S(0), 0); }
static Value trim(VM *vm, Str *s, int where) {
  const char *p = s->p, *e = p + s->len, *z;
  if (where & 1) while (p < e) { uint32_t n = ch_len(p, e); if (!is_space(ch_get(p, n))) break; p += n; }
  for (z = p; (where & 2) && p < e;) { uint32_t n = ch_len(p, e); if (!is_space(ch_get(p, n))) z = p + n; p += n; }
  if (where == 1) return STR(vm, p, (size_t)(e - p));
  const char *b = s->p; if (where & 1) while (b < z) { uint32_t n = ch_len(b, e); if (!is_space(ch_get(b, n))) break; b += n; }
  return STR(vm, b, (size_t)(z - b));
}
N(n_trim) { return trim(vm, S(0), 3); }
N(n_trimStart) { return trim(vm, S(0), 1); }
N(n_trimEnd) { return trim(vm, S(0), 2); }
N(n_scontains) { return BOOLV(find(S(0), 0, S(1)) >= 0); }
N(n_starts) { Str *s = S(0), *p = S(1); return BOOLV(p->len <= s->len && !memcmp(s->p, p->p, p->len)); }
N(n_ends) { Str *s = S(0), *p = S(1); return BOOLV(p->len <= s->len && !memcmp(s->p + s->len - p->len, p->p, p->len)); }
N(n_chars) { Str *s = S(0); List *l = list_new(vm, 0); const char *p = s->p, *e = p + s->len; while (p < e) { uint32_t n = ch_len(p, e); list_push(vm, l, STR(vm, p, n)); p += n; } return OBJV(l); }
N(n_split) {
  Str *s = S(0), *d = S(1); if (!d->len) return n_chars(vm, a);
  List *l = list_new(vm, 0); uint32_t from = 0; int64_t i;
  while ((i = find(s, from, d)) >= 0) { list_push(vm, l, STR(vm, s->p + from, (size_t)i - from)); from = (uint32_t)i + d->len; }
  list_push(vm, l, STR(vm, s->p + from, s->len - from)); return OBJV(l);
}
N(n_replace) {
  Str *s = S(0), *x = S(1), *y = S(2); if (!x->len) return a[0];
  uint32_t at = vm->sblen, from = 0; int64_t i;
  while ((i = find(s, from, x)) >= 0) { sb_add(vm, s->p + from, (size_t)i - from); sb_add(vm, y->p, y->len); from = (uint32_t)i + x->len; }
  sb_add(vm, s->p + from, s->len - from); return sb_take(vm, at);
}
N(n_sindex) { Str *s = S(0); int64_t i = find(s, 0, S(1)); return i < 0 ? NONEV : SOME(INTV(ch_count(s->p, (uint32_t)i))); }
N(n_scount) { Str *s = S(0), *p = S(1); int64_t i, c = 0; uint32_t from = 0; if (p->len) while ((i = find(s, from, p)) >= 0) { c++; from = (uint32_t)i + p->len; } return INTV(c); }
N(n_substring) {
  Str *s = S(0); int64_t lo = I(1), hi = I(2), n = ch_count(s->p, s->len);
  if (lo < 0 || hi > n || lo > hi) panic(vm, "substring(%lld, %lld) out of bounds for length %lld", (long long)lo, (long long)hi, (long long)n);
  uint32_t x = ch_at(s, lo), y = ch_at(s, hi); return STR(vm, s->p + x, y - x);
}
N(n_repeat) {
  Str *s = S(0); int64_t n = I(1); if (n < 0) panic(vm, "repeat count must not be negative");
  if (s->len && n > 100000000 / s->len) panic(vm, "repeat result too large");
  Str *o = str_alloc(vm, s->len ? s->len * (uint32_t)n : 0); if (s->len) for (int64_t i = 0; i < n; i++) memcpy((char *)(o + 1) + i * s->len, s->p, s->len);
  return OBJV(o);
}
N(n_parseInt) {
  Value v = trim(vm, S(0), 3); Str *s = (Str *)v.u.o; uint32_t i = 0; int neg = 0; uint64_t u = 0;
  if (s->len && (s->p[0] == '-' || s->p[0] == '+')) { neg = s->p[0] == '-'; i = 1; }
  if (i == s->len) return NONEV;
  for (; i < s->len; i++) { if (s->p[i] < '0' || s->p[i] > '9') return NONEV; uint64_t d = (uint64_t)(s->p[i] - '0'); if (u > (UINT64_MAX - d) / 10) return NONEV; u = u * 10 + d; }
  if (u > (uint64_t)INT64_MAX + (uint64_t)neg) return NONEV;
  return SOME(INTV((int64_t)(neg ? 0 - u : u)));
}
N(n_parseFloat) {
  Value v = trim(vm, S(0), 3); Str *s = (Str *)v.u.o; const char *p = s->p; int d = 0;
  if (*p == '+' || *p == '-') p++;
  if (!strcmp(p, "Infinity") && s->p + s->len == p + 8) return SOME(FLT(s->p[0] == '-' ? -INFINITY : INFINITY));
  if (!strcmp(p, "NaN") && s->p + s->len == p + 3) return SOME(FLT(NAN));
  while (*p >= '0' && *p <= '9') { p++; d++; }
  if (*p == '.') { p++; while (*p >= '0' && *p <= '9') { p++; d++; } }
  if (!d) return NONEV;
  if (*p == 'e' || *p == 'E') { p++; if (*p == '+' || *p == '-') p++; if (*p < '0' || *p > '9') return NONEV; while (*p >= '0' && *p <= '9') p++; }
  return p == s->p + s->len ? SOME(FLT(strtod(s->p, NULL))) : NONEV;
}
static Value pad(VM *vm, Value *a, int start) {
  Str *s = S(0), *f = S(2); int64_t w = I(1); if (!f->len) panic(vm, start ? "padStart fill must not be empty" : "padEnd fill must not be empty");
  int64_t n = w - ch_count(s->p, s->len); if (n <= 0) return a[0];
  if (n > 1 << 24) panic(vm, "%s result too large", start ? "padStart" : "padEnd");
  uint32_t from = vm->sblen; if (!start) sb_add(vm, s->p, s->len);
  for (const char *p = f->p, *e = p + f->len; n-- > 0;) { uint32_t k = ch_len(p, e); sb_add(vm, p, k); p += k; if (p == e) p = f->p; }
  if (start) sb_add(vm, s->p, s->len);
  return sb_take(vm, from);
}
N(n_padStart) { return pad(vm, a, 1); }
N(n_padEnd) { return pad(vm, a, 0); }

/* ---------- lists ---------- */
static uint32_t list_at(VM *vm, List *l, int64_t i);
N(n_llen) { return INTV(L(0)->len); }
N(n_push) { list_push(vm, L(0), a[1]); return NIL; }
N(n_pop) { List *l = L(0); if (!l->len) return NONEV; Value v = SOME(l->v[l->len - 1]); l->len--; return v; }
N(n_lget) { List *l = L(0); int64_t i = I(1); return i < 0 || i >= l->len ? NONEV : SOME(l->v[i]); }
N(n_lset) { List *l = L(0); l->v[list_at(vm, l, I(1))] = a[2]; return NIL; }
N(n_insert) {
  List *l = L(0); int64_t i = I(1); if (i != l->len) list_at(vm, l, i);
  list_push(vm, l, a[2]); memmove(l->v + i + 1, l->v + i, (l->len - 1 - (size_t)i) * sizeof(Value)); l->v[i] = a[2]; return NIL;
}
N(n_removeAt) { List *l = L(0); uint32_t i = list_at(vm, l, I(1)); Value v = l->v[i]; memmove(l->v + i, l->v + i + 1, (l->len - 1 - i) * sizeof(Value)); l->len--; return v; }
static int64_t list_find(VM *vm, List *l, Value v) { for (uint32_t i = 0; i < l->len; i++) if (equal(vm, l->v[i], v, 0)) return i; return -1; }
N(n_lcontains) { return BOOLV(list_find(vm, L(0), a[1]) >= 0); }
N(n_lindex) { int64_t i = list_find(vm, L(0), a[1]); return i < 0 ? NONEV : SOME(INTV(i)); }
N(n_slice) {
  List *l = L(0); int64_t lo = I(1), hi = I(2); if (lo < 0 || hi > l->len || lo > hi) panic(vm, "slice(%lld, %lld) out of bounds for length %u", (long long)lo, (long long)hi, (unsigned)l->len);
  List *o = list_new(vm, (uint32_t)(hi - lo)); if (hi > lo) memcpy(o->v, l->v + lo, (size_t)(hi - lo) * sizeof(Value)); o->len = (uint32_t)(hi - lo); return OBJV(o);
}
N(n_reverse) { List *l = L(0), *o = list_new(vm, l->len); for (uint32_t i = 0; i < l->len; i++) o->v[i] = l->v[l->len - 1 - i]; o->len = l->len; return OBJV(o); }
N(n_concat) { List *x = L(0), *y = L(1), *o = list_new(vm, x->len + y->len); if (x->len) memcpy(o->v, x->v, x->len * sizeof(Value)); if (y->len) memcpy(o->v + x->len, y->v, y->len * sizeof(Value)); o->len = x->len + y->len; return OBJV(o); }
N(n_join) { List *l = L(0); Str *s = S(1); uint32_t from = vm->sblen; for (uint32_t i = 0; i < l->len; i++) { if (i) sb_add(vm, s->p, s->len); to_text(vm, l->v[i], 0, 0); } return sb_take(vm, from); }
N(n_lclear) { L(0)->len = 0; return NIL; }
N(n_distinct) { List *l = L(0), *o = list_new(vm, 0); for (uint32_t i = 0; i < l->len; i++) if (list_find(vm, o, l->v[i]) < 0) list_push(vm, o, l->v[i]); return OBJV(o); }
/* ---------- maps and sets ---------- */
N(n_mlen) { return INTV(M(0)->live); }
N(n_mget) { Map *m = M(0); int64_t i = map_find(m, a[1]); return i < 0 ? NONEV : SOME(m->v[i]); }
N(n_mset) { map_set(vm, M(0), a[1], a[2]); return NIL; }
N(n_mhas) { return BOOLV(map_find(M(0), a[1]) >= 0); }
N(n_mdel) { return BOOLV(map_del(M(0), a[1])); }
N(n_keys) { Map *m = M(0); return OBJV(map_list(vm, m, m->k)); }
N(n_values) { Map *m = M(0); return OBJV(map_list(vm, m, m->v)); }
static void wipe(Map *m) { m->used = m->live = 0; if (m->nidx) map_index(m); }
N(n_mclear) { wipe(M(0)); return NIL; }
N(n_elen) { return INTV(E(0)->live); }
N(n_eadd) { map_set(vm, E(0), a[1], NIL); return NIL; }
N(n_ehas) { return BOOLV(map_find(E(0), a[1]) >= 0); }
N(n_edel) { return BOOLV(map_del(E(0), a[1])); }
N(n_elist) { Map *m = E(0); return OBJV(map_list(vm, m, m->k)); }

/* ---------- time, log, env ---------- */
static int64_t days_from(int64_t y, int m, int d) { y -= m <= 2; int64_t era = (y >= 0 ? y : y - 399) / 400; unsigned yoe = (unsigned)(y - era * 400), doy = (153u * (unsigned)(m + (m > 2 ? -3 : 9)) + 2) / 5 + (unsigned)d - 1, doe = yoe * 365 + yoe / 4 - yoe / 100 + doy; return era * 146097 + (int64_t)doe - 719468; }
NN(n_now) if (!vm->host.unix_millis) panic(vm, "this device doesn't know the date and time"); return INTV((int64_t)floor(vm->host.unix_millis(vm->host.ctx))); }
NN(n_mono) if (!vm->host.millis) panic(vm, "this device doesn't have a clock"); return FLT(vm->host.millis(vm->host.ctx)); }
static int digits(const char **p, int n, int *out) { int v = 0; for (int i = 0; i < n; i++) { if ((*p)[i] < '0' || (*p)[i] > '9') return 0; v = v * 10 + (*p)[i] - '0'; } *p += n; *out = v; return 1; }
N(n_parseIso) { /* a time without a zone is taken as UTC */
  Value v = trim(vm, S(0), 3); const char *p = ((Str *)v.u.o)->p, *end = p + ((Str *)v.u.o)->len; int y, mo, d, h = 0, mi = 0, s = 0, ms = 0, off = 0, zh, zm;
  static const uint8_t DIM[] = {31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
  if (!digits(&p, 4, &y) || *p++ != '-' || !digits(&p, 2, &mo) || *p++ != '-' || !digits(&p, 2, &d)) return NONEV;
  if (*p == 'T' || *p == ' ') {
    p++; if (!digits(&p, 2, &h) || *p++ != ':' || !digits(&p, 2, &mi)) return NONEV;
    if (*p == ':') { p++; if (!digits(&p, 2, &s)) return NONEV; if (*p == '.') { p++; int k = 100; if (*p < '0' || *p > '9') return NONEV; for (; *p >= '0' && *p <= '9'; p++, k /= 10) ms += (*p - '0') * k; } }
    if (*p == 'Z') p++;
    else if (*p == '+' || *p == '-') { int neg = *p++ == '-'; if (!digits(&p, 2, &zh)) return NONEV; if (*p == ':') p++; if (!digits(&p, 2, &zm)) return NONEV; off = (zh * 60 + zm) * (neg ? -1 : 1); }
  }
  if (p != end || mo < 1 || mo > 12 || d < 1 || d > DIM[mo - 1] || (mo == 2 && d == 29 && (y % 4 || (y % 100 == 0 && y % 400))) || h > 24 || mi > 59 || s > 59 || (h == 24 && (mi || s || ms))) return NONEV;
  return SOME(INTV((((days_from(y, mo, d) * 24 + h) * 60 + mi - off) * 60 + s) * 1000 + ms));
}
static Value logline(VM *vm, Value *a, const char *level) {
  uint32_t from = vm->sblen; Str *s = S(0); sb_z(vm, level); sb_ch(vm, ' '); sb_add(vm, s->p, s->len); sb_ch(vm, '\n');
  if (vm->host.write) vm->host.write(vm->host.ctx, vm->sb + from, vm->sblen - from);
  vm->sblen = from; return NIL;
}
NN(n_debug) (void)vm; return NIL; }
N(n_info) { return logline(vm, a, "INFO "); }
N(n_warn) { return logline(vm, a, "WARN "); }
N(n_error) { return logline(vm, a, "ERROR"); }
NN(n_args) List *l = list_new(vm, 0); for (int i = 0; i < vm->host.argc; i++) list_push(vm, l, STR(vm, vm->host.argv[i], strlen(vm->host.argv[i]))); return OBJV(l); }
NN(n_envget) (void)vm; return NONEV; }

/* ---------- device: sensors, motors, lights, radios ---------- */
static const char *port(VM *vm, Str *s) { if (memchr(s->p, 0, s->len)) panic(vm, "a device name can't contain a zero character"); char *z = xalloc(vm, s->len + 1); memcpy(z, s->p, s->len); z[s->len] = 0; return z; }
static void no_port(VM *vm, const char *kind, Value *a, const char *z) { raw_free(vm, (void *)(uintptr_t)z); Str *s = (Str *)a[0].u.o; panic(vm, "this device has no %s called '%.*s'", kind, (int)s->len, s->p); }
N(n_dread) { const char *z = port(vm, S(0)); double v = 0; if (!vm->host.read || !vm->host.read(vm->host.ctx, z, &v)) no_port(vm, "input", a, z); raw_free(vm, (void *)(uintptr_t)z); return FLT(v); }
N(n_dwrite) { double v = F(1); const char *z = port(vm, S(0)); if (!vm->host.set || !vm->host.set(vm->host.ctx, z, v)) no_port(vm, "output", a, z); raw_free(vm, (void *)(uintptr_t)z); return NIL; }
N(n_dsend) { Str *t = S(1); const char *z = port(vm, S(0)); if (!vm->host.send || !vm->host.send(vm->host.ctx, z, t->p, t->len)) no_port(vm, "channel", a, z); raw_free(vm, (void *)(uintptr_t)z); return NIL; }
N(n_dreceive) {
  char b[512]; const char *z = port(vm, S(0)); int n = vm->host.receive ? vm->host.receive(vm->host.ctx, z, b, sizeof b) : -2;
  if (n < -1 || n > (int)sizeof b) no_port(vm, "channel", a, z);
  raw_free(vm, (void *)(uintptr_t)z); return n < 0 ? NONEV : SOME(STR(vm, b, (size_t)n));
}

/* ---------- JSON ---------- */
static void jput(VM *vm, Value v, int pretty, int depth);
static void nl(VM *vm, int pretty, int depth) { if (pretty) { sb_ch(vm, '\n'); while (depth-- > 0) sb_z(vm, "  "); } }
static void jkey(VM *vm, const char *p, uint32_t n, int pretty, int depth, int first) { if (!first) sb_ch(vm, ','); nl(vm, pretty, depth); sb_quoted(vm, p, n); sb_z(vm, pretty ? ": " : ":"); }
static void jlist(VM *vm, Value *v, Value *skip, uint32_t n, int pretty, int depth) {
  int first = 1; sb_ch(vm, '[');
  for (uint32_t i = 0; i < n; i++) { if (skip && skip[i].t == T_UNINIT) continue; if (!first) sb_ch(vm, ','); first = 0; nl(vm, pretty, depth + 1); jput(vm, v[i], pretty, depth + 1); }
  if (!first) nl(vm, pretty, depth);
  sb_ch(vm, ']');
}
static void jput(VM *vm, Value v, int pretty, int depth) {
  char b[48]; if (depth > 200) panic(vm, "this value is nested too deeply for JSON");
  switch (v.t) {
    case T_BOOL: sb_z(vm, v.u.b ? "true" : "false"); return;
    case T_INT: fmt_int(b, v.u.i); if (v.u.i > 9007199254740992ll || v.u.i < -9007199254740992ll) { sb_ch(vm, '"'); sb_z(vm, b); sb_ch(vm, '"'); } else sb_z(vm, b); return;
    case T_FLOAT: if (isnan(v.u.f) || isinf(v.u.f)) sb_z(vm, "null"); else { fmt_float(b, v.u.f, 1); sb_z(vm, b); } return;
    case T_OBJ: break;
    default: sb_z(vm, "null"); return;
  }
  Obj *o = v.u.o; int first = 1;
  switch (o->type) {
    case O_STR: sb_quoted(vm, ((Str *)o)->p, ((Str *)o)->len); return;
    case O_LIST: jlist(vm, ((List *)o)->v, NULL, ((List *)o)->len, pretty, depth); return;
    case O_SET: jlist(vm, ((Map *)o)->k, ((Map *)o)->k, ((Map *)o)->used, pretty, depth); return;
    case O_SOME: jput(vm, ((Box *)o)->v, pretty, depth); return;
    case O_MAP: case O_OBJECT: case O_OK: case O_ERR: break;
    default: sb_z(vm, "null"); return;
  }
  sb_ch(vm, '{');
  if (o->type == O_OK || o->type == O_ERR) { jkey(vm, o->type == O_OK ? "ok" : "err", o->type == O_OK ? 2 : 3, pretty, depth + 1, 1); jput(vm, ((Box *)o)->v, pretty, depth + 1); first = 0; }
  else if (o->type == O_OBJECT) { Object *x = (Object *)o; for (uint32_t i = 0; i < x->cls->nfields; i++) { uint32_t n; const uint8_t *s = item(vm, x->cls->fields, i, &n); jkey(vm, (const char *)s, n, pretty, depth + 1, first); first = 0; jput(vm, x->f[i], pretty, depth + 1); } }
  else {
    Map *m = (Map *)o;
    for (uint32_t i = 0; i < m->used; i++) if (m->k[i].t != T_UNINIT) { Value k = text_of(vm, m->k[i]); vm->pin = k; jkey(vm, ((Str *)k.u.o)->p, ((Str *)k.u.o)->len, pretty, depth + 1, first); first = 0; jput(vm, m->v[i], pretty, depth + 1); }
  }
  if (!first) nl(vm, pretty, depth);
  sb_ch(vm, '}');
}
N(n_jstr) { uint32_t from = vm->sblen; jput(vm, a[0], 0, 0); return sb_take(vm, from); }
N(n_jpretty) { uint32_t from = vm->sblen; jput(vm, a[0], 1, 0); return sb_take(vm, from); }

/* Reading JSON: first check that all of it is valid, then turn it into the asked-for type straight from the text. */
typedef struct { const char *p, *e; } J;
static void jws(J *j) { while (j->p < j->e && (*j->p == ' ' || *j->p == '\n' || *j->p == '\r' || *j->p == '\t')) j->p++; }
static int jhex(J *j, uint32_t *c) { *c = 0; for (int i = 0; i < 4; i++, j->p++) { if (j->p >= j->e) return 0; char x = *j->p; int d = x >= '0' && x <= '9' ? x - '0' : x >= 'a' && x <= 'f' ? x - 87 : x >= 'A' && x <= 'F' ? x - 55 : -1; if (d < 0) return 0; *c = *c << 4 | (uint32_t)d; } return 1; }
/** Skips a string. With `vm`, also appends what it says to the text buffer. */
static int jstring(VM *vm, J *j) {
  if (j->p >= j->e || *j->p != '"') return 0;
  for (j->p++; j->p < j->e;) {
    uint8_t c = (uint8_t)*j->p++;
    if (c == '"') return 1;
    if (c < 32) return 0;
    if (c != '\\') { if (vm) sb_ch(vm, (char)c); continue; }
    if (j->p >= j->e) return 0;
    c = (uint8_t)*j->p++; const char *k = "\"\\/bfnrt", *v = "\"\\/\b\f\n\r\t", *at = c ? strchr(k, c) : NULL;
    if (at) { if (vm) sb_ch(vm, v[at - k]); continue; }
    uint32_t u, w; if (c != 'u' || !jhex(j, &u)) return 0;
    if (u >= 0xd800 && u < 0xdc00 && j->e - j->p >= 6 && j->p[0] == '\\' && j->p[1] == 'u') { J q = {j->p + 2, j->e}; if (jhex(&q, &w) && w >= 0xdc00 && w < 0xe000) { u = 0x10000 + ((u - 0xd800) << 10) + (w - 0xdc00); j->p = q.p; } }
    if (vm) { char b[4]; if (u >= 0xd800 && u < 0xe000) u = 0xfffd; sb_add(vm, b, ch_put(b, u)); }
  }
  return 0;
}
static int jskip(J *j, int depth) {
  if (depth > 200) return 0;
  jws(j); if (j->p >= j->e) return 0;
  char c = *j->p;
  if (c == '"') return jstring(NULL, j);
  if (c == '{' || c == '[') {
    char close = c == '{' ? '}' : ']'; j->p++; jws(j); if (j->p < j->e && *j->p == close) { j->p++; return 1; }
    for (;;) {
      if (c == '{') { jws(j); if (!jstring(NULL, j)) return 0; jws(j); if (j->p >= j->e || *j->p++ != ':') return 0; }
      if (!jskip(j, depth + 1)) return 0;
      jws(j); if (j->p >= j->e) return 0;
      if (*j->p == close) { j->p++; return 1; }
      if (*j->p++ != ',') return 0;
    }
  }
  static const char *W[] = {"true", "false", "null"};
  for (int i = 0; i < 3; i++) { size_t n = strlen(W[i]); if ((size_t)(j->e - j->p) >= n && !memcmp(j->p, W[i], n)) { j->p += n; return 1; } }
  const char *p = j->p, *e = j->e; if (p < e && *p == '-') p++;
#define DIG (p < e && *p >= '0' && *p <= '9')
  if (!DIG) return 0;
  if (*p == '0') p++; else while (DIG) p++;
  if (p < e && *p == '.') { p++; if (!DIG) return 0; while (DIG) p++; }
  if (p < e && (*p == 'e' || *p == 'E')) { p++; if (p < e && (*p == '+' || *p == '-')) p++; if (!DIG) return 0; while (DIG) p++; }
  j->p = p; return 1;
}
static int jvalid(Str *s) { J j = {s->p, s->p + s->len}; if (!jskip(&j, 0)) return 0; jws(&j); return j.p == j.e; }
N(n_jvalid) { (void)vm; return BOOLV(jvalid(S(0))); }

typedef struct Path { const struct Path *up; const char *name; uint32_t n; int64_t i; } Path;
static void path_out(VM *vm, const Path *p) { char b[24]; if (!p) { sb_ch(vm, '$'); return; } path_out(vm, p->up); if (p->name) { sb_ch(vm, '.'); sb_add(vm, p->name, p->n); } else { fmt_int(b, p->i); sb_ch(vm, '['); sb_z(vm, b); sb_ch(vm, ']'); } }
/* Decoding errors leave a message in vm->sb and unwind by returning 0. */
static int jfail(VM *vm, const Path *path, const char *fmt, const char *x, uint32_t n) { path_out(vm, path); sb_z(vm, ": "); for (; *fmt; fmt++) if (*fmt == '@') sb_add(vm, x, n); else sb_ch(vm, *fmt); return 0; }
static const char *jkind(J j) { jws(&j); char c = *j.p; return c == '"' ? "string" : c == '{' ? "object" : c == '[' ? "array" : c == 'n' ? "null" : c == 't' || c == 'f' ? "boolean" : "number"; }
static int jwant(VM *vm, const Path *path, const char *what, uint32_t n, const char *more_, J j) { path_out(vm, path); sb_z(vm, ": expected "); sb_add(vm, what, n); sb_z(vm, more_); sb_z(vm, ", found "); sb_z(vm, jkind(j)); return 0; }

/* A type is described by JSON such as ["l","i"]; class parameters ["p",0] are looked up in `args`. */
typedef struct Env { const struct Env *up; const char *args; const char *e; } Env;
static J dsub(J d, int i) { d.p++; for (jws(&d); i > 0 && d.p < d.e && *d.p != ']'; i--) { jskip(&d, 0); jws(&d); if (d.p < d.e && *d.p == ',') d.p++; jws(&d); } return d; }
static int64_t parse_big(VM *vm, const char *p, const char *e, int *ok) { (void)vm; int neg = p < e && *p == '-'; uint64_t u = 0; if (neg) p++; *ok = p < e; for (; p < e; p++) { uint64_t d = (uint64_t)(*p - '0'); if (*p < '0' || *p > '9') { *ok = 0; return 0; } if (u > (UINT64_MAX - d) / 10) { *ok = -1; return 0; } u = u * 10 + d; } if (u > (uint64_t)INT64_MAX + (uint64_t)neg) *ok = -1; return (int64_t)(neg ? 0 - u : u); }

static int jdecode(VM *vm, J *j, J d, const Env *env, const Path *path, Value *out, int depth) {
  jws(j); jws(&d); J at = *j; char c = *j->p;
  if (depth > 100) return jfail(vm, path, "nested too deeply", "", 0);
  if (d.p >= d.e) BAD(vm);
  if (*d.p == '"') {
    J q; int ok; double f; const char *s;
    jskip(j, 0);
    switch (d.p[1]) {
      case 'i':
        s = at.p; if (c == '"') { int64_t v = parse_big(vm, at.p + 1, j->p - 1, &ok); if (!ok) return jwant(vm, path, "Integer", 7, "", at); if (ok < 0) return jfail(vm, path, "integer out of 64-bit range", "", 0); *out = INTV(v); return 1; }
        if (c != '-' && (c < '0' || c > '9')) return jwant(vm, path, "Integer", 7, "", at);
        { int64_t v = parse_big(vm, s, j->p, &ok); if (ok > 0) { *out = INTV(v); return 1; } if (ok < 0) return jfail(vm, path, "integer out of 64-bit range", "", 0); }
        f = strtod(s, NULL); if (f != floor(f) || isinf(f)) return jwant(vm, path, "Integer", 7, "", at);
        if (f >= 9223372036854775808.0 || f < -9223372036854775808.0) return jfail(vm, path, "integer out of 64-bit range", "", 0);
        *out = INTV((int64_t)f); return 1;
      case 'f': if (c != '-' && (c < '0' || c > '9')) return jwant(vm, path, "Float", 5, "", at); *out = FLT(strtod(at.p, NULL)); return 1;
      case 's': { if (c != '"') return jwant(vm, path, "String", 6, "", at); uint32_t from = vm->sblen; q = at; jstring(vm, &q); *out = sb_take(vm, from); return 1; }
      case 'b': if (c != 't' && c != 'f') return jwant(vm, path, "Boolean", 7, "", at); *out = BOOLV(c == 't'); return 1;
      case 'v': *out = NIL; return 1;
    }
    BAD(vm);
  }
  char k = d.p[2]; J d1 = dsub(d, 1);
  if (k == 'p') { if (!env) BAD(vm); J q = {env->args, env->e}; return jdecode(vm, j, dsub(q, atoi(d1.p)), env->up, path, out, depth + 1); }
  if (k == 'o') { if (c == 'n') { jskip(j, 0); *out = NONEV; return 1; } if (!jdecode(vm, j, d1, env, path, out, depth + 1)) return 0; *out = SOME(*out); return 1; }
  if (k == 'l' || k == 'S') {
    if (c != '[') return jwant(vm, path, k == 'l' ? "List (JSON array)" : "Set (JSON array)", k == 'l' ? 17 : 16, "", at);
    List *l = k == 'l' ? list_new(vm, 0) : NULL; Map *m = l ? NULL : map_new(vm, O_SET); *out = l ? OBJV(l) : OBJV(m);
    j->p++; jws(j); if (*j->p == ']') { j->p++; return 1; }
    for (int64_t i = 0;; i++) {
      Path here = {path, NULL, 0, i}; Value v; if (!jdecode(vm, j, d1, env, &here, &v, depth + 1)) return 0;
      if (l) list_push(vm, l, v); else map_set(vm, m, v, NIL);
      jws(j); if (*j->p++ == ']') return 1;
    }
  }
  if (k == 'm') {
    if (c != '{') return jwant(vm, path, "Map (JSON object)", 17, "", at);
    Map *m = map_new(vm, O_MAP); *out = OBJV(m); J d2 = dsub(d, 2); char kt = d1.p[1];
    j->p++; jws(j); if (*j->p == '}') { j->p++; return 1; }
    for (;;) {
      jws(j); uint32_t from = vm->sblen; jstring(vm, j); Value key = sb_take(vm, from), v; Str *ks = (Str *)key.u.o; int ok;
      Path here = {path, ks->p, ks->len, 0};
      if (kt == 'i') { int64_t n = parse_big(vm, ks->p, ks->p + ks->len, &ok); if (ok <= 0) return jfail(vm, path, "map key '@' is not an Integer", ks->p, ks->len); key = INTV(n); }
      else if (kt == 'f') { char *e; double f = strtod(ks->p, &e); if (e != ks->p + ks->len) return jfail(vm, path, "map key '@' is not a Float", ks->p, ks->len); key = FLT(f); }
      else if (kt == 'b') { int t = !strcmp(ks->p, "true"); if (!t && strcmp(ks->p, "false")) return jfail(vm, path, "map key '@' is not a Boolean", ks->p, ks->len); key = BOOLV(t); }
      else if (kt != 's') return jfail(vm, path, "unsupported map key type", "", 0);
      jws(j); j->p++; if (!jdecode(vm, j, d2, env, &here, &v, depth + 1)) return 0;
      map_set(vm, m, key, v); jws(j); if (*j->p++ == '}') return 1;
    }
  }
  /* looks up one name in the object at `at`; the last one wins, as in JavaScript */
#define FIELD(nm, nn, res) do { J q_ = at; res.p = NULL; q_.p++; jws(&q_); while (*q_.p != '}') { uint32_t f_ = vm->sblen; jstring(vm, &q_); int hit_ = vm->sblen - f_ == (nn) && !memcmp(vm->sb ? vm->sb + f_ : "", nm, nn); vm->sblen = f_; jws(&q_); q_.p++; jws(&q_); if (hit_) res = q_; jskip(&q_, 0); jws(&q_); if (*q_.p == ',') q_.p++; jws(&q_); } } while (0)
  if (k == 'r') {
    jskip(j, 0); J f;
    if (c == '{') for (int e = 0; e < 2; e++) {
      const char *nm = e ? "err" : "ok"; uint32_t nn = e ? 3 : 2; FIELD(nm, nn, f);
      if (f.p) { Path here = {path, nm, nn, 0}; if (!jdecode(vm, &f, dsub(d, 1 + e), env, &here, out, depth + 1)) return 0; *out = e ? box(vm, O_ERR, *out) : OKV(*out); return 1; }
    }
    { const char *w = "Result ({\"ok\": ...} or {\"err\": ...})"; return jwant(vm, path, w, (uint32_t)strlen(w), "", at); }
  }
  if (k == 'c') {
    int ci = atoi(d1.p); if (ci < 0 || (uint32_t)ci >= vm->nclass) BAD(vm);
    Class *cl = &vm->classes[ci]; if (c != '{') return jwant(vm, path, cl->name, cl->nlen, " (JSON object)", at);
    if (!cl->tlen) return jfail(vm, path, "class @ cannot be decoded", cl->name, cl->nlen);
    jskip(j, 0); J types = {(const char *)cl->types, (const char *)cl->types + cl->tlen}, args = dsub(d, 2); Env inner = {env, args.p, args.e};
    Object *o = newobj(vm, O_OBJECT, sizeof(Object) + cl->nfields * sizeof(Value)); o->cls = cl; *out = OBJV(o);
    for (uint32_t i = 0; i < cl->nfields; i++) {
      uint32_t n; const char *nm = (const char *)item(vm, cl->fields, i, &n); J f, t = dsub(types, (int)i); Path here = {path, nm, n, 0}; FIELD(nm, n, f);
      if (!f.p) { J tt = t; const Env *en = &inner; if (tt.p[0] == '[' && tt.p[2] == 'p') { J q = {inner.args, inner.e}; tt = dsub(q, atoi(dsub(tt, 1).p)); (void)en; }
        if (tt.p[0] == '[' && tt.p[2] == 'o') { o->f[i] = NONEV; continue; } path_out(vm, path); sb_z(vm, ": missing field '"); sb_add(vm, nm, n); sb_z(vm, "' of "); sb_add(vm, cl->name, cl->nlen); return 0; }
      if (!jdecode(vm, &f, t, &inner, &here, &o->f[i], depth + 1)) return 0;
    }
    return 1;
  }
  BAD(vm);
}
N(n_jdecode) {
  Str *t = S(0), *s = S(1); if (!jvalid(s)) return ERRZ("invalid JSON");
  J j = {s->p, s->p + s->len}, d = {t->p, t->p + t->len}, chk = d; if (!jskip(&chk, 0)) BAD(vm);
  uint32_t from = vm->sblen; Value v;
  if (!jdecode(vm, &j, d, NULL, NULL, &v, 0)) return box(vm, O_ERR, sb_take(vm, from));
  return OKV(v);
}

/* ---------- encoding ---------- */
static const char HEX[] = "0123456789abcdef", B64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
N(n_hex) { Str *s = S(0); uint32_t from = vm->sblen; for (uint32_t i = 0; i < s->len; i++) { uint8_t c = (uint8_t)s->p[i]; sb_ch(vm, HEX[c >> 4]); sb_ch(vm, HEX[c & 15]); } return sb_take(vm, from); }
N(n_b64) {
  Str *s = S(0); const uint8_t *p = (const uint8_t *)s->p; uint32_t from = vm->sblen;
  for (uint32_t i = 0; i < s->len; i += 3) { uint32_t r = s->len - i, w = (uint32_t)p[i] << 16 | (r > 1 ? (uint32_t)p[i + 1] << 8 : 0) | (r > 2 ? p[i + 2] : 0); sb_ch(vm, B64[w >> 18]); sb_ch(vm, B64[w >> 12 & 63]); sb_ch(vm, r > 1 ? B64[w >> 6 & 63] : '='); sb_ch(vm, r > 2 ? B64[w & 63] : '='); }
  return sb_take(vm, from);
}
static int utf8_ok(const char *p, uint32_t n) { for (const char *e = p + n; p < e;) { uint32_t k = ch_len(p, e), c = ch_get(p, k); if ((k == 1 && c > 127) || (k == 2 && c < 0x80) || (k == 3 && (c < 0x800 || (c >= 0xd800 && c < 0xe000))) || (k == 4 && (c < 0x10000 || c > 0x10ffff))) return 0; p += k; } return 1; }
N(n_unb64) {
  Str *s = S(0); uint32_t from = vm->sblen, w = 0; int bits = 0, n = 0, pads = 0, bad = 0;
  for (uint32_t i = 0; i < s->len && !bad; i++) { char c = s->p[i]; if (is_space((uint8_t)c)) continue; if (c == '=') { pads++; continue; } const char *at = c ? strchr(B64, c) : NULL; if (!at || pads) { bad = 1; break; } w = w << 6 | (uint32_t)(at - B64); bits += 6; n++; if (bits >= 8) { bits -= 8; sb_ch(vm, (char)(w >> bits & 255)); } }
  if (n % 4 == 1 || pads > 2 || (pads && (n + pads) % 4)) bad = 1;
  if (bad || !utf8_ok(vm->sb ? vm->sb + from : "", vm->sblen - from)) { vm->sblen = from; return ERRZ("invalid base64 or not UTF-8 text"); }
  return OKV(sb_take(vm, from));
}
N(n_url) { Str *s = S(0); uint32_t from = vm->sblen; for (uint32_t i = 0; i < s->len; i++) { uint8_t c = (uint8_t)s->p[i]; if (c && (strchr("-_.!~*'()", c) || (c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z'))) sb_ch(vm, (char)c); else { sb_ch(vm, '%'); sb_ch(vm, (char)(HEX[c >> 4] >= 'a' ? HEX[c >> 4] - 32 : HEX[c >> 4])); sb_ch(vm, (char)(HEX[c & 15] >= 'a' ? HEX[c & 15] - 32 : HEX[c & 15])); } } return sb_take(vm, from); }
N(n_unurl) {
  Str *s = S(0); uint32_t from = vm->sblen; int bad = 0;
  for (uint32_t i = 0; i < s->len; i++) { if (s->p[i] != '%') { sb_ch(vm, s->p[i]); continue; } int v = 0; for (int k = 1; k < 3; k++) { char x = i + (uint32_t)k < s->len ? s->p[i + (uint32_t)k] : 0; int d = x >= '0' && x <= '9' ? x - '0' : x >= 'a' && x <= 'f' ? x - 87 : x >= 'A' && x <= 'F' ? x - 55 : -1; if (d < 0) bad = 1; v = v * 16 + (d < 0 ? 0 : d); } i += 2; sb_ch(vm, (char)v); }
  if (bad || !utf8_ok(vm->sb ? vm->sb + from : "", vm->sblen - from)) { vm->sblen = from; return ERRZ("invalid percent-encoding"); }
  return OKV(sb_take(vm, from));
}

/* ---------- things small devices don't have: programs get an ordinary Err they can handle ---------- */
#define NOPE(name, msg) NN(name) return ERRZ(msg); }
#define NOPE_TASK(name, msg) NN(name) return done_task(vm, ERRZ(msg)); }
NOPE(n_nofs, "this device doesn't have files")
NN(n_exists) (void)vm; return BOOLV(0); }
NOPE_TASK(n_nonet, "this device doesn't have a network connection")
NOPE_TASK(n_noproc, "this device can't start other programs")
NOPE_TASK(n_nostore, "app storage is only available to apps running on OUMUA Cloud")
NN(n_usage) /* no AI here, so every total is zero */
  for (uint32_t i = 0; i < vm->nclass; i++) if (vm->classes[i].nlen == 7 && !memcmp(vm->classes[i].name, "AiUsage", 7) && vm->classes[i].nfields == 5) {
    Object *o = newobj(vm, O_OBJECT, sizeof(Object) + 5 * sizeof(Value)); o->cls = &vm->classes[i];
    o->f[0] = o->f[1] = o->f[2] = INTV(0); o->f[3] = SOME(FLT(0)); o->f[4] = FLT(0); return OBJV(o);
  }
  BAD(vm);
}
NN(n_noai) /* Err(AiError("disabled", ...)) */
  for (uint32_t i = 0; i < vm->nclass; i++) if (vm->classes[i].nlen == 7 && !memcmp(vm->classes[i].name, "AiError", 7) && vm->classes[i].nfields == 2) {
    Object *o = newobj(vm, O_OBJECT, sizeof(Object) + 2 * sizeof(Value)); o->cls = &vm->classes[i];
    o->f[0] = STR(vm, "disabled", 8); const char *m = "AI is not available on this device"; o->f[1] = STR(vm, m, strlen(m)); return done_task(vm, box(vm, O_ERR, OBJV(o)));
  }
  BAD(vm);
}

static const NativeDef NATIVES[] = {
  {"print", 1, n_print}, {"input", 1, n_input}, {"panic", 1, n_panic}, {"toString", 1, n_toString}, {"range", 3, n_range}, {"sleep", 1, n_sleep},
  {"Integer.toFloat", 1, n_i2f}, {"Integer.toString", 1, n_toString}, {"Integer.pow", 2, n_ipow}, {"Float.toInteger", 1, n_f2i}, {"Float.toString", 1, n_toString},
  {"Float.abs", 1, n_fabs}, {"Float.floor", 1, n_floor}, {"Float.ceil", 1, n_ceil}, {"Float.round", 1, n_round}, {"Float.sqrt", 1, n_sqrt}, {"Float.isNaN", 1, n_isnan}, {"Boolean.toString", 1, n_toString},
  {"String.length", 1, n_slen}, {"String.upper", 1, n_upper}, {"String.lower", 1, n_lower}, {"String.trim", 1, n_trim}, {"String.contains", 2, n_scontains}, {"String.startsWith", 2, n_starts}, {"String.endsWith", 2, n_ends},
  {"String.split", 2, n_split}, {"String.replace", 3, n_replace}, {"String.indexOf", 2, n_sindex}, {"String.substring", 3, n_substring}, {"String.chars", 1, n_chars}, {"String.repeat", 2, n_repeat},
  {"String.parseInteger", 1, n_parseInt}, {"String.parseFloat", 1, n_parseFloat}, {"String.toString", 1, n_toString}, {"String.padStart", 3, n_padStart}, {"String.padEnd", 3, n_padEnd}, {"String.trimStart", 1, n_trimStart}, {"String.trimEnd", 1, n_trimEnd}, {"String.count", 2, n_scount},
  {"List.length", 1, n_llen}, {"List.push", 2, n_push}, {"List.pop", 1, n_pop}, {"List.get", 2, n_lget}, {"List.set", 3, n_lset}, {"List.insert", 3, n_insert}, {"List.removeAt", 2, n_removeAt}, {"List.contains", 2, n_lcontains}, {"List.indexOf", 2, n_lindex},
  {"List.slice", 3, n_slice}, {"List.reverse", 1, n_reverse}, {"List.concat", 2, n_concat}, {"List.join", 2, n_join}, {"List.clear", 1, n_lclear}, {"List.distinct", 1, n_distinct},
  {"Map.length", 1, n_mlen}, {"Map.get", 2, n_mget}, {"Map.set", 3, n_mset}, {"Map.has", 2, n_mhas}, {"Map.remove", 2, n_mdel}, {"Map.keys", 1, n_keys}, {"Map.values", 1, n_values}, {"Map.clear", 1, n_mclear},
  {"Set.length", 1, n_elen}, {"Set.add", 2, n_eadd}, {"Set.has", 2, n_ehas}, {"Set.remove", 2, n_edel}, {"Set.toList", 1, n_elist},
  {"math.sqrt", 1, n_sqrt}, {"math.sin", 1, n_sin}, {"math.cos", 1, n_cos}, {"math.tan", 1, n_tan}, {"math.atan2", 2, n_atan2}, {"math.log", 1, n_log}, {"math.exp", 1, n_exp}, {"math.pow", 2, n_pow}, {"math.random", 0, n_random}, {"math.randomInt", 2, n_randomInt},
  {"time.now", 0, n_now}, {"time.monotonic", 0, n_mono}, {"time.parseIso", 1, n_parseIso}, {"log.debug", 1, n_debug}, {"log.info", 1, n_info}, {"log.warn", 1, n_warn}, {"log.error", 1, n_error}, {"env.args", 0, n_args}, {"env.get", 1, n_envget},
  {"device.read", 1, n_dread}, {"device.write", 2, n_dwrite}, {"device.send", 2, n_dsend}, {"device.receive", 1, n_dreceive},
  {"json.stringify", 1, n_jstr}, {"json.stringifyPretty", 1, n_jpretty}, {"json.decode", 2, n_jdecode}, {"json.isValid", 1, n_jvalid},
  {"encoding.hexEncode", 1, n_hex}, {"encoding.base64Encode", 1, n_b64}, {"encoding.base64Decode", 1, n_unb64}, {"encoding.urlEncode", 1, n_url}, {"encoding.urlDecode", 1, n_unurl},
  {"fs.readFile", 1, n_nofs}, {"fs.writeFile", 2, n_nofs}, {"fs.appendFile", 2, n_nofs}, {"fs.exists", 1, n_exists}, {"fs.listDir", 1, n_nofs}, {"fs.remove", 1, n_nofs}, {"fs.mkdir", 1, n_nofs},
  {"http.get", 1, n_nonet}, {"http.post", 2, n_nonet}, {"process.run", 3, n_noproc}, {"store.get", 1, n_nostore}, {"store.set", 2, n_nostore}, {"store.delete", 1, n_nostore}, {"store.keys", 1, n_nostore}, {"ai.invoke", 3, n_noai}, {"ai.usage", 0, n_usage},
  {NULL, 0, NULL},
};
#undef S
#undef I
#undef F
#undef L
#undef M
#undef E
#undef N
#undef NN
