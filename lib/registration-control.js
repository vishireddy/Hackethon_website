function isRegistrationOpen(settingValue) {
  return settingValue !== "false";
}

function getNextRegistrationSettingValue(settingValue) {
  return isRegistrationOpen(settingValue) ? "false" : "true";
}

module.exports = {
  getNextRegistrationSettingValue,
  isRegistrationOpen,
};
