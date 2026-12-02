const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeAdminCredentialChange } = require("../lib/admin-credentials");

test("admin credential changes normalize usernames and accept strong matching passwords", () => {
  assert.deepEqual(normalizeAdminCredentialChange({
    username: "  event-admin ",
    newPassword: "a-secure-password-2026",
    confirmPassword: "a-secure-password-2026",
  }), {
    username: "event-admin",
    newPassword: "a-secure-password-2026",
  });
});

test("admin credential changes reject invalid usernames and weak or mismatched passwords", () => {
  assert.throws(() => normalizeAdminCredentialChange({
    username: "  ",
    newPassword: "a-secure-password-2026",
    confirmPassword: "a-secure-password-2026",
  }), /username/);
  assert.throws(() => normalizeAdminCredentialChange({
    username: "event-admin",
    newPassword: "short",
    confirmPassword: "short",
  }), /12 characters/);
  assert.throws(() => normalizeAdminCredentialChange({
    username: "event-admin",
    newPassword: "a-secure-password-2026",
    confirmPassword: "different-password",
  }), /do not match/);
  assert.throws(() => normalizeAdminCredentialChange({
    username: "event-admin",
    newPassword: "é".repeat(37),
    confirmPassword: "é".repeat(37),
  }), /72 UTF-8 bytes/);
});
