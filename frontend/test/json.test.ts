import { describe, expect, it } from "vitest";
import { parseOption, PasteError } from "../src/json";

describe("parseOption", () => {
  it("reads JSON", () => {
    expect(parseOption('{"title": {"text": "A"}, "series": [{"type": "bar", "data": [1, 2.5, -3e2]}]}')).toEqual({
      title: { text: "A" },
      series: [{ type: "bar", data: [1, 2.5, -300] }],
    });
  });

  it("reads the option object of an ECharts example", () => {
    const example = `option = {
      // A comment
      xAxis: { type: 'category', data: ['Mon', "Tue"] },
      /* another one */
      yAxis: { type: 'value', min: .5, max: 0x10 },
      series: [{ data: [120, 200,], type: 'line', smooth: true, label: null, 'name': 'It\\'s' },],
    };`;
    expect(parseOption(example)).toEqual({
      xAxis: { type: "category", data: ["Mon", "Tue"] },
      yAxis: { type: "value", min: 0.5, max: 16 },
      series: [{ data: [120, 200], type: "line", smooth: true, label: null, name: "It's" }],
    });
    expect(parseOption("const option = { a: 1 };")).toEqual({ a: 1 });
    expect(parseOption("{ 1: 'x', url: 'https://a.b/c' }")).toEqual({ 1: "x", url: "https://a.b/c" });
  });

  it("says why it cannot read code, lists or broken text", () => {
    expect(() => parseOption("{ formatter: function (p) { return p; } }")).toThrow(/functions are not taken over/);
    expect(() => parseOption("{ formatter: (p) => p }")).toThrow(PasteError);
    expect(() => parseOption("{ color: new echarts.graphic.LinearGradient(0, 0, 0, 1) }")).toThrow(/"new" is code/);
    expect(() => parseOption("[1, 2]")).toThrow(/expected an object/);
    expect(() => parseOption("{ a: 'open }")).toThrow(/not closed/);
    expect(() => parseOption("{ a: 1\n b: 2 }")).toThrow(/line 2/);
  });
});
