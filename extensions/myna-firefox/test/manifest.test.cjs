const test = require("node:test");
const assert = require("node:assert/strict");
const manifest = require("../manifest.json");

test("the Firefox bridge has only narrow, explicit permissions", () => {
  assert.deepEqual(manifest.permissions, ["activeTab", "scripting", "nativeMessaging", "menus", "storage"]);
  assert.equal(manifest.host_permissions, undefined);
  assert.deepEqual(manifest.optional_host_permissions, ["https://*/*", "http://*/*"]);
  assert.equal(manifest.browser_specific_settings.gecko.id, "firefox-anchor@myna.local");
});

test("the user can assign a focus-preserving arm shortcut", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.commands._execute_action);
  assert.equal(manifest.commands._execute_action.suggested_key, undefined);
});

 test("S1B r1 has a visible static build marker consistent with manifest", () => {
  const html = require("node:fs").readFileSync(require.resolve("../sidebar.html"), "utf8");
  assert.equal(manifest.version,"0.1.1");
  assert.match(manifest.sidebar_action.default_title,/S1B r1/);
  assert.match(html,/data-build="S1B-r1"/);
  assert.ok(html.includes("Myna · S1B r1 · "+manifest.version));
  assert.match(html,/<script src="notification-settings-sidebar\.js"><\/script>/);
 });
