const test = require("node:test");
const assert = require("node:assert/strict");
const {
  applyCheckIn,
  canViewParticipantPass,
  createPassIdentity,
  getParticipantPassState,
  getPassFilterStatus,
  hasAdminSession,
  normalizePassOverrides,
  snapshotPublishedPass,
  validatePublishablePass,
} = require("../lib/participant-passes");
const { createParticipantPassPdf } = require("../lib/participant-pass-pdf");
const { getProblemCapacity, parseProblemTeamLimit } = require("../lib/problem-capacity");

const publishedPass = {
  participantId: 7,
  status: "active",
  checkedInAt: null,
  publishedData: { participantName: "Ada" },
};

test("admin access requires an authenticated admin session", () => {
  assert.equal(hasAdminSession({ admin: { id: 2 } }), true);
  assert.equal(hasAdminSession({ participant: { id: 2 } }), false);
  assert.equal(hasAdminSession({ admin: { id: 0 } }), false);
  assert.equal(hasAdminSession(null), false);
});

test("participants can view only their own published pass after selecting a problem", () => {
  assert.equal(canViewParticipantPass({
    viewerParticipantId: 7,
    pass: publishedPass,
  }), true);
  assert.equal(canViewParticipantPass({
    viewerParticipantId: 8,
    pass: publishedPass,
  }), false);
  assert.equal(canViewParticipantPass({
    viewerParticipantId: 7,
    pass: publishedPass,
    hasSelection: false,
  }), false);
  assert.equal(canViewParticipantPass({
    viewerParticipantId: 7,
    pass: { ...publishedPass, checkedInAt: new Date() },
    hasSelection: false,
  }), false);
  assert.equal(canViewParticipantPass({
    viewerParticipantId: 7,
    pass: { ...publishedPass, status: "revoked" },
  }), false);
  assert.equal(canViewParticipantPass({
    viewerParticipantId: 7,
    pass: { ...publishedPass, status: "draft", publishedData: null },
  }), false);
  assert.equal(canViewParticipantPass({
    viewerParticipantId: 7,
    pass: { ...publishedPass, publishedData: null },
  }), false);
  assert.equal(canViewParticipantPass({
    viewerParticipantId: 7,
    pass: { ...publishedPass, checkedInAt: new Date() },
  }), true);
});

test("a participant receives pass access after selecting a problem", () => {
  assert.equal(getParticipantPassState({
    pass: null,
    hasSelection: false,
  }), "no_selection");
  assert.equal(getParticipantPassState({
    pass: { ...publishedPass, checkedInAt: new Date() },
    hasSelection: false,
  }), "no_selection");
  assert.equal(getParticipantPassState({
    pass: publishedPass,
    hasSelection: true,
  }), "active");
  assert.equal(getPassFilterStatus({ pass: publishedPass }), "active");
});

test("problem selection capacity defaults to unlimited and supports a custom cap", () => {
  assert.equal(parseProblemTeamLimit(""), null);
  assert.equal(parseProblemTeamLimit("8"), 8);
  assert.deepEqual(getProblemCapacity(null, 25), {
    teamLimit: null,
    teamCount: 25,
    availableSlots: null,
    isFull: false,
  });
  assert.deepEqual(getProblemCapacity(8, 7), {
    teamLimit: 8,
    teamCount: 7,
    availableSlots: 1,
    isFull: false,
  });
  assert.equal(getProblemCapacity(8, 8).isFull, true);
  assert.equal(getProblemCapacity(4, 8).availableSlots, 0);
  assert.throws(() => parseProblemTeamLimit("0"), /positive whole number/);
  assert.throws(() => parseProblemTeamLimit("2.5"), /positive whole number/);
});

test("pass identities are opaque and generated independently of participant details", () => {
  const first = createPassIdentity();
  const second = createPassIdentity();
  assert.match(first.passId, /^DN-[A-F0-9]{18}$/);
  assert.match(first.qrToken, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first.passId, second.passId);
  assert.notEqual(first.qrToken, second.qrToken);
  assert.doesNotMatch(first.passId + first.qrToken, /Ada|Team|email/i);
});

test("display overrides validate email and keep draft separate from publication snapshots", () => {
  const draft = normalizePassOverrides({
    participantName: "Ada Lovelace",
    teamName: "Analytical Engines",
    role: "Team Leader",
    deliveryEmail: "ADA@example.com",
  });
  assert.equal(draft.deliveryEmail, "ada@example.com");
  const published = snapshotPublishedPass(draft);
  draft.participantName = "Changed Draft";
  assert.equal(published.participantName, "Ada Lovelace");
  assert.throws(() => normalizePassOverrides({
    participantName: "Ada",
    teamName: "Team",
    role: "Lead",
    deliveryEmail: "not-an-email",
  }), /valid delivery email/);
});

test("publishing requires participant and event identity but allows an unannounced event time", () => {
  assert.doesNotThrow(() => validatePublishablePass(
    { participantName: "Ada", teamName: "Team", role: "Team Leader", deliveryEmail: "ada@example.com" },
    { eventName: "Hackathon", eventDate: "To be announced", eventTime: "", eventVenue: "To be announced" },
  ));
  assert.throws(() => validatePublishablePass(
    { participantName: "Ada", teamName: "Team", role: "Team Leader", deliveryEmail: "ada@example.com" },
    { eventName: "Hackathon", eventDate: "", eventTime: "", eventVenue: "Hyderabad" },
  ), /Event date/);
});

test("revoked and already checked-in passes cannot be checked in again", () => {
  const checkedAt = new Date("2026-07-24T03:30:00.000Z");
  assert.equal(applyCheckIn(publishedPass, checkedAt), checkedAt);
  assert.throws(() => applyCheckIn({ ...publishedPass, status: "revoked" }), /not active/);
  assert.throws(() => applyCheckIn({ ...publishedPass, checkedInAt: checkedAt }), /already been checked in/);
});

test("revoked passes remain unavailable even if a previous check-in timestamp exists", () => {
  const revokedPass = { ...publishedPass, status: "revoked", checkedInAt: new Date() };
  assert.equal(getParticipantPassState({ pass: revokedPass }), "revoked");
  assert.equal(getPassFilterStatus({ pass: revokedPass }), "revoked");
});

test("PDF output embeds a QR image and is a valid PDF document", async () => {
  const pdf = await createParticipantPassPdf({
    pass: {
      passId: "DN-1234567890ABCDEF12",
      participantName: "Ada Lovelace",
      teamName: "Analytical Engines",
      role: "Team Leader",
      deliveryEmail: "ada@example.com",
    },
    template: {
      eventName: "Hyderabad 2035 Hackathon",
      eventDate: "24 July 2026",
      eventTime: "9:00 AM",
      timezone: "Asia/Kolkata",
      eventVenue: "Hyderabad",
      entryInstructions: "Show this pass at the entrance.",
      title: "PARTICIPANT PASS",
      subtitle: "Present at check-in.",
      accentColor: "#e32879",
      backgroundColor: "#fce8f3",
    },
    qrPayload: "https://example.test/admin/passes/check-in/opaque-token",
  });
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(pdf.length > 1000);
  assert.ok(pdf.includes(Buffer.from("/Subtype /Image")));
});
