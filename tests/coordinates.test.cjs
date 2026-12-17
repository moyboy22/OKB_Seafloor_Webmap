// Run from the repository root: node --test tests/coordinates.test.cjs
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const {test} = require("node:test");
const vm = require("node:vm");
const source = readFileSync(join(__dirname, "..", "tools.js"), "utf8");

function setup() {
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id, {
      value: "", textContent: "", style: {}, events: {},
      addEventListener(name, fn) { this.events[name] = fn; }
    });
    return elements.get(id);
  };
  const flights = [];
  vm.runInNewContext(source, {
    document: {getElementById: get},
    map: {on() {}, getZoom: () => 6, flyTo: ({center}) => flights.push(Array.from(center))}
  });
  return {
    flights,
    submit(lat, lon) {
      get("go-latitude").value = lat;
      get("go-longitude").value = lon;
      let prevented = false;
      get("coordinate-go-form").events.submit({preventDefault() { prevented = true; }});
      assert.ok(prevented);
      return get("coordinate-status").textContent;
    }
  };
}

test("fly-to preserves valid decimal, DDM, DMS and hemisphere input", () => {
  const app = setup();
  for (const [lat, lon, expected] of [
    ["-55.5", "160.25", [160.25, -55.5]],
    ["−55.5", "160°E", [160, -55.5]],
    ["55°30′ S", "170 30 W", [-170.5, -55.5]],
    ["S 55°30′15″", "170:30:00 W", [-170.5, -55.50416666666667]],
    ["55°30.0′S", "W 170°30.0′", [-170.5, -55.5]],
    ["-55 S", "+160 E", [160, -55]],
    ["90°00′00″ N", "180 00 00 W", [-180, 90]],
    ["+.5", "-.5", [-0.5, 0.5]]
  ]) {
    assert.match(app.submit(lat, lon), /^Navigated to/);
    assert.deepEqual(app.flights.at(-1), expected);
  }
  assert.equal(app.flights.length, 8);
});

test("conflicting signs and malformed coordinates report an error without flying", () => {
  const app = setup();
  for (const [lat, lon, error] of [
    ["-55 N", "160 E", /sign and compass direction disagree/],
    ["+55 S", "160 E", /sign and compass direction disagree/],
    ["55 N", "-160 E", /sign and compass direction disagree/],
    ["55..30", "160 E", /Use decimal degrees/],
    ["-55", "1e2", /Use decimal degrees/],
    ["55 S!", "160 E", /Use decimal degrees/],
    ["55.5 30 S", "160 E", /Use decimal degrees/],
    ["S 55 N", "160 E", /only one compass direction/],
    ["55 E", "160 E", /does not match/],
    ["55 60 S", "160 E", /less than 60/],
    ["55 S", "180 00 01 E", /within ±180°/],
    ["90 00 01 S", "160 E", /within ±90°/],
    ["55 S", "", /Enter both latitude and longitude/]
  ]) {
    assert.match(app.submit(lat, lon), error, lat + ", " + lon);
  }
  assert.equal(app.flights.length, 0);
  assert.match(app.submit("55 S", "160 E"), /^Navigated to/);
  assert.deepEqual(app.flights, [[160, -55]]);
});
