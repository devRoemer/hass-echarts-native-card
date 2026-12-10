// Reads an ECharts option pasted into the editor: JSON, or a JavaScript object as the ECharts examples write it
// (`option = { title: { text: 'A' }, }; // comment`). Values only: functions and code are not run.

/** Why a paste could not be read: a text key (paste.*) with its values; the message is the English text. */
export type PasteReason = "object" | "unexpected" | "function" | "code" | "end" | "unclosed" | "expected" | "name" | "colon";

const REASONS: Record<PasteReason, string> = {
  object: "expected an object ({ … })",
  unexpected: 'unexpected "{c}"',
  function: "functions are not taken over; write them in YAML as EVAL: (see the wiki page EVAL)",
  code: '"{word}" is code, not a value',
  end: "the text ends too early",
  unclosed: "a text is not closed",
  expected: "expected {a} or {b}",
  name: "expected a name",
  colon: 'expected ":" after {key}',
};

export class PasteError extends Error {
  constructor(
    readonly reason: PasteReason,
    readonly vars: Record<string, string> = {},
    /** The line it happened in; undefined for the whole text. */
    readonly line?: number,
  ) {
    const text = REASONS[reason].replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "");
    super(line === undefined ? text : `${text} (line ${line})`);
  }
}

/** The option object in `text`; throws PasteError with a short reason. */
export function parseOption(text: string): Record<string, unknown> {
  // The examples assign the option: `option = {…};`, also with var, let or const.
  const body = text.trim().replace(/^(?:(?:var|let|const)\s+)?option\s*=\s*/, "").replace(/;\s*$/, "");
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    value = new Reader(body).document();
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new PasteError("object");
  return value as Record<string, unknown>;
}

class Reader {
  private i = 0;
  constructor(private readonly s: string) {}

  document(): unknown {
    const value = this.value();
    this.space();
    if (this.i < this.s.length) this.fail("unexpected", { c: this.s[this.i] });
    return value;
  }

  private fail(reason: PasteReason, vars: Record<string, string> = {}): never {
    throw new PasteError(reason, vars, this.s.slice(0, this.i).split("\n").length);
  }

  /** Skips white space and comments. */
  private space(): void {
    for (;;) {
      const rest = this.s.slice(this.i);
      const skip = /^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(rest);
      if (!skip) return;
      this.i += skip[0].length;
    }
  }

  private value(): unknown {
    this.space();
    const c = this.s[this.i];
    if (c === "{") return this.object();
    if (c === "[") return this.array();
    if (c === '"' || c === "'" || c === "`") return this.string();
    const number = /^[-+]?(?:0x[0-9a-f]+|(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/i.exec(this.s.slice(this.i));
    if (number) {
      this.i += number[0].length;
      return Number(number[0]);
    }
    const word = this.word();
    if (word === "true") return true;
    if (word === "false") return false;
    if (word === "null" || word === "undefined") return null;
    if (word === "function" || this.s.slice(this.i).trimStart().startsWith("=>")) {
      this.fail("function");
    }
    if (word) this.fail("code", { word });
    if (c === undefined) this.fail("end");
    this.fail("unexpected", { c });
  }

  private word(): string {
    const word = /^[A-Za-z_$][\w$.]*/.exec(this.s.slice(this.i));
    if (!word) return "";
    this.i += word[0].length;
    return word[0];
  }

  private string(): string {
    const quote = this.s[this.i++];
    let out = "";
    while (this.i < this.s.length && this.s[this.i] !== quote) {
      const c = this.s[this.i++];
      if (c !== "\\") {
        out += c;
        continue;
      }
      const e = this.s[this.i++];
      const escapes: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0" };
      if (e === "u") {
        out += String.fromCharCode(parseInt(this.s.slice(this.i, this.i + 4), 16));
        this.i += 4;
      } else out += escapes[e] ?? e;
    }
    if (this.s[this.i] !== quote) this.fail("unclosed");
    this.i++;
    return out;
  }

  private array(): unknown[] {
    this.i++;
    const out: unknown[] = [];
    for (;;) {
      this.space();
      if (this.s[this.i] === "]") {
        this.i++;
        return out;
      }
      out.push(this.value());
      this.space();
      if (this.s[this.i] === ",") this.i++;
      else if (this.s[this.i] !== "]") this.fail("expected", { a: '","', b: '"]"' });
    }
  }

  private object(): Record<string, unknown> {
    this.i++;
    const out: Record<string, unknown> = {};
    for (;;) {
      this.space();
      if (this.s[this.i] === "}") {
        this.i++;
        return out;
      }
      const c = this.s[this.i];
      const key = c === '"' || c === "'" ? this.string() : this.word() || this.number();
      if (!key) this.fail("name");
      this.space();
      if (this.s[this.i] !== ":") this.fail("colon", { key });
      this.i++;
      out[key] = this.value();
      this.space();
      if (this.s[this.i] === ",") this.i++;
      else if (this.s[this.i] !== "}") this.fail("expected", { a: '","', b: '"}"' });
    }
  }

  private number(): string {
    const number = /^\d+/.exec(this.s.slice(this.i));
    if (!number) return "";
    this.i += number[0].length;
    return number[0];
  }
}
