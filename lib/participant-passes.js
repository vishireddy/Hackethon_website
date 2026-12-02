const { randomBytes } = require("node:crypto");

const PASS_FIELD_LIMITS = {
  participantName: 120,
  teamName: 160,
  role: 80,
  deliveryEmail: 254,
  eventName: 160,
  eventDate: 100,
  eventTime: 80,
  eventVenue: 200,
  timezone: 80,
  entryInstructions: 500,
};

function createPassIdentity() {
  return {
    passId: `DN-${randomBytes(9).toString("hex").toUpperCase()}`,
    qrToken: randomBytes(32).toString("base64url"),
  };
}

function hasAdminSession(session) {
  return Number.isSafeInteger(Number(session?.admin?.id)) && Number(session.admin.id) > 0;
}

function sameParticipant(viewerParticipantId, passParticipantId) {
  const viewerId = Number(viewerParticipantId);
  const passId = Number(passParticipantId);
  return Number.isSafeInteger(viewerId)
    && viewerId > 0
    && Number.isSafeInteger(passId)
    && passId > 0
    && viewerId === passId;
}

function getParticipantPassState({ pass, hasSelection = true }) {
  if (pass?.status === "revoked") return "revoked";
  if (!hasSelection) return "no_selection";
  if (pass?.checkedInAt) return "checked_in";
  if (!pass || pass.status !== "active" || !pass.publishedData) return "unavailable";
  return "active";
}

function canViewParticipantPass({ viewerParticipantId, pass, hasSelection = true }) {
  const state = getParticipantPassState({ pass, hasSelection });
  return sameParticipant(viewerParticipantId, pass?.participantId)
    && (state === "active" || state === "checked_in");
}

function normalizeText(value, key) {
  const text = String(value ?? "").trim();
  if (text.length > PASS_FIELD_LIMITS[key]) {
    throw new Error(`${key} must be ${PASS_FIELD_LIMITS[key]} characters or fewer.`);
  }
  return text;
}

function normalizePassOverrides(input) {
  const overrides = {
    participantName: normalizeText(input.participantName, "participantName"),
    teamName: normalizeText(input.teamName, "teamName"),
    role: normalizeText(input.role, "role"),
    deliveryEmail: normalizeText(input.deliveryEmail, "deliveryEmail").toLowerCase(),
  };
  if (overrides.deliveryEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(overrides.deliveryEmail)) {
    throw new Error("Enter a valid delivery email address.");
  }
  return overrides;
}

function normalizePassTemplate(input) {
  return {
    eventName: normalizeText(input.eventName, "eventName"),
    eventDate: normalizeText(input.eventDate, "eventDate"),
    eventTime: normalizeText(input.eventTime, "eventTime"),
    eventVenue: normalizeText(input.eventVenue, "eventVenue"),
    timezone: normalizeText(input.timezone, "timezone"),
    entryInstructions: normalizeText(input.entryInstructions, "entryInstructions"),
    title: normalizeText(input.title, "title"),
    subtitle: normalizeText(input.subtitle, "subtitle"),
    accentColor: String(input.accentColor ?? ""),
    backgroundColor: String(input.backgroundColor ?? ""),
    logo: String(input.logo ?? ""),
  };
}

function validatePublishablePass(overrides, template) {
  const required = [
    ["Participant name", overrides.participantName],
    ["Team", overrides.teamName],
    ["Role", overrides.role],
    ["Delivery email", overrides.deliveryEmail],
    ["Event name", template.eventName],
    ["Event date", template.eventDate],
    ["Venue", template.eventVenue],
  ];
  const missing = required.filter(([, value]) => !value).map(([label]) => label);
  if (missing.length) {
    throw new Error(`Complete these required pass fields before publishing: ${missing.join(", ")}.`);
  }
}

function snapshotPublishedPass(draft) {
  return JSON.parse(JSON.stringify(draft));
}

function applyCheckIn(pass, now = new Date()) {
  if (!pass || pass.status !== "active") {
    throw new Error("This pass is not active.");
  }
  if (pass.checkedInAt) {
    throw new Error("This pass has already been checked in.");
  }
  return now;
}

function getPassFilterStatus({ pass }) {
  if (pass?.status === "revoked") return "revoked";
  if (pass?.checkedInAt) return "checked_in";
  if (!pass) return "not_issued";
  if (pass.status === "draft") return "draft";
  return "active";
}

module.exports = {
  applyCheckIn,
  canViewParticipantPass,
  createPassIdentity,
  hasAdminSession,
  getParticipantPassState,
  getPassFilterStatus,
  normalizePassOverrides,
  normalizePassTemplate,
  snapshotPublishedPass,
  validatePublishablePass,
};
