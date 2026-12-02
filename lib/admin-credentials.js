function normalizeAdminCredentialChange({ username, newPassword, confirmPassword }) {
  if (typeof username !== "string") {
    throw new Error("Enter a valid admin username.");
  }

  const normalizedUsername = username.trim();
  if (
    normalizedUsername.length < 3 ||
    normalizedUsername.length > 120 ||
    /[\u0000-\u001f\u007f]/.test(normalizedUsername)
  ) {
    throw new Error("Admin username must be 3–120 characters and cannot contain control characters.");
  }

  if (typeof newPassword !== "string" || newPassword.length < 12) {
    throw new Error("New password must be at least 12 characters long.");
  }
  if (Buffer.byteLength(newPassword, "utf8") > 72) {
    throw new Error("New password cannot exceed 72 UTF-8 bytes.");
  }
  if (newPassword !== confirmPassword) {
    throw new Error("New password and confirmation do not match.");
  }

  return { username: normalizedUsername, newPassword };
}

module.exports = { normalizeAdminCredentialChange };
