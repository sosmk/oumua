// A blank screen and some keys. It knows nothing about mazes: the program works out every column of the picture.
export const COLUMNS = 160;
export class World {
  static label = "Player"; static options = [["you", "You play"], ["auto", "Watch it play"]]; static memory = 128 * 1024; static keys = true; static preview = true;
  constructor({ option = "you" } = {}) {
    Object.assign(this, { ms: 0, result: 0, messages: [], walk: 0, turn: 0, touched: option === "auto" ? Infinity : 0, auto: option === "auto", frames: 0, gems: 0, total: 0, front: [], back: [], now: { column: 0, size: 0, color: 0, light: 0 }, map: null });
    this.machines = [{ device: {
      read: (n) => ({ walk: this.auto ? 0 : this.walk, turn: this.auto ? 0 : this.turn, columns: COLUMNS, "play by itself": this.auto ? 1 : 0 })[n],
      write: (n, v) => {
        if (n in this.now) this.now[n] = v; else if (n === "wall" || n === "crystal") { if (this.back.length < 1200) this.back.push({ ...this.now, kind: n }); } else if (n === "show") { this.front = this.back; this.back = []; this.frames++; }
        else if (n === "collected") this.gems = v; else if (n === "crystals") this.total = v; else if (n === "won") { if (v) this.result = 1; } else return false; return true;
      },
      send: (n, t) => { if (n !== "radio") return false; this.messages.push({ time: this.ms / 1000, text: t }); return true; },
    } }];
  }
  pass(ms) { this.ms += ms; }
  outcome() { return "You found them all."; }
  numbers() { return [["Crystals", `${this.gems} of ${this.total}`], ["Pictures drawn", String(this.frames)], ["Columns each", String(COLUMNS)]]; }
}
