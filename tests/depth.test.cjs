// Run from the repository root: node --test tests/depth.test.cjs
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const {test} = require("node:test");
const vm = require("node:vm");
const source = readFileSync(join(__dirname, "..", "depth.js"), "utf8");

function setup({global = false, corruptRegional = false, corruptPreferred = false} = {}) {
  const events = {}, layers = new Map(), sources = new Map(), calls = [];
  let west = 140, south = -59, east = 160, north = -51, lng = 150, lat = -55, zoom = 7;
  const elements = Object.fromEntries(Object.entries({
    enabled: "", min: "1000", max: "2000", opacity: "55", color: "", "opacity-value": "", status: ""
  }).map(([id, value]) => ["depth-" + id, {
    value, style: {}, checked: false, handlers: {},
    addEventListener(name, handler) { this.handlers[name] = handler; }
  }]));
  const get = id => elements["depth-" + id];
  const map = {
    getZoom: () => zoom, getCenter: () => ({lng, lat}),
    getBounds: () => ({
      getWest: () => west, getEast: () => east, getSouth: () => south, getNorth: () => north
    }),
    loaded: () => false, on: (event, fn) => { events[event] = fn; },
    getSource: id => sources.get(id), addSource: (id, data) => sources.set(id, data),
    getLayer: id => layers.get(id), addLayer: layer => layers.set(layer.id, layer),
    setPaintProperty: (id, key, value) => { layers.get(id).paint[key] = value; },
    setLayoutProperty: (id, key, value) => { layers.get(id).layout[key] = value; }
  };
  const window = {location: {href: "https://example.com/map/"}, dispatchEvent() {}};
  const context = {
    map, URL, AbortSignal, window, CustomEvent: class {}, console: {info() {}, warn() {}, debug() {}},
    document: {getElementById: id => elements[id], querySelectorAll: () => []},
    localStorage: {getItem: () => null},
    fetch: async (url, options) => {
      calls.push([url, options.headers.Range]);
      const preferred = url.includes("_Z8");
      const glob = url.includes("_Global_");
      const backup = url.includes("_Z7");
      const file = (glob && global) || backup || (preferred && corruptPreferred);
      const header = Buffer.alloc(16);
      if (!(backup && corruptRegional) && !(preferred && corruptPreferred)) {
        header.write("PMTiles");
        header[7] = 3;
      }
      return new Response(file ? header : "missing", {status: file ? 206 : 404});
    }
  };
  vm.runInNewContext(source, context);
  return {
    get, map, calls, sources, load: events.load, error: events.error,
    go({bounds, center, z}) {
      [west, south, east, north] = bounds; [lng, lat] = center; zoom = z;
      events.moveend();
    },
    visible: id => layers.get(id)?.layout.visibility === "visible"
  };
}
const regional = "okb-depth-highlight", worldwide = "okb-global-depth-highlight";
test("regional fallback, dateline overlap, and invalid ranges", async () => {
  const m = setup({corruptPreferred: true});
  await m.load();
  assert.equal(m.calls.length, 3);
  assert.ok(m.calls.every(([, range]) => range === "bytes=0-15"));
  assert.match(m.sources.get("okb-gebco-depth-dem").url, /_Z7/);
  assert.ok(m.visible(regional));
  m.get("min").value = "1000.5";
  m.get("min").handlers.input();
  assert.equal(m.visible(regional), false);
  assert.match(m.get("status").textContent, /whole metres/);
  m.get("min").value = "1000";
  m.get("min").handlers.input();
  m.go({bounds: [166,-59,-166,-51],center: [-180,-55],z: 7});
  assert.ok(m.visible(regional));
  m.go({bounds: [-140,28,-120,42],center: [-130,35],z: 7});
  assert.equal(m.visible(regional), false);
  assert.match(m.get("status").textContent, /regional only/);
  m.go({bounds: [140,-59,160,-51],center: [150,-55],z: 7});
  assert.ok(m.visible(regional));
});
test("hybrid switches between data sources without stacking highlights", async () => {
  const m = setup({global: true});
  await m.load();
  assert.ok(m.visible(regional));
  assert.equal(m.visible(worldwide), false);
  m.go({bounds: [-140,28,-120,42],center: [-130,35],z: 7});
  assert.ok(m.visible(worldwide));
  assert.equal(m.visible(regional), false);
  m.error({sourceId: "okb-global-depth-dem"});
  m.error({sourceId: "okb-global-depth-dem"});
  m.error({sourceId: "okb-global-depth-dem"});
  assert.equal(m.visible(worldwide), false);
  assert.match(m.get("status").textContent, /regional only/);
});
test("invalid regional archive leaves the toggle disabled when global is absent", async () => {
  const m = setup({corruptRegional: true});
  await m.load();
  assert.ok(m.get("enabled").disabled);
  assert.match(m.get("status").textContent, /tiles unavailable/);
});
