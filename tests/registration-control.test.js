const test = require("node:test");
const assert = require("node:assert/strict");
const {
  getNextRegistrationSettingValue,
  isRegistrationOpen,
} = require("../lib/registration-control");

test("registration is open by default and can be manually closed or reopened", () => {
  assert.equal(isRegistrationOpen(undefined), true);
  assert.equal(isRegistrationOpen("true"), true);
  assert.equal(isRegistrationOpen("false"), false);
  assert.equal(getNextRegistrationSettingValue(undefined), "false");
  assert.equal(getNextRegistrationSettingValue("false"), "true");
});
