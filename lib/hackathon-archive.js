const START_NEW_HACKATHON_CONFIRMATION = "START NEW HACKATHON";

function validateStartNewHackathonConfirmation(value) {
  if (value !== START_NEW_HACKATHON_CONFIRMATION) {
    throw new Error(`Type ${START_NEW_HACKATHON_CONFIRMATION} exactly to confirm.`);
  }
}

function createHackathonArchiveSnapshot({
  eventName,
  archivedAt,
  settings,
  participants,
  problems,
  selections,
  passes,
  auditLog,
}) {
  return {
    schemaVersion: 1,
    eventName,
    archivedAt,
    counts: {
      participants: participants.length,
      problems: problems.length,
      selections: selections.length,
      passes: passes.length,
    },
    data: {
      settings,
      participants,
      problems,
      selections,
      passes,
      auditLog,
    },
  };
}

module.exports = {
  START_NEW_HACKATHON_CONFIRMATION,
  createHackathonArchiveSnapshot,
  validateStartNewHackathonConfirmation,
};
