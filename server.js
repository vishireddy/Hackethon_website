require("dotenv").config();

const express = require("express");
const path = require("path");
const fs = require("fs/promises");
const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const nodemailer = require("nodemailer");
const QRCode = require("qrcode");
const XLSX = require("xlsx");
const { Pool } = require("pg");
const session = require("express-session");
const multer = require("multer");
const qrDecoderBundlePath = require.resolve("jsqr");
const {
  applyCheckIn,
  canViewParticipantPass,
  createPassIdentity,
  getParticipantPassState,
  getPassFilterStatus,
  hasAdminSession,
  normalizePassOverrides,
  normalizePassTemplate,
  snapshotPublishedPass,
  validatePublishablePass,
} = require("./lib/participant-passes");
const { createParticipantPassPdf } = require("./lib/participant-pass-pdf");
const { normalizeAdminCredentialChange } = require("./lib/admin-credentials");
const { getProblemCapacity, parseProblemTeamLimit } = require("./lib/problem-capacity");
const {
  getNextRegistrationSettingValue,
  isRegistrationOpen,
} = require("./lib/registration-control");
const {
  createHackathonArchiveSnapshot,
  validateStartNewHackathonConfirmation,
} = require("./lib/hackathon-archive");

const pgPool = new Pool({ connectionString: process.env.DATABASE_URL });
const pool = {
  async query(sql, params = []) {
    let i = 1;
    let pgSql = sql.replace(/\?/g, () => `$${i++}`);
    pgSql = pgSql.replace(/\bAS\s+([a-zA-Z0-9_]+)\b/g, 'AS "$1"');
    const res = await pgPool.query(pgSql, params);
    const rows = res.rows;
    rows.insertId = rows.length > 0 ? rows[0].id : null;
    rows.affectedRows = res.rowCount;
    return [rows];
  },
  async getConnection() {
    const client = await pgPool.connect();
    return {
      async query(sql, params = []) {
        let i = 1;
        let pgSql = sql.replace(/\?/g, () => `$${i++}`);
        pgSql = pgSql.replace(/\bAS\s+([a-zA-Z0-9_]+)\b/g, 'AS "$1"');
        const res = await client.query(pgSql, params);
        const rows = res.rows;
        rows.insertId = rows.length > 0 ? rows[0].id : null;
        rows.affectedRows = res.rowCount;
        return [rows];
      },
      async beginTransaction() { await client.query('BEGIN'); },
      async commit() { await client.query('COMMIT'); },
      async rollback() { await client.query('ROLLBACK'); },
      release() { client.release(); }
    };
  }
};

const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";
const EVENT_TIME_ZONE = process.env.EVENT_TIME_ZONE || "Asia/Kolkata";
const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL || "";
const ASSET_VERSION = "2026-12-02-12";
let publishedUploadsCache = { expiresAt: 0, paths: new Set(), draftPaths: new Set() };
const DEFAULT_DOMAINS = [
  "AI",
  "FinTech",
  "Healthcare",
  "EdTech",
  "Cybersecurity",
  "PropTech",
  "Logistics",
  "LegalTech",
  "ClimaTech",
  "HRTech",
  "InsurTech",
  "Mental Health",
  "GovTech",
  "RetailTech",
  "FoodTech",
];

const PASS_SETTING_KEYS = [
  "pass_title",
  "pass_subtitle",
  "pass_accent_color",
  "pass_background_color",
  "pass_artwork",
  "pass_event_name",
  "pass_event_date",
  "pass_event_time",
  "pass_event_venue",
  "pass_timezone",
  "pass_entry_instructions",
  "pass_logo",
];

const PARTNERS = {
  Ecosystem: [
    { name: "t-hub", logo: "/images/ecosystem-partners/thubhyd_logo.jpeg" },
    { name: "astir ventures", logo: "/images/ecosystem-partners/astir_ventures_logo.jpeg" },
    { name: "Hyderabad Angels", logo: "/images/ecosystem-partners/hyderabad_angels_ventures_logo.jpeg" },
    { name: "DALLAS VENTURE CAPITAL", logo: "/images/ecosystem-partners/dallas_venture_capital_logo.jpeg" }
  ],
  Technology: [
    { name: "rava", logo: "/images/technology-partners/rava_ai_logo.jpeg" },
    { name: "OSEN", logo: "/images/technology-partners/1759527371334.jpeg" },
    { name: "mem0", logo: "/images/technology-partners/mem0_logo.jpeg" }
  ],
  Resource: [
    { name: "PROMPT TECHIES", logo: "/images/prompt-techies.png" }
  ],
  Community: [
    { name: "CodeQuestors", logo: "/images/community-partners/codequesters_logo.jpeg" },
    { name: "DRAPER", logo: "/images/community-partners/draper_startup_house_hyderabad_logo.jpeg" },
    { name: "NEXTGEN NEXUS", logo: "/images/community-partners/nextgen_nexus_logo.jpeg" },
    { name: "GROUND ZERO", logo: "/images/community-partners/groundzerocommunitie_logo.jpeg" },
    { name: "LINKEDINSPIRE", logo: "/images/community-partners/1757608545924.jpeg" },
    { name: "SCCSE", logo: "/images/community-partners/so_called_cs_engineers_logo.jpeg" }
  ],
  Media: ["SHOOTGRAM"]
};

const DEFAULT_INSTITUTION_LOGOS = [
  { name: "IIT Hyderabad", src: "/images/Featured Institutions/iit h.webp" },
  { name: "IIT Kharagpur", src: "/images/Featured Institutions/iit k.webp" },
  { name: "IIT Bombay", src: "/images/Featured Institutions/iit-bombay.webp" },
  { name: "IIT Delhi", src: "/images/Featured Institutions/iit-delhi.webp" },
  { name: "IIT Madras", src: "/images/Featured Institutions/iitm.webp" },
  { name: "IIM Kozhikode", src: "/images/Featured Institutions/iim k.webp" },
  { name: "BITS Pilani", src: "/images/Featured Institutions/bits.webp" },
  { name: "SRM University", src: "/images/Featured Institutions/srm.webp" },
  { name: "CBIT", src: "/images/Featured Institutions/cbit.webp" },
  { name: "CMR", src: "/images/Featured Institutions/cmr.webp" },
  { name: "GRIET", src: "/images/Featured Institutions/griet.webp" },
  { name: "Malla Reddy University", src: "/images/Featured Institutions/mru.webp" },
  { name: "Vishnu Institute", src: "/images/Featured Institutions/vishnu.webp" },
  { name: "VJIM", src: "/images/Featured Institutions/vjim.webp" },
  { name: "Woxen University", src: "/images/Featured Institutions/woxen.webp" },
  { name: "Anurag University", src: "/images/Featured Institutions/anuraguni.webp" },
];

const DEFAULT_PROFESSIONAL_LOGOS = [
  { name: "IBM", src: "/images/Trusted by People From/ibm.webp" },
  { name: "Infosys", src: "/images/Trusted by People From/infosys.webp" },
  { name: "TCS", src: "/images/Trusted by People From/tcs.webp" },
  { name: "Optum", src: "/images/Trusted by People From/optum.webp" },
  { name: "Stanford", src: "/images/Trusted by People From/stanford.webp" },
  { name: "Wharton", src: "/images/Trusted by People From/wharton.webp" },
  { name: "IIM Bangalore", src: "/images/Trusted by People From/iim b.webp" },
  { name: "ISB", src: "/images/Trusted by People From/isb.webp" },
  { name: "LIC", src: "/images/Trusted by People From/lic.webp" },
  { name: "Angel One", src: "/images/Trusted by People From/angel one.webp" },
  { name: "Isha Foundation", src: "/images/Trusted by People From/isha.webp" },
];

const WEBSITE_SETTING_KEYS = [
  "hackathon_name", "college_name", "event_dates", "hero_description", "hero_eyebrow",
  "hero_headline", "hero_cta_label", "poster_description", "venue",
  "team_size", "registration_fee", "capacity_label", "countdown_title",
  "countdown_description", "countdown_target", "venue_label", "dates_label",
  "team_size_label", "registration_fee_label", "per_team_label",
  "timer_label", "timer_status", "timer_running_status", "selection_window_label",
  "problem_board_eyebrow", "problem_board_heading", "problem_board_description",
  "selection_steps_eyebrow", "selection_steps_heading", "selection_step_1_title",
  "selection_step_1_description", "selection_step_2_title", "selection_step_2_description",
  "selection_step_3_title", "selection_step_3_description", "sponsors_heading",
  "sponsors_description", "sponsor_groups", "featured_institutions_eyebrow",
  "featured_institutions_title", "institution_logos", "professional_alumni_eyebrow",
  "professional_alumni_title", "professional_logos", "organised_by", "studlyf_name",
  "brand_separator", "whatsapp_url", "linkedin_url", "instagram_url",
  "home_hero_visible", "home_event_details_visible", "home_countdown_visible",
  "home_problem_board_visible", "home_selection_steps_visible", "home_sponsors_visible",
  "home_institutions_visible", "home_professionals_visible", "home_footer_visible",
  "home_theme_accent", "home_theme_deep", "college_logo", "poster", "panel_image",
  "sponsors_image",
];

const DEFAULT_PROBLEM_CATALOG = [];

const imageUploadStorage = multer.diskStorage({
  destination: path.join(__dirname, "public", "uploads"),
  filename: (req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const fieldname = file.fieldname.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "image";
    callback(null, `${fieldname}-${Date.now()}${extension}`);
  },
});
const logoUpload = multer({
  storage: imageUploadStorage,
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    const allowedTypes = ["image/png", "image/jpeg", "image/webp"];
    if (!allowedTypes.includes(file.mimetype)) {
      return callback(new Error("Uploaded images must be PNG, JPG, JPEG, or WebP."));
    }
    return callback(null, true);
  },
});
const passLogoStorage = multer.diskStorage({
  destination: path.join(__dirname, "private", "pass-drafts"),
  filename: (req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    callback(null, `pass-logo-${crypto.randomBytes(16).toString("hex")}${extension}`);
  },
});
const passLogoUpload = multer({
  storage: passLogoStorage,
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const matchesPng = file.mimetype === "image/png" && extension === ".png";
    const matchesJpeg = file.mimetype === "image/jpeg" && [".jpg", ".jpeg"].includes(extension);
    if (!matchesPng && !matchesJpeg) {
      return callback(new Error("Pass logos must be PNG or JPG images."));
    }
    return callback(null, true);
  },
});

// pool already defined above

function normalizeProblem(problem) {
  const problemCode = cleanOptionalText(problem.problemCode);
  const description = String(problem.description || "").trim();
  const persona = cleanOptionalText(problem.persona);
  const problemStatement = cleanOptionalText(problem.problemStatement);
  const solutionIdea = cleanOptionalText(problem.solutionIdea);
  const whySelected = cleanOptionalText(problem.whySelected);
  const keyTechnologyList = splitMultilineList(problem.keyTechnologies);
  const primaryStatement = problemStatement || description;
  const capacity = getProblemCapacity(problem.teamLimit, problem.teamCount);

  return {
    ...problem,
    problemCode,
    description,
    persona,
    problemStatement: primaryStatement,
    solutionIdea,
    whySelected,
    keyTechnologyList,
    hasOverview: Boolean(problemStatement && problemStatement !== description),
    ...capacity,
    searchText: `${problemCode || ""} ${problem.title} ${description} ${problem.domain} ${persona || ""} ${primaryStatement} ${solutionIdea || ""} ${whySelected || ""} ${keyTechnologyList.join(" ")}`
      .toLowerCase()
      .trim(),
  };
}

function groupProblemsByDomain(problems) {
  return problems.reduce((groups, problem) => {
    if (!groups[problem.domain]) {
      groups[problem.domain] = [];
    }
    groups[problem.domain].push(problem);
    return groups;
  }, {});
}

function setFlash(req, type, message) {
  req.session.flash = { type, message };
}

function consumeFlash(req) {
  const flash = req.session.flash || null;
  delete req.session.flash;
  return flash;
}

function requireAdmin(req, res, next) {
  if (!hasAdminSession(req.session)) {
    setFlash(req, "error", "Please sign in as admin to continue.");
    return res.redirect("/admin/login");
  }

  return next();
}

function requireParticipant(req, res, next) {
  if (!req.session.participant) {
    setFlash(req, "error", "Please sign up or log in as a participant first.");
    return res.redirect("/");
  }

  return next();
}

function validMobileNumber(number) {
  return /^[6-9]\d{9}$/.test(String(number || "").trim());
}

function validPassword(password) {
  return String(password || "").trim().length >= 6;
}

function validHexColor(value, fallback) {
  const color = String(value || "").trim();
  return /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
}

function validEmailAddress(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || "").trim());
}

function getPassTemplateSettings(settings, version = "active") {
  const timeZone = settings[`pass_timezone_${version}`] || EVENT_TIME_ZONE;
  const eventDate = String(settings[`pass_event_date_${version}`] || "").trim();
  const eventTime = String(settings[`pass_event_time_${version}`] || "").trim();
  return {
    eventName:
      String(settings[`pass_event_name_${version}`] || "").trim()
      || settings[`hackathon_name_${version}`]
      || settings.hackathon_name_active
      || "",
    eventDate: eventDate || settings[`event_dates_${version}`] || "",
    eventTime,
    eventVenue:
      String(settings[`pass_event_venue_${version}`] || "").trim()
      || settings[`venue_${version}`]
      || settings.venue_active
      || "",
    timezone: timeZone,
    organizerName:
      String(settings[`college_name_${version}`] || "").trim()
      || settings.college_name_active
      || "Event organiser",
    partnerName:
      String(settings[`studlyf_name_${version}`] || "").trim()
      || settings.studlyf_name_active
      || "Studlyf",
    entryInstructions:
      String(settings[`pass_entry_instructions_${version}`] || "").trim()
      || settings.pass_subtitle_active
      || "Show this pass at the event entrance.",
    title: settings[`pass_title_${version}`] || "PARTICIPANT PASS",
    subtitle: settings[`pass_subtitle_${version}`] || "Present this pass at event check-in.",
    accentColor: validHexColor(settings[`pass_accent_color_${version}`], "#e32879"),
    backgroundColor: validHexColor(settings[`pass_background_color_${version}`], "#fce8f3"),
    logo:
      settings[`pass_logo_${version}`]
      || settings[`pass_artwork_${version}`]
      || settings[`college_logo_${version}`]
      || "",
  };
}

function getParticipantPassMessage(state, pass) {
  if (state === "revoked") {
    return "This pass has been revoked. Contact the event organisers if you think this is an error.";
  }
  if (state === "checked_in") {
    return `Checked in${pass.checkedInAt ? ` at ${new Date(pass.checkedInAt).toLocaleString("en-IN", { timeZone: EVENT_TIME_ZONE })}` : ""}. Keep this page for your records.`;
  }
  if (state === "active") {
    return "Your participant pass is ready to download. Keep the QR code available at event entry.";
  }
  if (state === "no_selection") {
    return "Select a problem statement to receive your participant pass.";
  }
  return "Your problem selection is saved. The pass is being prepared; please try again shortly.";
}

function resolvePassLogoPath(logo) {
  const source = String(logo || "").split("?")[0];
  if (source.startsWith("/pass-drafts/")) {
    const privateRoot = path.resolve(__dirname, "private", "pass-drafts");
    const resolvedPath = path.resolve(privateRoot, source.slice("/pass-drafts/".length));
    if (!resolvedPath.startsWith(`${privateRoot}${path.sep}`)) {
      throw new Error("The configured pass logo path is invalid.");
    }
    return resolvedPath;
  }
  if (!source.startsWith("/uploads/") && !source.startsWith("/images/")) {
    return null;
  }
  const publicRoot = path.resolve(__dirname, "public");
  const resolvedPath = path.resolve(publicRoot, source.slice(1));
  if (!resolvedPath.startsWith(`${publicRoot}${path.sep}`)) {
    throw new Error("The configured pass logo path is invalid.");
  }
  return resolvedPath;
}

function getPassCheckInUrl(req, token) {
  let baseUrl = PUBLIC_BASE_URL;
  if (!baseUrl && isProduction) {
    throw new Error("Set PUBLIC_BASE_URL to the deployed HTTPS origin to generate pass QR codes.");
  }
  if (!baseUrl) {
    baseUrl = `${req.protocol}://${req.get("host")}`;
  }
  const parsedUrl = new URL(baseUrl);
  if (!["http:", "https:"].includes(parsedUrl.protocol) || (isProduction && parsedUrl.protocol !== "https:")) {
    throw new Error("PUBLIC_BASE_URL must use HTTPS in production.");
  }
  return new URL(`/admin/passes/check-in/${encodeURIComponent(token)}`, parsedUrl.origin).toString();
}

async function writePassAudit(connection, adminId, action, participantId, details = {}) {
  await connection.query(
    `INSERT INTO admin_audit_log (admin_id, action, participant_id, details)
    VALUES (?, ?, ?, ?)`,
    [adminId, action, participantId || null, JSON.stringify(details)]
  );
}

function cleanOptionalText(value) {
  const normalized = String(value || "").trim();
  return normalized ? normalized : null;
}

function splitMultilineList(value) {
  return String(value || "")
    .split(/\r?\n/)
    .map((item) => item.trim().replace(/^[•*-]\s*/, ""))
    .filter(Boolean);
}

function escapeCsvValue(value) {
  const stringValue = String(value ?? "");
  if (/[",\n]/.test(stringValue)) {
    return `"${stringValue.replace(/"/g, '""')}"`;
  }
  return stringValue;
}

function formatSelectionTimestamp(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function parseSponsorGroups(value, legacyValue = "[]") {
  try {
    const groups = JSON.parse(value || "[]");
    if (Array.isArray(groups)) {
      return groups
        .filter((group) => group && typeof group.title === "string" && Array.isArray(group.logos))
        .map((group) => ({
          title: group.title,
          logos: group.logos.filter((logo) => logo && typeof logo.src === "string" && logo.src.startsWith("/")),
        }));
    }
  } catch {
    // Fall through to the legacy flat-logo format.
  }
  try {
    const logos = JSON.parse(legacyValue || "[]");
    return Array.isArray(logos) && logos.length > 0 ? [{ title: "Sponsors & Partners", logos }] : [];
  } catch {
    return [];
  }
}

function parseHomepageLogos(value, fallback = []) {
  try {
    const logos = JSON.parse(value || "null");
    if (Array.isArray(logos)) {
      return logos
        .filter((logo) =>
          logo &&
          typeof logo.name === "string" &&
          typeof logo.src === "string" &&
          (/^\/images\//.test(logo.src) || /^\/uploads\/[\w.-]+$/.test(logo.src))
        )
        .map((logo) => ({
          name: logo.name.trim().slice(0, 100),
          src: logo.src,
        }));
    }
  } catch {
    // Use the built-in logos when a stored list cannot be parsed.
  }
  return fallback;
}

async function fetchAllSelections() {
  const [rows] = await pool.query(
    `SELECT
      ps.id,
      ps.participant_id AS participantId,
      ps.team_name AS teamName,
      COALESCE(NULLIF(ps.email_address, ''), ps.team_leader_name) AS emailAddress,
      ps.mobile_number AS mobileNumber,
      ps.created_at AS createdAt,
      p.id AS problemId,
      p.problem_code AS problemCode,
      p.title AS problemTitle,
      p.domain AS problemDomain
    FROM problem_selections ps
    INNER JOIN problems p ON p.id = ps.problem_id
    ORDER BY ps.created_at DESC`
  );

  return rows.map((row) => ({
    ...row,
    createdAtFormatted: formatSelectionTimestamp(row.createdAt),
  }));
}

async function ensureSettingsTable() {
  const defaultSettings = [
    { key: "whatsapp_url", value: "" },
    { key: "linkedin_url", value: "" },
    { key: "instagram_url", value: "" },
    { key: "whatsapp_url_active", value: "" },
    { key: "whatsapp_url_draft", value: "" },
    { key: "linkedin_url_active", value: "" },
    { key: "linkedin_url_draft", value: "" },
    { key: "instagram_url_active", value: "" },
    { key: "instagram_url_draft", value: "" },
    { key: "hero_headline_active", value: "Build the next Hyderabad." },
    { key: "hero_headline_draft", value: "Build the next Hyderabad." },
    { key: "hero_cta_label_active", value: "Explore problem statements" },
    { key: "hero_cta_label_draft", value: "Explore problem statements" },
    { key: "poster_description_active", value: "Official event poster" },
    { key: "poster_description_draft", value: "Official event poster" },
    { key: "registration_note_active", value: "" },
    { key: "registration_note_draft", value: "" },
    { key: "problem_board_eyebrow_active", value: "Find your challenge" },
    { key: "problem_board_eyebrow_draft", value: "Find your challenge" },
    { key: "problem_board_heading_active", value: "Big ideas start with a real problem." },
    { key: "problem_board_heading_draft", value: "Big ideas start with a real problem." },
    { key: "problem_board_description_active", value: "Explore the domains. Find the right fit for your team." },
    { key: "problem_board_description_draft", value: "Explore the domains. Find the right fit for your team." },
    { key: "selection_steps_eyebrow_active", value: "From idea to impact" },
    { key: "selection_steps_eyebrow_draft", value: "From idea to impact" },
    { key: "selection_steps_heading_active", value: "Your next move, made simple." },
    { key: "selection_steps_heading_draft", value: "Your next move, made simple." },
    { key: "selection_step_1_title_active", value: "Bring your team" },
    { key: "selection_step_1_title_draft", value: "Bring your team" },
    { key: "selection_step_1_description_active", value: "Form a team of 3–4 members and sign up to access problem selection." },
    { key: "selection_step_1_description_draft", value: "Form a team of 3–4 members and sign up to access problem selection." },
    { key: "selection_step_2_title_active", value: "Choose your challenge" },
    { key: "selection_step_2_title_draft", value: "Choose your challenge" },
    { key: "selection_step_2_description_active", value: "Explore the domains and choose the problem that fits your team. Any capacity limit is shown on each statement." },
    { key: "selection_step_2_description_draft", value: "Explore the domains and choose the problem that fits your team. Any capacity limit is shown on each statement." },
    { key: "selection_step_3_title_active", value: "Download your participant pass" },
    { key: "selection_step_3_title_draft", value: "Download your participant pass" },
    { key: "selection_step_3_description_active", value: "After your team selects a problem statement, your participant pass is ready to download." },
    { key: "selection_step_3_description_draft", value: "After your team selects a problem statement, your participant pass is ready to download." },
    { key: "featured_institutions_eyebrow_active", value: "Featured institutions" },
    { key: "featured_institutions_eyebrow_draft", value: "Featured institutions" },
    { key: "featured_institutions_title_active", value: "Participants from top universities across India" },
    { key: "featured_institutions_title_draft", value: "Participants from top universities across India" },
    { key: "institution_logos_active", value: JSON.stringify(DEFAULT_INSTITUTION_LOGOS) },
    { key: "institution_logos_draft", value: JSON.stringify(DEFAULT_INSTITUTION_LOGOS) },
    { key: "professional_alumni_eyebrow_active", value: "Trusted by people from" },
    { key: "professional_alumni_eyebrow_draft", value: "Trusted by people from" },
    { key: "professional_alumni_title_active", value: "Professionals & alumni from leading organisations" },
    { key: "professional_alumni_title_draft", value: "Professionals & alumni from leading organisations" },
    { key: "professional_logos_active", value: JSON.stringify(DEFAULT_PROFESSIONAL_LOGOS) },
    { key: "professional_logos_draft", value: JSON.stringify(DEFAULT_PROFESSIONAL_LOGOS) },
    { key: "home_hero_visible_active", value: "true" },
    { key: "home_hero_visible_draft", value: "true" },
    { key: "home_event_details_visible_active", value: "true" },
    { key: "home_event_details_visible_draft", value: "true" },
    { key: "home_countdown_visible_active", value: "true" },
    { key: "home_countdown_visible_draft", value: "true" },
    { key: "home_problem_board_visible_active", value: "true" },
    { key: "home_problem_board_visible_draft", value: "true" },
    { key: "home_selection_steps_visible_active", value: "true" },
    { key: "home_selection_steps_visible_draft", value: "true" },
    { key: "home_sponsors_visible_active", value: "true" },
    { key: "home_sponsors_visible_draft", value: "true" },
    { key: "home_institutions_visible_active", value: "true" },
    { key: "home_institutions_visible_draft", value: "true" },
    { key: "home_professionals_visible_active", value: "true" },
    { key: "home_professionals_visible_draft", value: "true" },
    { key: "home_footer_visible_active", value: "true" },
    { key: "home_footer_visible_draft", value: "true" },
    { key: "home_theme_accent_active", value: "#e32879" },
    { key: "home_theme_accent_draft", value: "#e32879" },
    { key: "home_theme_deep_active", value: "#2a1758" },
    { key: "home_theme_deep_draft", value: "#2a1758" },
    { key: "hackathon_name_active", value: "Venture Capital Hackathon" },
    { key: "hackathon_name_draft", value: "Venture Capital Hackathon" },
    { key: "college_name_active", value: "Malla Reddy University" },
    { key: "college_name_draft", value: "Malla Reddy University" },
    { key: "department_active", value: "CSE Department" },
    { key: "department_draft", value: "CSE Department" },
    { key: "event_dates_active", value: "24–25 July 2026" },
    { key: "event_dates_draft", value: "24–25 July 2026" },
    { key: "hero_description_active", value: "Build Ideas. Attract Capital. Create the Next Big Thing." },
    { key: "hero_description_draft", value: "Build Ideas. Attract Capital. Create the Next Big Thing." },
    { key: "venue_active", value: "Malla Reddy University" },
    { key: "venue_draft", value: "Malla Reddy University" },
    { key: "team_size_active", value: "3–4 Members" },
    { key: "team_size_draft", value: "3–4 Members" },
    { key: "registration_fee_active", value: "₹150 / Person" },
    { key: "registration_fee_draft", value: "₹150 / Person" },
    { key: "registration_open", value: "true" },
    { key: "hero_eyebrow_active", value: "Innovate • Pitch • Invest • Impact" },
    { key: "hero_eyebrow_draft", value: "Innovate • Pitch • Invest • Impact" },
    { key: "capacity_label_active", value: "Problem statement selection is open" },
    { key: "capacity_label_draft", value: "Problem statement selection is open" },
    { key: "countdown_title_active", value: "Countdown to launch day" },
    { key: "countdown_title_draft", value: "Countdown to launch day" },
    { key: "countdown_description_active", value: "Live timer for the final round." },
    { key: "countdown_description_draft", value: "Live timer for the final round." },
    { key: "countdown_target_active", value: "2026-11-29T09:00:00+05:30" },
    { key: "countdown_target_draft", value: "2026-11-29T09:00:00+05:30" },
    { key: "venue_label_active", value: "Venue" },
    { key: "venue_label_draft", value: "Venue" },
    { key: "dates_label_active", value: "Dates" },
    { key: "dates_label_draft", value: "Dates" },
    { key: "team_size_label_active", value: "Team Size" },
    { key: "team_size_label_draft", value: "Team Size" },
    { key: "registration_fee_label_active", value: "Registration Fee" },
    { key: "registration_fee_label_draft", value: "Registration Fee" },
    { key: "per_team_label_active", value: "Per team" },
    { key: "per_team_label_draft", value: "Per team" },
    { key: "limited_label_active", value: "" },
    { key: "limited_label_draft", value: "" },
    { key: "timer_label_active", value: "Hackathon Day Timer" },
    { key: "timer_label_draft", value: "Hackathon Day Timer" },
    { key: "timer_status_active", value: "Hackathon day is here. Best of luck to all participants." },
    { key: "timer_status_draft", value: "Hackathon day is here. Best of luck to all participants." },
    { key: "timer_running_status_active", value: "Timer running for the Venture Capital Hackathon final round on 24 July 2026." },
    { key: "timer_running_status_draft", value: "Timer running for the Venture Capital Hackathon final round on 24 July 2026." },
    { key: "selection_window_label_active", value: "Selection Window" },
    { key: "selection_window_label_draft", value: "Selection Window" },
    { key: "sponsors_heading_active", value: "Backing the hackathon" },
    { key: "sponsors_heading_draft", value: "Backing the hackathon" },
    { key: "sponsors_description_active", value: "Our hackathon partners helping power the final round experience." },
    { key: "sponsors_description_draft", value: "Our hackathon partners helping power the final round experience." },
    { key: "organised_by_active", value: "Organised by" },
    { key: "organised_by_draft", value: "Organised by" },
    { key: "studlyf_name_active", value: "Studlyf" },
    { key: "studlyf_name_draft", value: "Studlyf" },
    { key: "brand_separator_active", value: "×" },
    { key: "brand_separator_draft", value: "×" },
    { key: "pass_title_active", value: "PARTICIPANT PASS" },
    { key: "pass_title_draft", value: "PARTICIPANT PASS" },
    { key: "pass_subtitle_active", value: "Present this pass at event check-in." },
    { key: "pass_subtitle_draft", value: "Present this pass at event check-in." },
    { key: "pass_accent_color_active", value: "#e32879" },
    { key: "pass_accent_color_draft", value: "#e32879" },
    { key: "pass_background_color_active", value: "#fce8f3" },
    { key: "pass_background_color_draft", value: "#fce8f3" },
    { key: "pass_artwork_active", value: "" },
    { key: "pass_artwork_draft", value: "" },
    { key: "pass_event_name_active", value: "" },
    { key: "pass_event_name_draft", value: "" },
    { key: "pass_event_date_active", value: "" },
    { key: "pass_event_date_draft", value: "" },
    { key: "pass_event_time_active", value: "" },
    { key: "pass_event_time_draft", value: "" },
    { key: "pass_event_venue_active", value: "" },
    { key: "pass_event_venue_draft", value: "" },
    { key: "pass_timezone_active", value: EVENT_TIME_ZONE },
    { key: "pass_timezone_draft", value: EVENT_TIME_ZONE },
    { key: "pass_entry_instructions_active", value: "Show this pass at the event entrance." },
    { key: "pass_entry_instructions_draft", value: "Show this pass at the event entrance." },
    { key: "pass_logo_active", value: "" },
    { key: "pass_logo_draft", value: "" },
    { key: "college_logo_active", value: "/images/Malla_reddy_University_logo.png" },
    { key: "college_logo_draft", value: "/images/Malla_reddy_University_logo.png" },
    { key: "poster_active", value: "/images/ai-hackathon-poster.jpeg" },
    { key: "poster_draft", value: "/images/ai-hackathon-poster.jpeg" },
    { key: "panel_image_active", value: "/images/panel-members.png" },
    { key: "panel_image_draft", value: "/images/panel-members.png" },
    { key: "sponsors_image_active", value: "/images/sponsors.png" },
    { key: "sponsors_image_draft", value: "/images/sponsors.png" },
    { key: "sponsor_logos_active", value: "[]" },
    { key: "sponsor_logos_draft", value: "[]" },
    { key: "sponsor_groups_active", value: "[]" },
    { key: "sponsor_groups_draft", value: "[]" },
  ];
  for (const { key, value } of defaultSettings) {
    try {
      await pool.query("INSERT INTO settings (setting_key, setting_value) VALUES (?, ?) ON CONFLICT (setting_key) DO NOTHING", [key, value]);
      await pool.query("UPDATE settings SET setting_value = ? WHERE setting_key = ? AND (setting_value = '' OR setting_value IS NULL OR setting_value = '#')", [value, key]);
    } catch (error) {
      console.warn("Failed to insert setting", key, error.message);
    }
  }
  await pool.query(
    "UPDATE settings SET setting_value = ? WHERE setting_key = 'pass_title_draft' AND setting_value = ?",
    ["PARTICIPANT PASS", "TEAM ENTRY PASS"]
  );
  await pool.query(
    `UPDATE settings SET setting_value = ?
     WHERE setting_key IN ('selection_step_2_description_active', 'selection_step_2_description_draft')
       AND setting_value = ?`,
    [
      "Explore the domains and choose the problem that fits your team. Any capacity limit is shown on each statement.",
      "Explore the domains and select a problem. Each statement has room for 8 teams.",
    ]
  );
  await pool.query(
    `UPDATE settings SET setting_value = ?
     WHERE setting_key IN ('selection_step_3_description_active', 'selection_step_3_description_draft')
       AND setting_value IN (?, ?)`,
    [
      "After your team selects a problem statement, your participant pass is ready to download.",
      "Selected teams will receive next-step instructions from the organisers.",
      "The top 20 teams advance to the finale. Pay only if shortlisted.",
    ]
  );
  await pool.query(
    `UPDATE settings SET setting_value = ?
     WHERE setting_key IN ('selection_step_3_title_active', 'selection_step_3_title_draft')
       AND setting_value IN (?, ?)`,
    ["Download your participant pass", "Wait for shortlist results", "Make the shortlist"]
  );
  await pool.query(
    `UPDATE settings SET setting_value = ?
     WHERE setting_key IN ('registration_note_active', 'registration_note_draft')
       AND setting_value = ?`,
    ["", "Pay only if shortlisted"]
  );
  await pool.query(
    `UPDATE settings SET setting_value = ?
     WHERE setting_key IN ('registration_fee_active', 'registration_fee_draft')
       AND setting_value IN (?, ?)`,
    ["₹150 / Person", "₹150 / Person, only if shortlisted", "₹150 / Person only if shortlisted"]
  );
  await pool.query(
    `UPDATE settings SET setting_value = ?
     WHERE setting_key IN ('capacity_label_active', 'capacity_label_draft')
       AND setting_value IN (?, ?)`,
    ["Problem statement selection is open", "TOP 20 TEAMS SHORTLISTED FOR THE FINALE", "TOP 20 TEAMS ADVANCE TO THE FINALE"]
  );
  await pool.query(
    `UPDATE settings SET setting_value = ?
     WHERE setting_key IN ('limited_label_active', 'limited_label_draft')
       AND setting_value = ?`,
    ["", "Top 20 teams shortlisted for the finale"]
  );
  await pool.query(
    `UPDATE settings SET setting_value = ?
     WHERE setting_key IN ('selection_step_3_title_active', 'selection_step_3_title_draft')
       AND setting_value ILIKE '%shortlist%'`,
    ["Download your participant pass"]
  );
  await pool.query(
    `UPDATE settings SET setting_value = ?
     WHERE setting_key IN ('selection_step_3_description_active', 'selection_step_3_description_draft')
       AND (
         setting_value ILIKE '%shortlist%'
         OR setting_value ILIKE '%payment%'
         OR setting_value ILIKE '%pay only%'
         OR setting_value ILIKE '%fee%'
       )`,
    ["After your team selects a problem statement, your participant pass is ready to download."]
  );
  await pool.query(
    `UPDATE settings SET setting_value = ?
     WHERE setting_key IN ('capacity_label_active', 'capacity_label_draft')
       AND (
         setting_value ILIKE '%shortlist%'
         OR setting_value ILIKE '%finale%'
         OR setting_value ILIKE '%advance%'
       )`,
    ["Problem statement selection is open"]
  );
  for (const socialLink of ["whatsapp_url", "linkedin_url", "instagram_url"]) {
    for (const version of ["active", "draft"]) {
      await pool.query(
        `UPDATE settings SET setting_value = (SELECT setting_value FROM settings WHERE setting_key = ?)
         WHERE setting_key = ? AND setting_value = ''
           AND EXISTS (SELECT 1 FROM settings WHERE setting_key = ? AND setting_value <> '')`,
        [socialLink, `${socialLink}_${version}`, socialLink]
      );
    }
  }
  await pool.query("UPDATE settings SET setting_value = '' WHERE setting_key IN ('department_active', 'department_draft')");
}

async function fetchSettingsFrom(connection) {
  const [rows] = await connection.query("SELECT setting_key, setting_value FROM settings");
  return Object.fromEntries(rows.map((row) => [row.setting_key, row.setting_value]));
}

async function fetchSettings() {
  try {
    return await fetchSettingsFrom(pool);
  } catch (error) {
    return {};
  }
}

async function copyWebsiteSettings(sourceVersion, targetVersion) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (const setting of WEBSITE_SETTING_KEYS) {
      await connection.query(
        "UPDATE settings SET setting_value = (SELECT setting_value FROM settings WHERE setting_key = ?) WHERE setting_key = ?",
        [`${setting}_${sourceVersion}`, `${setting}_${targetVersion}`]
      );
    }
    await connection.commit();
    publishedUploadsCache.expiresAt = 0;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function initializeDatabase() {
  const schemaPath = path.join(__dirname, "db", "schema.sql");
  const schema = await fs.readFile(schemaPath, "utf8");
  const statements = schema
    .split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);

  for (const statement of statements) {
    await pool.query(statement);
  }
}

async function ensureProblemBriefColumns() {
  const problemColumns = [
    ["problem_code", "VARCHAR(20) NULL"],
    ["team_limit", "INTEGER NULL"],
    ["persona", "TEXT NULL"],
    ["problem_statement", "TEXT NULL"],
    ["solution_idea", "TEXT NULL"],
    ["why_selected", "TEXT NULL"],
    ["key_technologies", "TEXT NULL"],
  ];

  for (const [name, definition] of problemColumns) {
    try {
      await pool.query(`ALTER TABLE problems ADD COLUMN ${name} ${definition}`);
    } catch (error) {
      if (error.code !== "42701") {
        throw error;
      }
    }
  }
}

async function ensureParticipantSelectionSupport() {
  try {
    await pool.query(
      "ALTER TABLE problem_selections ADD COLUMN participant_id INT NULL"
    );
  } catch (error) {
    if (error.code !== "42701") {
      throw error;
    }
  }

  try {
    await pool.query(
      "ALTER TABLE problem_selections ADD CONSTRAINT fk_problem_selections_participant FOREIGN KEY (participant_id) REFERENCES participants(id) ON DELETE SET NULL"
    );
  } catch (error) {
    if (error.code !== "42P07" && error.code !== "42710") {
      throw error;
    }
  }

  try {
    await pool.query(
      "CREATE UNIQUE INDEX uq_problem_selections_participant ON problem_selections (participant_id)"
    );
  } catch (error) {
    if (error.code !== "42P07") {
      throw error;
    }
  }
}

async function ensureParticipantEmailColumns() {
  try {
    await pool.query(
      "ALTER TABLE participants ADD COLUMN email_address VARCHAR(255) NULL"
    );
  } catch (error) {
    if (error.code !== "42701") {
      throw error;
    }
  }

  try {
    await pool.query(
      "ALTER TABLE problem_selections ADD COLUMN email_address VARCHAR(255) NULL"
    );
  } catch (error) {
    if (error.code !== "42701") {
      throw error;
    }
  }

  await pool.query(
    `UPDATE participants
    SET email_address = team_leader_name
    WHERE (email_address IS NULL OR email_address = '')
      AND team_leader_name IS NOT NULL
      AND team_leader_name <> ''`
  );

  await pool.query(
    `UPDATE problem_selections
    SET email_address = team_leader_name
    WHERE (email_address IS NULL OR email_address = '')
      AND team_leader_name IS NOT NULL
      AND team_leader_name <> ''`
  );
}

async function ensureParticipantNameColumn() {
  try {
    await pool.query(
      "ALTER TABLE participants ADD COLUMN participant_name VARCHAR(255) NULL"
    );
  } catch (error) {
    if (error.code !== "42701") {
      throw error;
    }
  }

  await pool.query(
    `UPDATE participants
    SET participant_name = team_leader_name
    WHERE participant_name IS NULL
      AND team_leader_name IS NOT NULL
      AND team_leader_name <> ''
      AND (
        email_address IS NULL
        OR LOWER(TRIM(team_leader_name)) <> LOWER(TRIM(email_address))
      )`
  );
}

async function syncDefaultProblemCatalog() {
  for (const item of DEFAULT_PROBLEM_CATALOG) {
    const [byCode] = await pool.query(
      "SELECT id FROM problems WHERE problem_code = ? LIMIT 1",
      [item.problemCode]
    );

    if (byCode.length > 0) {
      continue;
    }

    const [byTitle] = await pool.query(
      "SELECT id FROM problems WHERE title = ? LIMIT 1",
      [item.title]
    );

    if (byTitle.length > 0) {
      await pool.query(
        `UPDATE problems
        SET
          problem_code = COALESCE(problem_code, ?),
          domain = COALESCE(NULLIF(domain, ''), ?),
          description = COALESCE(NULLIF(description, ''), ?),
          persona = COALESCE(NULLIF(persona, ''), ?),
          problem_statement = COALESCE(NULLIF(problem_statement, ''), ?),
          solution_idea = COALESCE(NULLIF(solution_idea, ''), ?),
          why_selected = COALESCE(NULLIF(why_selected, ''), ?),
          key_technologies = COALESCE(NULLIF(key_technologies, ''), ?)
        WHERE id = ?`,
        [
          item.problemCode,
          item.domain,
          item.description,
          item.persona || null,
          item.problemStatement,
          item.solutionIdea || null,
          item.whySelected || null,
          item.keyTechnologies || null,
          byTitle[0].id,
        ]
      );
      continue;
    }

    await pool.query(
      `INSERT INTO problems
        (
          problem_code,
          title,
          domain,
          description,
          persona,
          problem_statement,
          solution_idea,
          why_selected,
          key_technologies
        )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        item.problemCode,
        item.title,
        item.domain,
        item.description,
        item.persona || null,
        item.problemStatement,
        item.solutionIdea || null,
        item.whySelected || null,
        item.keyTechnologies || null,
      ]
    );
  }
}

async function ensureAdminAccount() {
  const username = (process.env.ADMIN_USERNAME || "admin").trim();
  const password = process.env.ADMIN_PASSWORD || "ChangeMe123!";

  const [admins] = await pool.query("SELECT id FROM admins LIMIT 1");
  if (admins.length > 0) {
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);
  await pool.query("INSERT INTO admins (username, password_hash) VALUES (?, ?)", [username, passwordHash]);
  console.log(`Bootstrapped admin account for username "${username}".`);
}

async function fetchParticipantSelection(participantId) {
  if (!participantId) {
    return null;
  }

  const [rows] = await pool.query(
    `SELECT
      ps.id,
      ps.created_at AS createdAt,
      p.id AS problemId,
      p.problem_code AS problemCode,
      p.title,
      p.domain,
      p.description,
      p.problem_statement AS problemStatement
    FROM problem_selections ps
    INNER JOIN problems p ON p.id = ps.problem_id
    WHERE ps.participant_id = ?
    LIMIT 1`,
    [participantId]
  );

  if (rows.length === 0) {
    return null;
  }

  return {
    ...rows[0],
    problemStatement: cleanOptionalText(rows[0].problemStatement) || rows[0].description,
    createdAtFormatted: formatSelectionTimestamp(rows[0].createdAt),
  };
}

async function fetchPublicData(participantId) {
  const [problemsRaw] = await pool.query(
    `SELECT
      p.id,
      p.problem_code AS problemCode,
      p.title,
      p.description,
      p.persona AS persona,
      p.problem_statement AS problemStatement,
      p.solution_idea AS solutionIdea,
      p.why_selected AS whySelected,
      p.key_technologies AS keyTechnologies,
      p.domain,
      p.team_limit AS teamLimit,
      p.created_at AS createdAt,
      COUNT(ps.id) AS teamCount
    FROM problems p
    LEFT JOIN problem_selections ps ON ps.problem_id = p.id
    WHERE p.is_active = 1
    GROUP BY
      p.id,
      p.title,
      p.description,
      p.problem_code,
      p.persona,
      p.problem_statement,
      p.solution_idea,
      p.why_selected,
      p.key_technologies,
      p.domain,
      p.team_limit,
      p.created_at
    ORDER BY p.domain ASC, p.problem_code ASC, p.created_at DESC`
  );

  const [statsRows] = await pool.query(
    `SELECT
      (SELECT COUNT(*) FROM problems WHERE is_active = 1) AS problemCount,
      (SELECT COUNT(*) FROM problem_selections) AS selectionCount`
  );

  const problems = problemsRaw.map(normalizeProblem);
  const domains = Array.from(new Set([...DEFAULT_DOMAINS, ...problems.map((problem) => problem.domain)])).sort();
  const participantSelection = await fetchParticipantSelection(participantId);
  const settings = await fetchSettings();
  return {
    problems,
    problemGroups: groupProblemsByDomain(problems),
    domains,
    participantSelection,
    settings,
    registrationOpen: isRegistrationOpen(settings.registration_open),
    homeThemeAccent: validHexColor(settings.home_theme_accent_active, "#e32879"),
    homeThemeDeep: validHexColor(settings.home_theme_deep_active, "#2a1758"),
    sponsorGroups: parseSponsorGroups(settings.sponsor_groups_active, settings.sponsor_logos_active),
    institutionLogos: parseHomepageLogos(
      settings.institution_logos_active,
      DEFAULT_INSTITUTION_LOGOS
    ),
    professionalLogos: parseHomepageLogos(
      settings.professional_logos_active,
      DEFAULT_PROFESSIONAL_LOGOS
    ),
    stats: {
      problemCount: Number(statsRows[0].problemCount || 0),
      selectionCount: Number(statsRows[0].selectionCount || 0),
    },
  };
}

async function fetchAdminData() {
  const [problemsRaw] = await pool.query(
    `SELECT
      p.id,
      p.problem_code AS problemCode,
      p.title,
      p.description,
      p.persona AS persona,
      p.problem_statement AS problemStatement,
      p.solution_idea AS solutionIdea,
      p.why_selected AS whySelected,
      p.key_technologies AS keyTechnologies,
      p.domain,
      p.is_active AS isActive,
      p.team_limit AS teamLimit,
      p.created_at AS createdAt,
      p.updated_at AS updatedAt,
      COUNT(ps.id) AS teamCount
    FROM problems p
    LEFT JOIN problem_selections ps ON ps.problem_id = p.id
    GROUP BY
      p.id,
      p.title,
      p.description,
      p.problem_code,
      p.persona,
      p.problem_statement,
      p.solution_idea,
      p.why_selected,
      p.key_technologies,
      p.domain,
      p.is_active,
      p.team_limit,
      p.created_at,
      p.updated_at
    ORDER BY p.problem_code ASC, p.created_at DESC`
  );

  const allSelections = await fetchAllSelections();

  const [domainSummary] = await pool.query(
    `SELECT
      p.domain,
      COUNT(ps.id) AS teamCount
    FROM problems p
    LEFT JOIN problem_selections ps ON ps.problem_id = p.id
    WHERE p.is_active = 1
    GROUP BY p.domain
    ORDER BY "teamCount" DESC, p.domain ASC`
  );

  const problems = problemsRaw.map(normalizeProblem);
  const activeProblems = problems.filter((problem) => Number(problem.isActive) === 1);
  const fullProblems = activeProblems.filter((problem) => problem.isFull);

  const settings = await fetchSettings();
  return {
    problems,
    allSelections,
    domainSummary,
    domains: Array.from(new Set([...DEFAULT_DOMAINS, ...problems.map((problem) => problem.domain)])).sort(),
    settings,
    registrationOpen: isRegistrationOpen(settings.registration_open),
    homeThemeAccent: validHexColor(settings.home_theme_accent_draft, "#e32879"),
    homeThemeDeep: validHexColor(settings.home_theme_deep_draft, "#2a1758"),
    passAccentColorDraft: validHexColor(settings.pass_accent_color_draft, "#e32879"),
    passBackgroundColorDraft: validHexColor(settings.pass_background_color_draft, "#fce8f3"),
    sponsorGroups: parseSponsorGroups(
      settings.sponsor_groups_draft || settings.sponsor_groups_active,
      settings.sponsor_logos_draft || settings.sponsor_logos_active
    ),
    institutionLogosDraft: parseHomepageLogos(
      settings.institution_logos_draft || settings.institution_logos_active,
      DEFAULT_INSTITUTION_LOGOS
    ),
    professionalLogosDraft: parseHomepageLogos(
      settings.professional_logos_draft || settings.professional_logos_active,
      DEFAULT_PROFESSIONAL_LOGOS
    ),
    stats: {
      totalProblems: problems.length,
      activeProblems: activeProblems.length,
      totalSelections: problems.reduce((sum, problem) => sum + problem.teamCount, 0),
      fullProblems: fullProblems.length,
    },
  };
}

async function fetchHackathonArchives() {
  const [rows] = await pool.query(
    `SELECT
      id,
      event_name AS eventName,
      archived_at AS archivedAt,
      participant_count AS participantCount,
      problem_count AS problemCount,
      selection_count AS selectionCount,
      pass_count AS passCount
    FROM hackathon_archives
    ORDER BY archived_at DESC`
  );
  return rows;
}

function mapPassRow(row) {
  if (!row) {
    return null;
  }
  const draftData = row.draftData || {};
  const publishedData = row.publishedData || null;
  return {
    participantId: Number(row.participantId),
    participantName: row.participantName || "",
    teamLeaderName: row.teamLeaderName || "",
    registrationTeamName: row.registrationTeamName || "",
    registrationEmail: row.registrationEmail || "",
    mobileNumber: row.mobileNumber || "",
    hasSelection: Boolean(row.selectionId),
    pass: row.passRecordId
      ? {
          participantId: Number(row.participantId),
          passId: row.passId,
          qrToken: row.qrToken,
          status: row.passStatus,
          checkedInAt: row.checkedInAt,
          draftData,
          publishedData,
          publishedVersion: Number(row.publishedVersion || 0),
        }
      : null,
  };
}

async function fetchPassRow(participantId, connection = pool) {
  const [rows] = await connection.query(
    `SELECT
      p.id AS participantId,
      p.participant_name AS participantName,
      p.team_leader_name AS teamLeaderName,
      p.team_name AS registrationTeamName,
      COALESCE(NULLIF(p.email_address, ''), p.team_leader_name) AS registrationEmail,
      p.mobile_number AS mobileNumber,
      ps.id AS selectionId,
      pp.id AS passRecordId,
      pp.pass_id AS passId,
      pp.qr_token AS qrToken,
      pp.status AS passStatus,
      pp.draft_data AS draftData,
      pp.published_data AS publishedData,
      pp.checked_in_at AS checkedInAt,
      pp.published_version AS publishedVersion
    FROM participants p
    LEFT JOIN problem_selections ps ON ps.participant_id = p.id
    LEFT JOIN participant_passes pp ON pp.participant_id = p.id
    WHERE p.id = ?
    LIMIT 1`,
    [participantId]
  );
  return mapPassRow(rows[0]);
}

async function fetchPassRows(connection = pool) {
  const [rows] = await connection.query(
    `SELECT
      p.id AS participantId,
      p.participant_name AS participantName,
      p.team_leader_name AS teamLeaderName,
      p.team_name AS registrationTeamName,
      COALESCE(NULLIF(p.email_address, ''), p.team_leader_name) AS registrationEmail,
      p.mobile_number AS mobileNumber,
      ps.id AS selectionId,
      pp.id AS passRecordId,
      pp.pass_id AS passId,
      pp.qr_token AS qrToken,
      pp.status AS passStatus,
      pp.draft_data AS draftData,
      pp.published_data AS publishedData,
      pp.checked_in_at AS checkedInAt,
      pp.published_version AS publishedVersion
    FROM participants p
    INNER JOIN problem_selections ps ON ps.participant_id = p.id
    LEFT JOIN participant_passes pp ON pp.participant_id = p.id
    ORDER BY p.created_at DESC, p.id DESC`
  );
  return rows.map(mapPassRow);
}

function getPassListRow(row) {
  const display = row.pass?.publishedData || row.pass?.draftData || {};
  return {
    ...row,
    displayName: display.participantName || row.participantName,
    displayTeamName: display.teamName || row.registrationTeamName,
    displayEmail: display.deliveryEmail || row.registrationEmail,
    filterStatus: getPassFilterStatus(row),
  };
}

function getPassDisplayData(row, settings, version = "draft") {
  const saved = version === "published" ? row.pass?.publishedData : row.pass?.draftData;
  const fallbackTemplate = getPassTemplateSettings(settings, "active");
  return {
    participantName: saved?.participantName || row.participantName || row.teamLeaderName || "",
    teamName: saved?.teamName || row.registrationTeamName || "",
    role: saved?.role || "Team Leader",
    deliveryEmail: saved?.deliveryEmail || row.registrationEmail || "",
    template: { ...fallbackTemplate, ...(saved?.template || {}) },
  };
}

function getInitialPublishedPassData(row, settings, version = "draft") {
  const passData = getPassDisplayData(row, settings, version);
  const template = {
    ...passData.template,
    eventName: passData.template.eventName || "Hackathon",
    eventDate: passData.template.eventDate || "To be announced",
    eventVenue: passData.template.eventVenue || "To be announced",
  };
  const publishedData = { ...passData, template };
  validatePublishablePass(publishedData, template);
  return publishedData;
}

function getPassLogoUrl(logo, audience) {
  if (!String(logo || "").startsWith("/pass-drafts/")) {
    return logo || "";
  }
  const filename = path.basename(logo);
  return audience === "admin"
    ? `/admin/pass-logo/${encodeURIComponent(filename)}`
    : `/participant/pass/logo/${encodeURIComponent(filename)}`;
}

async function withPassTransaction(work) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function publishPassForSelection(connection, participantId, settings, { reissueRevoked = false } = {}) {
  const row = await fetchPassRow(participantId, connection);
  if (!row?.hasSelection) {
    throw new Error("A participant must select a problem statement before receiving a pass.");
  }
  if (row.pass?.status === "revoked" && !reissueRevoked) {
    return null;
  }
  if (row.pass?.checkedInAt) {
    throw new Error("A checked-in pass cannot be reissued.");
  }
  if (row.pass?.status === "active" && row.pass.publishedData) {
    return row.pass;
  }

  const publishedData = getInitialPublishedPassData(
    row,
    settings,
    row.pass?.publishedData ? "published" : "draft"
  );
  const identity = row.pass && !(row.pass.status === "revoked" && reissueRevoked)
    ? { passId: row.pass.passId, qrToken: row.pass.qrToken }
    : createPassIdentity();
  const publishedVersion = Number(row.pass?.publishedVersion || 0) + 1;
  const serializedData = JSON.stringify(publishedData);

  if (row.pass) {
    await connection.query(
      `UPDATE participant_passes SET pass_id = ?, qr_token = ?, status = 'active',
        draft_data = ?, published_data = ?, published_version = ?,
        published_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE participant_id = ?`,
      [
        identity.passId,
        identity.qrToken,
        serializedData,
        serializedData,
        publishedVersion,
        participantId,
      ]
    );
  } else {
    await connection.query(
      `INSERT INTO participant_passes
        (participant_id, pass_id, qr_token, status, draft_data, published_data, published_version, published_at)
      VALUES (?, ?, ?, 'active', ?, ?, ?, CURRENT_TIMESTAMP)`,
      [participantId, identity.passId, identity.qrToken, serializedData, serializedData, publishedVersion]
    );
  }

  await writePassAudit(
    connection,
    null,
    row.pass ? "pass_reissued" : "pass_auto_issued",
    participantId,
    { passId: identity.passId, publishedVersion }
  );
  return {
    participantId,
    passId: identity.passId,
    qrToken: identity.qrToken,
    status: "active",
    draftData: publishedData,
    publishedData,
    publishedVersion,
    checkedInAt: null,
  };
}

async function ensurePassesForExistingSelections() {
  const settings = await fetchSettingsFrom(pool);
  const [participants] = await pool.query(
    `SELECT DISTINCT p.id AS participantId
    FROM participants p
    INNER JOIN problem_selections ps ON ps.participant_id = p.id
    LEFT JOIN participant_passes pp ON pp.participant_id = p.id
    WHERE pp.id IS NULL OR pp.status = 'draft' OR (pp.status = 'active' AND pp.published_data IS NULL)`
  );

  for (const { participantId } of participants) {
    try {
      await withPassTransaction(async (connection) => {
        await connection.query(
          "SELECT id FROM participants WHERE id = ? FOR UPDATE",
          [participantId]
        );
        await publishPassForSelection(connection, participantId, settings);
      });
    } catch (error) {
      console.error(`Could not prepare participant pass for participant ${participantId}:`, error);
    }
  }
}

function parseParticipantId(value) {
  const idText = String(value || "");
  if (!/^[1-9]\d*$/.test(idText)) {
    return null;
  }
  const id = Number(idText);
  return Number.isSafeInteger(id) ? id : null;
}

async function validatePassLogoFile(file) {
  if (!file) return;
  const handle = await fs.open(file.path, "r");
  const header = Buffer.alloc(8);
  let bytesRead;
  try {
    ({ bytesRead } = await handle.read(header, 0, header.length, 0));
  } finally {
    await handle.close();
  }
  const isPng = bytesRead >= 8 && header.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpeg = bytesRead >= 3 && header.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  const extension = path.extname(file.originalname).toLowerCase();
  const expectedType = extension === ".png" ? isPng : isJpeg;
  if (!expectedType) {
    await fs.unlink(file.path);
    throw new Error("The uploaded pass logo is not a valid PNG or JPG image.");
  }
}

async function createPassPdfForRequest(req, pass) {
  const template = pass.template;
  const qrPayload = getPassCheckInUrl(req, pass.qrToken);
  const logoPath = resolvePassLogoPath(template.logo);
  const logoExtension = logoPath ? path.extname(logoPath).toLowerCase() : "";
  const partnerLogoPath = path.join(__dirname, "public", "images", "studlyf-logo.jpeg");
  if (logoPath && [".png", ".jpg", ".jpeg"].includes(logoExtension)) {
    await fs.access(logoPath);
  }
  await fs.access(partnerLogoPath);
  return createParticipantPassPdf({
    pass: { ...pass, passId: pass.passId },
    template,
    qrPayload,
    logoPath: [".png", ".jpg", ".jpeg"].includes(logoExtension) ? logoPath : null,
    partnerLogoPath,
  });
}

async function fetchPassManagementData(query = {}) {
  const allPasses = (await fetchPassRows()).map(getPassListRow);
  const totals = {
    participants: allPasses.length,
    active: allPasses.filter(({ pass }) => pass?.status === "active").length,
    checkedIn: allPasses.filter(({ pass }) => Boolean(pass?.checkedInAt)).length,
    revoked: allPasses.filter(({ pass }) => pass?.status === "revoked").length,
  };
  const search = String(query.q || "").trim().slice(0, 120).toLowerCase();
  const statusOptions = new Set(["all", "not_issued", "draft", "active", "checked_in", "revoked"]);
  const requestedStatus = String(query.status || "all");
  const statusFilter = statusOptions.has(requestedStatus) ? requestedStatus : "all";
  const passes = allPasses.filter((row) => {
    const searchText = [
      row.displayName,
      row.participantName,
      row.displayTeamName,
      row.registrationTeamName,
      row.displayEmail,
      row.registrationEmail,
      row.pass?.passId,
    ].join(" ").toLowerCase();
    const matchesSearch = !search || searchText.includes(search);
    const matchesStatus = statusFilter === "all" || row.filterStatus === statusFilter;
    return matchesSearch && matchesStatus;
  });
  const requestedParticipantId = Number(query.participantId);
  const selected = passes.find((row) => row.participantId === requestedParticipantId) || passes[0] || null;
  return { passes, selected, totals, filters: { q: search, status: statusFilter } };
}

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.set("trust proxy", 1);

app.use(express.urlencoded({ extended: false }));
app.use(
  session({
    key: "hackathon.sid",
    secret: process.env.SESSION_SECRET || "replace-this-secret",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: isProduction,
      maxAge: 1000 * 60 * 60 * 8,
    },
  })
);

app.use("/uploads", async (req, res, next) => {
  try {
    const filename = path.basename(decodeURIComponent(req.path));
    if (!filename || filename === ".") {
      return res.sendStatus(404);
    }
    if (Date.now() >= publishedUploadsCache.expiresAt) {
      const [rows] = await pool.query(
        "SELECT setting_key, setting_value FROM settings WHERE setting_key LIKE '%_active' OR setting_key LIKE '%_draft'"
      );
      const paths = new Set();
      const draftPaths = new Set();
      for (const row of rows) {
        const matches = String(row.setting_value || "").match(/\/uploads\/[\w.-]+/g) || [];
        const target = String(row.setting_key).endsWith("_draft") ? draftPaths : paths;
        matches.forEach((value) => target.add(value));
      }
      publishedUploadsCache = { expiresAt: Date.now() + 5000, paths, draftPaths };
    }
    const imagePath = `/uploads/${filename}`;
    if (
      !publishedUploadsCache.paths.has(imagePath) &&
      !(req.session?.admin && publishedUploadsCache.draftPaths.has(imagePath))
    ) {
      return res.sendStatus(404);
    }
    return next();
  } catch (error) {
    return next(error);
  }
});
app.get("/vendor/jsqr.js", (req, res, next) => {
  res.sendFile(qrDecoderBundlePath, (error) => error && next(error));
});
app.use(express.static(path.join(__dirname, "public")));

app.use(async (req, res, next) => {
  const participantId = req.session.participant?.id;
  if (!participantId) {
    return next();
  }

  try {
    const [participants] = await pool.query(
      "SELECT id FROM participants WHERE id = ? LIMIT 1",
      [participantId]
    );
    if (participants.length > 0) {
      return next();
    }

    delete req.session.participant;
    setFlash(req, "success", "Your previous participant account was archived. Sign up again for this hackathon.");
    return req.session.save((error) => error ? next(error) : next());
  } catch (error) {
    return next(error);
  }
});

app.use((req, res, next) => {
  res.locals.flash = consumeFlash(req);
  res.locals.admin = req.session.admin || null;
  res.locals.participant = req.session.participant || null;
  res.locals.currentPath = req.path;
  res.locals.currentYear = new Date().getFullYear();
  res.locals.assetVersion = ASSET_VERSION;
  next();
});

app.get("/", async (req, res, next) => {
  try {
    const publicData = await fetchPublicData(req.session.participant?.id);
    const hackathonName = publicData.settings.hackathon_name_active || "Venture Capital Hackathon";
    const collegeName = publicData.settings.college_name_active || "Malla Reddy University";
    res.render("home", {
      title: `${hackathonName} — ${collegeName}`,
      partners: PARTNERS,
      ...publicData,
    });
  } catch (error) {
    next(error);
  }
});

app.post("/participant/signup", async (req, res, next) => {
  const participantName = String(req.body.participantName || "").trim().slice(0, 120);
  const teamName = String(req.body.teamName || "").trim();
  const emailAddress = String(req.body.emailAddress || "").trim().toLowerCase();
  const mobileNumber = String(req.body.mobileNumber || "").trim();
  const password = req.body.password || "";
  const confirmPassword = req.body.confirmPassword || "";

  if (!participantName || !teamName || !emailAddress || !mobileNumber || !password || !confirmPassword) {
    setFlash(req, "error", "Please complete all signup fields.");
    return res.redirect("/");
  }

  if (!validEmailAddress(emailAddress)) {
    setFlash(req, "error", "Please enter a valid email address.");
    return res.redirect("/");
  }

  if (!validMobileNumber(mobileNumber)) {
    setFlash(req, "error", "Please enter a valid 10-digit mobile number.");
    return res.redirect("/");
  }

  if (!validPassword(password)) {
    setFlash(req, "error", "Password must be at least 6 characters long.");
    return res.redirect("/");
  }

  if (password !== confirmPassword) {
    setFlash(req, "error", "Password and confirm password do not match.");
    return res.redirect("/");
  }

  let connection;
  let transactionStarted = false;
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    const [registrationRows] = await connection.query(
      "SELECT setting_value AS settingValue FROM settings WHERE setting_key = ? FOR SHARE",
      ["registration_open"]
    );
    if (!registrationRows.length) {
      throw new Error("Registration controls are unavailable. Please try again later.");
    }
    if (!isRegistrationOpen(registrationRows[0].settingValue)) {
      await connection.rollback();
      transactionStarted = false;
      setFlash(req, "error", "Registrations are closed. Please check back with the organizers.");
      return res.redirect("/");
    }

    const [result] = await connection.query(
      `INSERT INTO participants
        (team_name, team_leader_name, participant_name, email_address, mobile_number, password_hash)
      VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
      [teamName, participantName, participantName, emailAddress, mobileNumber, passwordHash]
    );
    await connection.commit();
    transactionStarted = false;

    req.session.participant = {
      id: result.insertId,
      participantName,
      teamName,
      emailAddress,
      mobileNumber,
    };

    setFlash(req, "success", `Welcome, ${teamName}. Your participant account is ready.`);
    return res.redirect("/");
  } catch (error) {
    if (transactionStarted) {
      await connection.rollback();
    }

    if (error.code === "23505") {
      setFlash(req, "error", "This mobile number is already registered. Please log in instead.");
      return res.redirect("/");
    }

    return next(error);
  } finally {
    connection?.release();
  }
});

app.post("/participant/login", async (req, res, next) => {
  const mobileNumber = String(req.body.mobileNumber || "").trim();
  const password = req.body.password || "";

  if (!mobileNumber || !password) {
    setFlash(req, "error", "Enter your mobile number and password.");
    return res.redirect("/");
  }

  try {
    const [participants] = await pool.query(
      `SELECT
        id,
        team_name AS teamName,
        participant_name AS participantName,
        COALESCE(NULLIF(email_address, ''), team_leader_name) AS emailAddress,
        mobile_number AS mobileNumber,
        password_hash AS passwordHash
      FROM participants
      WHERE mobile_number = ?
      LIMIT 1`,
      [mobileNumber]
    );

    if (participants.length === 0) {
      setFlash(req, "error", "Invalid participant login details.");
      return res.redirect("/");
    }

    const participant = participants[0];
    const passwordMatches = await bcrypt.compare(password, participant.passwordHash);

    if (!passwordMatches) {
      setFlash(req, "error", "Invalid participant login details.");
      return res.redirect("/");
    }

    req.session.participant = {
      id: participant.id,
      participantName: participant.participantName,
      teamName: participant.teamName,
      emailAddress: participant.emailAddress,
      mobileNumber: participant.mobileNumber,
    };

    setFlash(req, "success", `Welcome back, ${participant.teamName}.`);
    return res.redirect("/");
  } catch (error) {
    return next(error);
  }
});

app.post("/participant/logout", requireParticipant, (req, res, next) => {
  delete req.session.participant;
  setFlash(req, "success", "Participant account signed out.");
  return req.session.save((error) => {
    if (error) {
      return next(error);
    }

    return res.redirect("/");
  });
});

app.get("/participant/pass", requireParticipant, async (req, res, next) => {
  try {
    const row = await fetchPassRow(req.session.participant.id);
    if (!row) {
      delete req.session.participant;
      setFlash(req, "error", "Your participant account could not be found. Please sign in again.");
      return res.redirect("/");
    }

    const settings = await fetchSettings();
    const state = getParticipantPassState({ pass: row.pass, hasSelection: row.hasSelection });
    const hasPublishedPass = canViewParticipantPass({
      viewerParticipantId: req.session.participant.id,
      pass: row.pass,
      hasSelection: row.hasSelection,
    });
    const activeTemplate = getPassTemplateSettings(settings, "active");
    const passData = hasPublishedPass
      ? {
          ...row.pass.publishedData,
          template: { ...activeTemplate, ...(row.pass.publishedData.template || {}) },
        }
      : null;
    const template = passData?.template || activeTemplate;
    const qrPayload = hasPublishedPass ? getPassCheckInUrl(req, row.pass.qrToken) : null;
    const qrCodeDataUrl = qrPayload
      ? await QRCode.toDataURL(qrPayload, { errorCorrectionLevel: "H", margin: 2, width: 320 })
      : null;
    res.render("participant-pass", {
      title: "My Participant Pass",
      participant: passData
        ? {
            participantName: passData.participantName,
            teamName: passData.teamName,
            role: passData.role,
            deliveryEmail: passData.deliveryEmail,
          }
        : null,
      passData,
      passId: hasPublishedPass ? row.pass.passId : null,
      passVersion: hasPublishedPass ? row.pass.publishedVersion : null,
      participantId: row.participantId,
      state,
      stateMessage: getParticipantPassMessage(state, row.pass),
      qrCodeDataUrl,
      logoUrl: getPassLogoUrl(template.logo, "participant"),
      isAdminPreview: false,
      template,
      settings,
      assetVersion: ASSET_VERSION,
    });
  } catch (error) {
    next(error);
  }
});

app.get("/participant/pass.pdf", requireParticipant, async (req, res, next) => {
  try {
    const row = await fetchPassRow(req.session.participant.id);
    if (!row) {
      return res.status(404).render("error", {
        title: "Pass unavailable",
        message: "Your participant account could not be found.",
      });
    }

    if (!canViewParticipantPass({
      viewerParticipantId: req.session.participant.id,
      pass: row.pass,
      hasSelection: row.hasSelection,
    })) {
      return res.status(409).render("error", {
        title: "Pass unavailable",
        message: getParticipantPassMessage(
          getParticipantPassState({ pass: row.pass, hasSelection: row.hasSelection }),
          row.pass
        ),
      });
    }

    const settings = await fetchSettings();
    const template = {
      ...getPassTemplateSettings(settings, "active"),
      ...(row.pass.publishedData.template || {}),
    };
    const pdf = await createPassPdfForRequest(req, {
      ...row.pass.publishedData,
      passId: row.pass.passId,
      qrToken: row.pass.qrToken,
      checkedInAt: row.pass.checkedInAt,
      template,
    });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${row.pass.passId}.pdf"`);
    return res.send(pdf);
  } catch (error) {
    return next(error);
  }
});

app.post("/select", requireParticipant, async (req, res, next) => {
  const problemId = String(req.body.problemId || "").trim();
  const participantId = req.session.participant.id;

  if (!problemId) {
    setFlash(req, "error", "Please choose a problem statement first.");
    return res.redirect("/");
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [registrationRows] = await connection.query(
      "SELECT setting_value AS settingValue FROM settings WHERE setting_key = ? FOR SHARE",
      ["registration_open"]
    );
    if (!registrationRows.length) {
      throw new Error("Registration controls are unavailable. Please try again later.");
    }
    if (!isRegistrationOpen(registrationRows[0].settingValue)) {
      throw new Error("Registrations and problem statement selections are closed.");
    }

    const [participantRows] = await connection.query(
      `SELECT
        id,
        team_name AS teamName,
        COALESCE(NULLIF(email_address, ''), team_leader_name) AS emailAddress,
        mobile_number AS mobileNumber
      FROM participants
      WHERE id = ?
      FOR UPDATE`,
      [participantId]
    );

    if (participantRows.length === 0) {
      throw new Error("Your participant account could not be found. Please sign in again.");
    }

    const participant = participantRows[0];
    const [existingSelections] = await connection.query(
      "SELECT id FROM problem_selections WHERE participant_id = ? FOR UPDATE",
      [participantId]
    );

    if (existingSelections.length > 0) {
      throw new Error("You have already selected a problem statement. Editing is disabled after confirmation.");
    }

    const [problemRows] = await connection.query(
      "SELECT id, title, is_active AS isActive, team_limit AS teamLimit FROM problems WHERE id = ? FOR UPDATE",
      [problemId]
    );

    if (problemRows.length === 0 || Number(problemRows[0].isActive) !== 1) {
      throw new Error("This problem statement is no longer available.");
    }

    const [countRows] = await connection.query(
      "SELECT COUNT(*) AS total FROM problem_selections WHERE problem_id = ?",
      [problemId]
    );

    const currentSelections = Number(countRows[0].total || 0);
    if (getProblemCapacity(problemRows[0].teamLimit, currentSelections).isFull) {
      throw new Error("This problem statement is already full. Please choose another one.");
    }

    await connection.query(
      `INSERT INTO problem_selections
        (participant_id, problem_id, team_name, team_leader_name, email_address, mobile_number)
      VALUES (?, ?, ?, ?, ?, ?)`,
      [
        participant.id,
        problemId,
        participant.teamName.trim(),
        participant.emailAddress.trim(),
        participant.emailAddress.trim(),
        participant.mobileNumber.trim(),
      ]
    );

    const settings = await fetchSettingsFrom(connection);
    await publishPassForSelection(connection, participant.id, settings);
    await connection.commit();
    setFlash(
      req,
      "success",
      `Problem statement locked for team "${participant.teamName}". Your participant pass is ready to download.`
    );
    return res.redirect("/");
  } catch (error) {
    await connection.rollback();

    if (error.code === "23505") {
      setFlash(req, "error", "This participant account already has a saved selection.");
      return res.redirect("/");
    }

    setFlash(req, "error", error.message || "We could not save that team selection.");
    return res.redirect("/");
  } finally {
    connection.release();
  }
});

app.get("/admin/login", (req, res) => {
  if (req.session.admin) {
    return res.redirect("/admin");
  }

  return res.render("admin-login", {
    title: "Admin Login",
  });
});

app.post("/admin/login", async (req, res, next) => {
  const username = (req.body.username || "").trim();
  const password = req.body.password || "";

  if (!username || !password) {
    setFlash(req, "error", "Enter your admin username and password.");
    return res.redirect("/admin/login");
  }

  try {
    const [admins] = await pool.query(
      "SELECT id, username, password_hash AS passwordHash FROM admins WHERE username = ? LIMIT 1",
      [username]
    );

    if (admins.length === 0) {
      setFlash(req, "error", "Invalid admin credentials.");
      return res.redirect("/admin/login");
    }

    const admin = admins[0];
    const passwordMatches = await bcrypt.compare(password, admin.passwordHash);

    if (!passwordMatches) {
      setFlash(req, "error", "Invalid admin credentials.");
      return res.redirect("/admin/login");
    }

    req.session.admin = {
      id: admin.id,
      username: admin.username,
    };

    setFlash(req, "success", `Welcome back, ${admin.username}.`);
    return res.redirect("/admin");
  } catch (error) {
    return next(error);
  }
});

app.get("/admin/account", requireAdmin, async (req, res, next) => {
  try {
    const settings = await fetchSettings();
    const [admins] = await pool.query(
      "SELECT username FROM admins WHERE id = ? LIMIT 1",
      [req.session.admin.id]
    );
    if (!admins.length) {
      delete req.session.admin;
      setFlash(req, "error", "Admin account not found. Please sign in again.");
      return res.redirect("/admin/login");
    }

    req.session.adminAccountCsrf = crypto.randomBytes(32).toString("base64url");
    return res.render("admin-account", {
      title: "Admin Account",
      settings,
      currentUsername: admins[0].username,
      csrfToken: req.session.adminAccountCsrf,
    });
  } catch (error) {
    return next(error);
  }
});

app.post("/admin/account", requireAdmin, async (req, res, next) => {
  const expectedCsrf = req.session.adminAccountCsrf;
  const submittedCsrf = req.body.csrfToken;
  if (
    typeof expectedCsrf !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(expectedCsrf) ||
    typeof submittedCsrf !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(submittedCsrf) ||
    !crypto.timingSafeEqual(Buffer.from(expectedCsrf), Buffer.from(submittedCsrf))
  ) {
    setFlash(req, "error", "This form expired. Please try again.");
    return res.redirect("/admin/account");
  }
  delete req.session.adminAccountCsrf;

  const currentPassword = req.body.currentPassword;
  if (typeof currentPassword !== "string" || !currentPassword) {
    setFlash(req, "error", "Enter your current password.");
    return res.redirect("/admin/account");
  }

  let credentialChange;
  try {
    credentialChange = normalizeAdminCredentialChange({
      username: req.body.username,
      newPassword: req.body.newPassword,
      confirmPassword: req.body.confirmPassword,
    });
  } catch (error) {
    setFlash(req, "error", error.message);
    return res.redirect("/admin/account");
  }

  try {
    const [admins] = await pool.query(
      "SELECT id, password_hash AS passwordHash FROM admins WHERE id = ? LIMIT 1",
      [req.session.admin.id]
    );
    if (!admins.length) {
      delete req.session.admin;
      setFlash(req, "error", "Admin account not found. Please sign in again.");
      return res.redirect("/admin/login");
    }

    if (!(await bcrypt.compare(currentPassword, admins[0].passwordHash))) {
      setFlash(req, "error", "Current password is incorrect.");
      return res.redirect("/admin/account");
    }

    const passwordHash = await bcrypt.hash(credentialChange.newPassword, 12);
    await pool.query(
      "UPDATE admins SET username = ?, password_hash = ? WHERE id = ?",
      [credentialChange.username, passwordHash, req.session.admin.id]
    );

    return req.session.regenerate((error) => {
      if (error) {
        return next(error);
      }

      req.session.admin = {
        id: admins[0].id,
        username: credentialChange.username,
      };
      setFlash(req, "success", "Admin login details updated successfully.");
      return req.session.save((saveError) => {
        if (saveError) {
          return next(saveError);
        }
        return res.redirect("/admin/account");
      });
    });
  } catch (error) {
    if (error.code === "23505") {
      setFlash(req, "error", "That admin username is already in use.");
      return res.redirect("/admin/account");
    }
    return next(error);
  }
});

app.post("/admin/logout", requireAdmin, (req, res, next) => {
  req.session.destroy((error) => {
    if (error) {
      return next(error);
    }

    res.clearCookie("hackathon.sid");
    return res.redirect("/admin/login");
  });
});

app.get("/admin", requireAdmin, async (req, res, next) => {
  try {
    const adminData = await fetchAdminData();
    const passData = await fetchPassManagementData();
    const hackathonArchives = await fetchHackathonArchives();
    res.render("admin-dashboard", {
      title: "Admin Dashboard",
      ...adminData,
      passSummary: passData.totals,
      hackathonArchives,
      eventTimeZone: EVENT_TIME_ZONE,
    });
  } catch (error) {
    next(error);
  }
});

app.post("/admin/registration/toggle", requireAdmin, async (req, res, next) => {
  let connection;
  let transactionStarted = false;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    const [registrationRows] = await connection.query(
      "SELECT setting_value AS settingValue FROM settings WHERE setting_key = ? FOR UPDATE",
      ["registration_open"]
    );
    if (!registrationRows.length) {
      throw new Error("Registration controls are unavailable. Please try again later.");
    }

    const nextValue = getNextRegistrationSettingValue(registrationRows[0].settingValue);
    await connection.query(
      "UPDATE settings SET setting_value = ? WHERE setting_key = ?",
      [nextValue, "registration_open"]
    );
    await connection.commit();
    transactionStarted = false;

    setFlash(
      req,
      "success",
      isRegistrationOpen(nextValue)
        ? "New participant registrations and problem selection are open."
        : "New participant registrations and problem selection are closed."
    );
    return res.redirect("/admin");
  } catch (error) {
    if (transactionStarted) {
      await connection.rollback();
    }
    return next(error);
  } finally {
    connection?.release();
  }
});

app.post("/admin/hackathon/start-new", requireAdmin, async (req, res, next) => {
  try {
    validateStartNewHackathonConfirmation(req.body.confirmation);
  } catch (error) {
    setFlash(req, "error", error.message);
    return res.redirect("/admin#hackathon-lifecycle");
  }

  let connection;
  let transactionStarted = false;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;
    await connection.query(
      `LOCK TABLE
        problems,
        problem_selections,
        participants,
        participant_pass_eligibility,
        participant_passes,
        admin_audit_log,
        settings
      IN ACCESS EXCLUSIVE MODE`
    );

    const [settings] = await connection.query(
      "SELECT setting_key AS settingKey, setting_value AS settingValue FROM settings ORDER BY setting_key"
    );
    const settingsByKey = Object.fromEntries(
      settings.map(({ settingKey, settingValue }) => [settingKey, settingValue])
    );
    const eventName = String(
      settingsByKey.hackathon_name_active
      || settingsByKey.hackathon_name_draft
      || settingsByKey.pass_event_name_active
      || settingsByKey.pass_event_name_draft
      || "Hackathon"
    ).trim().slice(0, 255) || "Hackathon";
    const archivedAt = new Date().toISOString();

    const [participants] = await connection.query(
      `SELECT id, team_name AS teamName, team_leader_name AS teamLeaderName,
        participant_name AS participantName, email_address AS emailAddress,
        mobile_number AS mobileNumber, created_at AS createdAt
      FROM participants ORDER BY id`
    );
    const [problems] = await connection.query(
      `SELECT id, problem_code AS problemCode, title, description, persona,
        problem_statement AS problemStatement, solution_idea AS solutionIdea,
        why_selected AS whySelected, key_technologies AS keyTechnologies,
        team_limit AS teamLimit, domain, is_active AS isActive,
        created_at AS createdAt, updated_at AS updatedAt
      FROM problems ORDER BY id`
    );
    const [selections] = await connection.query(
      `SELECT id, participant_id AS participantId, problem_id AS problemId,
        team_name AS teamName, team_leader_name AS teamLeaderName,
        email_address AS emailAddress, mobile_number AS mobileNumber,
        created_at AS createdAt
      FROM problem_selections ORDER BY id`
    );
    const [passes] = await connection.query(
      `SELECT id, participant_id AS participantId, pass_id AS passId, status,
        draft_data AS draftData, published_data AS publishedData,
        published_version AS publishedVersion, checked_in_at AS checkedInAt,
        created_at AS createdAt, updated_at AS updatedAt, published_at AS publishedAt
      FROM participant_passes ORDER BY id`
    );
    const [auditLog] = await connection.query(
      `SELECT id, admin_id AS adminId, action, participant_id AS participantId,
        details, created_at AS createdAt
      FROM admin_audit_log
      WHERE participant_id IS NOT NULL
      ORDER BY id`
    );
    const snapshot = createHackathonArchiveSnapshot({
      eventName,
      archivedAt,
      settings,
      participants,
      problems,
      selections,
      passes,
      auditLog,
    });
    const [archiveRows] = await connection.query(
      `INSERT INTO hackathon_archives
        (event_name, archived_at, participant_count, problem_count, selection_count, pass_count, snapshot)
      VALUES (?, ?, ?, ?, ?, ?, ?::jsonb)
      RETURNING id`,
      [
        eventName,
        archivedAt,
        participants.length,
        problems.length,
        selections.length,
        passes.length,
        JSON.stringify(snapshot),
      ]
    );
    const archiveId = archiveRows[0].id;

    await connection.query("DELETE FROM participant_passes");
    await connection.query("DELETE FROM participant_pass_eligibility");
    await connection.query("DELETE FROM problem_selections");
    await connection.query("DELETE FROM participants");
    await connection.query("DELETE FROM problems");
    await connection.query(
      "UPDATE settings SET setting_value = 'true' WHERE setting_key = ?",
      ["registration_open"]
    );
    await writePassAudit(connection, req.session.admin.id, "hackathon_archived", null, {
      archiveId,
      eventName,
      participantCount: participants.length,
      problemCount: problems.length,
      selectionCount: selections.length,
      passCount: passes.length,
    });

    await connection.commit();
    transactionStarted = false;
    setFlash(
      req,
      "success",
      `"${eventName}" was archived. Live participant accounts, selections, passes, and problem statements are cleared; website and pass settings are ready to edit.`
    );
    return res.redirect("/admin#hackathon-lifecycle");
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Hackathon archive rollback failed:", rollbackError);
        return next(new AggregateError(
          [error, rollbackError],
          "Hackathon archive failed and its transaction could not be rolled back."
        ));
      }
    }
    setFlash(req, "error", `The new hackathon was not started; no live data was changed. ${error.message}`);
    return res.redirect("/admin#hackathon-lifecycle");
  } finally {
    connection?.release();
  }
});

app.get("/admin/hackathon-archives/:id/download", requireAdmin, async (req, res, next) => {
  const archiveId = Number(req.params.id);
  if (!Number.isSafeInteger(archiveId) || archiveId < 1) {
    return res.status(404).render("error", { title: "Archive not found", message: "Invalid archive ID." });
  }

  try {
    const [archives] = await pool.query(
      "SELECT id, snapshot FROM hackathon_archives WHERE id = ? LIMIT 1",
      [archiveId]
    );
    if (archives.length === 0) {
      return res.status(404).render("error", { title: "Archive not found", message: "This hackathon archive does not exist." });
    }
    res.attachment(`hackathon-archive-${archiveId}.json`);
    return res.type("application/json").send(JSON.stringify(archives[0].snapshot, null, 2));
  } catch (error) {
    return next(error);
  }
});

app.get("/admin/passes", requireAdmin, async (req, res, next) => {
  try {
    const data = await fetchPassManagementData(req.query);
    const settings = await fetchSettings();
    res.render("admin-passes", {
      title: "Participant Passes",
      ...data,
      settings,
      assetVersion: ASSET_VERSION,
    });
  } catch (error) {
    next(error);
  }
});

app.get("/admin/passes/scan", requireAdmin, async (req, res, next) => {
  try {
    const settings = await fetchSettings();
    const expectedOrigin = new URL(getPassCheckInUrl(req, "scanner-placeholder")).origin;
    res.render("admin-pass-scanner", {
      title: "QR Check-in Scanner",
      settings,
      expectedOrigin,
      assetVersion: ASSET_VERSION,
    });
  } catch (error) {
    next(error);
  }
});

app.get("/admin/passes/:id/edit", requireAdmin, async (req, res, next) => {
  try {
    const participantId = parseParticipantId(req.params.id);
    if (!participantId) {
      return res.status(404).render("error", { title: "Participant not found", message: "Invalid participant ID." });
    }
    const row = await fetchPassRow(participantId);
    if (!row) {
      return res.status(404).render("error", { title: "Participant not found", message: "This participant account does not exist." });
    }
    if (!row.pass) {
      setFlash(req, "error", "Issue a pass before editing its display details.");
      return res.redirect(`/admin/passes?participantId=${participantId}`);
    }
    if (row.pass.status === "revoked") {
      setFlash(req, "error", "Reissue this revoked pass before editing it.");
      return res.redirect(`/admin/passes?participantId=${participantId}`);
    }
    const settings = await fetchSettings();
    const passData = getPassDisplayData(row, settings);
    res.render("admin-pass-editor", {
      title: `Edit pass — ${passData.participantName || row.registrationTeamName}`,
      row,
      passData,
      settings,
      logoUrl: getPassLogoUrl(passData.template.logo, "admin"),
      isCheckedIn: Boolean(row.pass.checkedInAt),
      assetVersion: ASSET_VERSION,
    });
  } catch (error) {
    next(error);
  }
});

app.get("/admin/passes/:id/preview", requireAdmin, async (req, res, next) => {
  try {
    const participantId = parseParticipantId(req.params.id);
    const version = req.query.version === "published" ? "published" : "draft";
    if (!participantId) {
      return res.status(404).render("error", { title: "Pass not found", message: "Invalid participant ID." });
    }
    const row = await fetchPassRow(participantId);
    if (!row?.pass) {
      return res.status(404).render("error", { title: "Pass not found", message: "No pass has been issued for this participant." });
    }
    if (version === "published" && !row.pass.publishedData) {
      return res.status(404).render("error", { title: "Pass not published", message: "There is no published pass to preview." });
    }
    const settings = await fetchSettings();
    const passData = version === "published"
      ? {
          ...row.pass.publishedData,
          template: {
            ...getPassTemplateSettings(settings, "active"),
            ...(row.pass.publishedData.template || {}),
          },
        }
      : getPassDisplayData(row, settings);
    const qrPayload = getPassCheckInUrl(req, row.pass.qrToken);
    const qrCodeDataUrl = await QRCode.toDataURL(qrPayload, {
      errorCorrectionLevel: "H",
      margin: 2,
      width: 320,
    });
    res.render("participant-pass", {
      title: version === "published" ? "Published Pass Preview" : "Draft Pass Preview",
      participant: passData,
      passData,
      passId: row.pass.passId,
      passVersion: row.pass.publishedVersion,
      participantId: row.participantId,
      state: version === "published"
        ? getParticipantPassState({ pass: row.pass, hasSelection: row.hasSelection })
        : "preview",
      stateMessage: version === "published"
        ? getParticipantPassMessage(
            getParticipantPassState({ pass: row.pass, hasSelection: row.hasSelection }),
            row.pass
          )
        : "Private draft preview — participants cannot see or download this version.",
      qrCodeDataUrl,
      logoUrl: getPassLogoUrl(passData.template.logo, "admin"),
      isAdminPreview: true,
      template: passData.template,
      settings,
      assetVersion: ASSET_VERSION,
    });
  } catch (error) {
    next(error);
  }
});

app.get("/admin/pass-logo/:filename", requireAdmin, async (req, res, next) => {
  const filename = String(req.params.filename || "");
  if (!/^pass-logo-[a-f0-9]{32}\.(png|jpe?g)$/.test(filename)) {
    return res.status(404).end();
  }
  try {
    const filePath = path.join(__dirname, "private", "pass-drafts", filename);
    await fs.access(filePath);
    return res.sendFile(filePath);
  } catch (error) {
    if (error.code === "ENOENT") {
      return res.status(404).end();
    }
    return next(error);
  }
});

app.get("/participant/pass/logo/:filename", requireParticipant, async (req, res, next) => {
  const filename = String(req.params.filename || "");
  if (!/^pass-logo-[a-f0-9]{32}\.(png|jpe?g)$/.test(filename)) {
    return res.status(404).end();
  }
  try {
    const row = await fetchPassRow(req.session.participant.id);
    const publishedLogo = row?.pass?.publishedData?.template?.logo;
    if (
      !row
      || !canViewParticipantPass({
        viewerParticipantId: req.session.participant.id,
        pass: row.pass,
        hasSelection: row.hasSelection,
      })
      || publishedLogo !== `/pass-drafts/${filename}`
    ) {
      return res.status(404).end();
    }
    return res.sendFile(path.join(__dirname, "private", "pass-drafts", filename), (error) => {
      if (error && !res.headersSent) {
        next(error);
      }
    });
  } catch (error) {
    next(error);
  }
});

app.post("/admin/passes/:id/issue", requireAdmin, async (req, res) => {
  const participantId = parseParticipantId(req.params.id);
  if (!participantId) {
    return res.status(404).render("error", { title: "Participant not found", message: "Invalid participant ID." });
  }
  try {
    const settings = await fetchSettings();
    const pass = await withPassTransaction(async (connection) => {
      const [participants] = await connection.query(
        "SELECT id FROM participants WHERE id = ? FOR UPDATE",
        [participantId]
      );
      if (!participants.length) {
        throw new Error("This participant account does not exist.");
      }
      return publishPassForSelection(connection, participantId, settings, { reissueRevoked: true });
    });
    setFlash(req, "success", `Pass ${pass.passId} is active and downloadable by the participant.`);
  } catch (error) {
    setFlash(req, "error", error.message);
  }
  return res.redirect(`/admin/passes?participantId=${participantId}`);
});

app.post(
  "/admin/passes/:id/update",
  requireAdmin,
  passLogoUpload.single("passLogo"),
  async (req, res, next) => {
    const participantId = parseParticipantId(req.params.id);
    if (!participantId) {
      return res.status(404).render("error", { title: "Participant not found", message: "Invalid participant ID." });
    }
    let keepUploadedFile = false;
    try {
      await validatePassLogoFile(req.file);
      const row = await fetchPassRow(participantId);
      if (!row?.pass || row.pass.status === "revoked") {
        throw new Error("Issue or reissue a pass before editing it.");
      }
      if (row.pass.checkedInAt) {
        throw new Error("A checked-in pass cannot be edited or republished.");
      }
      const settings = await fetchSettings();
      const previous = getPassDisplayData(row, settings);
      let logo = previous.template.logo;
      if (req.file) {
        logo = `/pass-drafts/${req.file.filename}`;
      } else if (req.body.removeLogo === "1") {
        logo = "";
      }
      const overrides = normalizePassOverrides({
        participantName: req.body.participantName,
        teamName: req.body.teamName,
        role: req.body.role,
        deliveryEmail: req.body.deliveryEmail,
      });
      const timezone = String(req.body.timezone || "").trim();
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: timezone });
      } catch {
        throw new Error("Enter a valid IANA time zone, such as Asia/Kolkata.");
      }
      const template = normalizePassTemplate({
        eventName: req.body.eventName,
        eventDate: req.body.eventDate,
        eventTime: req.body.eventTime,
        eventVenue: req.body.eventVenue,
        timezone,
        entryInstructions: req.body.entryInstructions,
        title: req.body.title,
        subtitle: req.body.subtitle,
        accentColor: validHexColor(req.body.accentColor, previous.template.accentColor),
        backgroundColor: validHexColor(req.body.backgroundColor, previous.template.backgroundColor),
        logo,
      });
      const nextDraft = { ...overrides, template };
      const intent = String(req.body.intent || "save");
      const changedFields = [
        ...Object.keys(overrides),
        ...Object.keys(template).map((field) => `template.${field}`),
      ];
      if (!["save", "preview", "publish"].includes(intent)) {
        throw new Error("Choose Save draft, Preview, or Publish pass.");
      }
      if (intent === "publish") {
        validatePublishablePass(overrides, template);
      }
      const version = await withPassTransaction(async (connection) => {
        await connection.query("SELECT id FROM participants WHERE id = ? FOR UPDATE", [participantId]);
        const [passRows] = await connection.query(
          "SELECT id, status, published_version AS publishedVersion, checked_in_at AS checkedInAt FROM participant_passes WHERE participant_id = ? FOR UPDATE",
          [participantId]
        );
        const current = passRows[0];
        if (!current || current.status === "revoked") {
          throw new Error("This pass is not available for editing.");
        }
        if (current.checkedInAt) {
          throw new Error("A checked-in pass cannot be edited or republished.");
        }
        if (intent === "publish") {
          const nextVersion = Number(current.publishedVersion || 0) + 1;
          await connection.query(
            `UPDATE participant_passes SET draft_data = ?, published_data = ?,
              published_version = ?, status = 'active',
              published_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?`,
            [JSON.stringify(nextDraft), JSON.stringify(snapshotPublishedPass(nextDraft)), nextVersion, current.id]
          );
          await writePassAudit(connection, req.session.admin.id, "pass_published", participantId, {
            version: nextVersion,
            fields: changedFields,
          });
          return nextVersion;
        }
        await connection.query(
          "UPDATE participant_passes SET draft_data = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          [JSON.stringify(nextDraft), current.id]
        );
        await writePassAudit(connection, req.session.admin.id, "pass_draft_saved", participantId, {
          fields: changedFields,
        });
        return Number(current.publishedVersion || 0);
      });
      keepUploadedFile = Boolean(req.file);
      if (intent === "publish") {
        setFlash(req, "success", `Pass published (version ${version}). The participant can now view and download it.`);
        return res.redirect(`/admin/passes?participantId=${participantId}`);
      }
      if (intent === "preview") {
        setFlash(req, "success", "Private pass draft saved. Participants still see only the last published version.");
        return res.redirect(`/admin/passes/${participantId}/preview`);
      }
      setFlash(req, "success", "Pass draft saved privately.");
      return res.redirect(`/admin/passes/${participantId}/edit`);
    } catch (error) {
      if (req.file && !keepUploadedFile) {
        try {
          await fs.unlink(req.file.path);
        } catch (cleanupError) {
          if (cleanupError.code !== "ENOENT") {
            console.error("Could not remove rejected pass logo:", cleanupError);
          }
        }
      }
      setFlash(req, "error", error.message);
      return res.redirect(`/admin/passes/${participantId}/edit`);
    }
  }
);

app.post("/admin/passes/:id/send", requireAdmin, async (req, res, next) => {
  const participantId = parseParticipantId(req.params.id);
  if (!participantId) {
    return res.status(404).render("error", { title: "Participant not found", message: "Invalid participant ID." });
  }
  try {
    const row = await fetchPassRow(participantId);
    if (!row || !canViewParticipantPass({
      viewerParticipantId: participantId,
      pass: row.pass,
      hasSelection: row.hasSelection,
    })) {
      throw new Error("Only an active published pass can be sent.");
    }
    const { SMTP_HOST, SMTP_USER, SMTP_PASSWORD, MAIL_FROM } = process.env;
    if (!SMTP_HOST || !MAIL_FROM) {
      throw new Error("Email delivery is not configured. Set SMTP_HOST and MAIL_FROM (and credentials if required).");
    }
    const smtpPort = Number(process.env.SMTP_PORT || 587);
    if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
      throw new Error("SMTP_PORT must be a valid TCP port.");
    }
    const settings = await fetchSettings();
    const passData = {
      ...row.pass.publishedData,
      passId: row.pass.passId,
      qrToken: row.pass.qrToken,
      template: {
        ...getPassTemplateSettings(settings, "active"),
        ...(row.pass.publishedData.template || {}),
      },
    };
    const pdf = await createPassPdfForRequest(req, passData);
    const transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: smtpPort,
      secure: String(process.env.SMTP_SECURE || "").toLowerCase() === "true",
      ...(SMTP_USER && SMTP_PASSWORD ? { auth: { user: SMTP_USER, pass: SMTP_PASSWORD } } : {}),
    });
    try {
      await transporter.sendMail({
        from: MAIL_FROM,
        to: row.pass.publishedData.deliveryEmail,
        subject: `${passData.template.eventName} participant pass`,
        text: `Hello ${row.pass.publishedData.participantName},\n\nYour published participant pass is attached as a PDF. Keep the QR code available for event check-in.\n\nPass ID: ${row.pass.passId}`,
        attachments: [{ filename: `${row.pass.passId}.pdf`, content: pdf }],
      });
    } catch (mailError) {
      await writePassAudit(pool, req.session.admin.id, "pass_email_failed", participantId, {
        passId: row.pass.passId,
        code: mailError.code || "SMTP_ERROR",
      });
      setFlash(req, "error", `Email delivery failed: ${mailError.message}`);
      return res.redirect(`/admin/passes?participantId=${participantId}`);
    }
    await writePassAudit(pool, req.session.admin.id, "pass_emailed", participantId, {
      passId: row.pass.passId,
      version: row.pass.publishedVersion,
    });
    setFlash(req, "success", `Published pass emailed to ${row.pass.publishedData.deliveryEmail}.`);
    return res.redirect(`/admin/passes?participantId=${participantId}`);
  } catch (error) {
    if (error.message.startsWith("Email delivery is not configured") || error.message.startsWith("SMTP_PORT")) {
      setFlash(req, "error", error.message);
      return res.redirect(`/admin/passes?participantId=${participantId}`);
    }
    return next(error);
  }
});

app.post("/admin/passes/:id/revoke", requireAdmin, async (req, res) => {
  const participantId = parseParticipantId(req.params.id);
  if (!participantId) {
    return res.status(404).render("error", { title: "Participant not found", message: "Invalid participant ID." });
  }
  try {
    await withPassTransaction(async (connection) => {
      const [passes] = await connection.query(
        "SELECT id, pass_id AS passId, status, checked_in_at AS checkedInAt FROM participant_passes WHERE participant_id = ? FOR UPDATE",
        [participantId]
      );
      const pass = passes[0];
      if (!pass || pass.status !== "active") {
        throw new Error("Only an active pass can be revoked.");
      }
      if (pass.checkedInAt) {
        throw new Error("A checked-in pass cannot be revoked.");
      }
      await connection.query(
        "UPDATE participant_passes SET status = 'revoked', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [pass.id]
      );
      await writePassAudit(connection, req.session.admin.id, "pass_revoked", participantId, {
        passId: pass.passId,
      });
    });
    setFlash(req, "success", "Pass revoked. Its QR code will no longer be accepted.");
  } catch (error) {
    setFlash(req, "error", error.message);
  }
  return res.redirect(`/admin/passes?participantId=${participantId}`);
});

app.get("/admin/passes/check-in/:token", requireAdmin, async (req, res, next) => {
  const token = String(req.params.token || "");
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return res.status(404).render("error", { title: "Pass not found", message: "This QR code is invalid." });
  }
  try {
    const [matches] = await pool.query(
      "SELECT participant_id AS participantId FROM participant_passes WHERE qr_token = ? LIMIT 1",
      [token]
    );
    if (!matches.length) {
      return res.status(404).render("error", { title: "Pass not found", message: "This QR code is invalid or no longer active." });
    }
    const row = await fetchPassRow(matches[0].participantId);
    if (!row?.hasSelection) {
      return res.status(404).render("error", { title: "Pass not found", message: "This pass no longer has a problem selection." });
    }
    const settings = await fetchSettings();
    res.render("admin-pass-checkin", {
      title: "Pass Check-in",
      row,
      settings,
      state: getParticipantPassState({ pass: row.pass, hasSelection: row.hasSelection }),
      checkedInAtLabel: row.pass.checkedInAt
        ? new Date(row.pass.checkedInAt).toLocaleString("en-IN", {
            timeZone: row.pass.publishedData?.template?.timezone || EVENT_TIME_ZONE,
          })
        : "",
      token,
      assetVersion: ASSET_VERSION,
    });
  } catch (error) {
    next(error);
  }
});

app.post("/admin/passes/check-in/:token", requireAdmin, async (req, res) => {
  const token = String(req.params.token || "");
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return res.status(404).render("error", { title: "Pass not found", message: "This QR code is invalid." });
  }
  try {
    const checkedIn = await withPassTransaction(async (connection) => {
      const [tokenMatches] = await connection.query(
        "SELECT participant_id AS participantId FROM participant_passes WHERE qr_token = ? LIMIT 1",
        [token]
      );
      if (!tokenMatches.length) {
        throw new Error("This QR code is invalid or no longer active.");
      }
      const participantId = Number(tokenMatches[0].participantId);
      await connection.query("SELECT id FROM participants WHERE id = ? FOR UPDATE", [participantId]);
      const [selections] = await connection.query(
        "SELECT id FROM problem_selections WHERE participant_id = ? FOR UPDATE",
        [participantId]
      );
      if (!selections.length) {
        throw new Error("This participant no longer has a problem selection.");
      }
      const [passes] = await connection.query(
        "SELECT id, participant_id AS participantId, status, published_data AS publishedData, checked_in_at AS checkedInAt FROM participant_passes WHERE qr_token = ? FOR UPDATE",
        [token]
      );
      const pass = passes[0];
      if (!pass) {
        throw new Error("This QR code is invalid or no longer active.");
      }
      if (!pass.publishedData) {
        throw new Error("This pass has not been published.");
      }
      const checkedInAt = applyCheckIn(pass);
      await connection.query(
        "UPDATE participant_passes SET checked_in_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [checkedInAt.toISOString(), pass.id]
      );
      await writePassAudit(connection, req.session.admin.id, "pass_checked_in", pass.participantId, {
        checkedInAt: checkedInAt.toISOString(),
      });
      return checkedInAt;
    });
    setFlash(req, "success", `Check-in recorded at ${checkedIn.toLocaleString("en-IN", { timeZone: EVENT_TIME_ZONE })}.`);
  } catch (error) {
    setFlash(req, "error", error.message);
  }
  return res.redirect(`/admin/passes/check-in/${encodeURIComponent(token)}`);
});

app.get("/admin/homepage", requireAdmin, async (req, res, next) => {
  try {
    const settings = await fetchSettings();
    res.render("admin-homepage", {
      title: "Homepage Editor",
      settings,
      sponsorGroups: parseSponsorGroups(
        settings.sponsor_groups_draft || settings.sponsor_groups_active,
        settings.sponsor_logos_draft || settings.sponsor_logos_active
      ),
      institutionLogos: parseHomepageLogos(
        settings.institution_logos_draft || settings.institution_logos_active,
        DEFAULT_INSTITUTION_LOGOS
      ),
      professionalLogos: parseHomepageLogos(
        settings.professional_logos_draft || settings.professional_logos_active,
        DEFAULT_PROFESSIONAL_LOGOS
      ),
      homeThemeAccent: validHexColor(settings.home_theme_accent_draft, "#e32879"),
      homeThemeDeep: validHexColor(settings.home_theme_deep_draft, "#2a1758"),
      assetVersion: ASSET_VERSION,
    });
  } catch (error) {
    next(error);
  }
});

app.get("/admin/homepage/preview", requireAdmin, async (req, res, next) => {
  try {
    const publicData = await fetchPublicData(null);
    const settings = { ...publicData.settings };
    for (const setting of WEBSITE_SETTING_KEYS) {
      if (settings[`${setting}_draft`] !== undefined) {
        settings[`${setting}_active`] = settings[`${setting}_draft`];
      }
    }
    res.render("home", {
      title: "Homepage Draft Preview",
      admin: false,
      participant: null,
      flash: null,
      currentYear: new Date().getFullYear(),
      assetVersion: ASSET_VERSION,
      ...publicData,
      settings,
      homeThemeAccent: validHexColor(settings.home_theme_accent_draft, "#e32879"),
      homeThemeDeep: validHexColor(settings.home_theme_deep_draft, "#2a1758"),
      sponsorGroups: parseSponsorGroups(settings.sponsor_groups_active, settings.sponsor_logos_active),
      institutionLogos: parseHomepageLogos(settings.institution_logos_active, DEFAULT_INSTITUTION_LOGOS),
      professionalLogos: parseHomepageLogos(settings.professional_logos_active, DEFAULT_PROFESSIONAL_LOGOS),
    });
  } catch (error) {
    next(error);
  }
});

app.post(
  "/admin/homepage/update",
  requireAdmin,
  logoUpload.any(),
  async (req, res, next) => {
    const connection = await pool.getConnection();
    const values = (value) => (Array.isArray(value) ? value : value === undefined ? [] : [value]);
    const checkboxValue = (value) => values(value).includes("true") ? "true" : "false";
    const uploadedFile = (fieldName) => (req.files || []).find((file) => file.fieldname === fieldName);

    try {
      const currentSettings = await fetchSettings();
      const currentSponsorGroups = parseSponsorGroups(
        currentSettings.sponsor_groups_draft || currentSettings.sponsor_groups_active,
        currentSettings.sponsor_logos_draft || currentSettings.sponsor_logos_active
      );
      const groupIndexes = values(req.body.sponsor_group_index).map((value) => String(value));
      const groupTitles = values(req.body.sponsor_group_title);
      const deletedGroups = new Set(values(req.body.sponsor_group_delete).map(String));
      const removedSponsors = new Set(values(req.body.sponsor_group_remove).map(String));
      const sponsorGroups = groupTitles.flatMap((title, position) => {
        const groupIndex = groupIndexes[position] || String(position);
        if (deletedGroups.has(groupIndex)) {
          return [];
        }
        const currentGroup = currentSponsorGroups[Number(groupIndex)] || { title: "", logos: [] };
        const logos = currentGroup.logos.filter(
          (logo) => !removedSponsors.has(`${groupIndex}|${logo.src}`)
        );
        const uploadedLogos = (req.files || [])
          .filter((file) => file.fieldname === `sponsor_group_${groupIndex}`)
          .map((file) => ({
            src: `/uploads/${file.filename}`,
            name: path.basename(file.originalname, path.extname(file.originalname)).slice(0, 100),
          }));
        const groupLogos = [...logos, ...uploadedLogos];
        const groupTitle = String(title || "").trim().slice(0, 100);
        return groupTitle || groupLogos.length
          ? [{ title: groupTitle || `Partner group ${position + 1}`, logos: groupLogos }]
          : [];
      });

      const logoList = (sourceField, nameField, removeField, uploadField, fallback) => {
        const sources = values(req.body[sourceField]);
        const names = values(req.body[nameField]);
        const removed = new Set(values(req.body[removeField]).map(String));
        const currentLogos = sources
          .map((src, index) => ({ src: String(src), name: String(names[index] || "").trim().slice(0, 100) }))
          .filter((logo) => !removed.has(logo.src));
        const validCurrentLogos = parseHomepageLogos(JSON.stringify(currentLogos), []);
        const uploadedLogos = (req.files || [])
          .filter((file) => file.fieldname === uploadField)
          .map((file) => ({
            src: `/uploads/${file.filename}`,
            name: path.basename(file.originalname, path.extname(file.originalname)).slice(0, 100),
          }));
        return parseHomepageLogos(
          JSON.stringify([...validCurrentLogos, ...uploadedLogos]),
          fallback
        );
      };

      const institutionLogos = logoList(
        "institution_logo_src",
        "institution_logo_name",
        "institution_logo_remove",
        "institution_logo_files",
        DEFAULT_INSTITUTION_LOGOS
      );
      const professionalLogos = logoList(
        "professional_logo_src",
        "professional_logo_name",
        "professional_logo_remove",
        "professional_logo_files",
        DEFAULT_PROFESSIONAL_LOGOS
      );

      await connection.beginTransaction();
      for (const setting of WEBSITE_SETTING_KEYS) {
        if ([
          "sponsor_groups",
          "institution_logos",
          "professional_logos",
          "college_logo",
          "poster",
          "panel_image",
          "sponsors_image",
        ].includes(setting)) {
          continue;
        }
        let value = req.body[setting];
        if (setting.startsWith("home_") && setting.endsWith("_visible")) {
          value = checkboxValue(value);
        } else if (setting === "home_theme_accent") {
          value = validHexColor(value, "#e32879");
        } else if (setting === "home_theme_deep") {
          value = validHexColor(value, "#2a1758");
        } else {
          value = String(value ?? "").trim();
        }
        if (setting === "countdown_target" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
          value = `${value}:00+05:30`;
        }
        await connection.query(
          "UPDATE settings SET setting_value = ? WHERE setting_key = ?",
          [value, `${setting}_draft`]
        );
      }

      await connection.query(
        "UPDATE settings SET setting_value = ? WHERE setting_key = 'sponsor_groups_draft'",
        [JSON.stringify(sponsorGroups)]
      );
      await connection.query(
        "UPDATE settings SET setting_value = ? WHERE setting_key = 'institution_logos_draft'",
        [JSON.stringify(institutionLogos)]
      );
      await connection.query(
        "UPDATE settings SET setting_value = ? WHERE setting_key = 'professional_logos_draft'",
        [JSON.stringify(professionalLogos)]
      );
      for (const fieldName of ["college_logo", "poster"]) {
        const file = uploadedFile(fieldName);
        if (file) {
          await connection.query(
            "UPDATE settings SET setting_value = ? WHERE setting_key = ?",
            [`/uploads/${file.filename}`, `${fieldName}_draft`]
          );
        }
      }
      for (const socialLink of ["whatsapp_url", "linkedin_url", "instagram_url"]) {
        await connection.query(
          "UPDATE settings SET setting_value = '' WHERE setting_key = ?",
          [socialLink]
        );
      }
      await connection.commit();
      publishedUploadsCache.expiresAt = 0;
      setFlash(req, "success", "Homepage draft saved. It will stay private until you publish.");
      res.redirect("/admin/homepage");
    } catch (error) {
      await connection.rollback();
      next(error);
    } finally {
      connection.release();
    }
  }
);

app.post("/admin/homepage/publish", requireAdmin, async (req, res, next) => {
  try {
    await copyWebsiteSettings("draft", "active");
    setFlash(req, "success", "Homepage changes published.");
    res.redirect("/admin/homepage");
  } catch (error) {
    next(error);
  }
});

app.post("/admin/homepage/revert", requireAdmin, async (req, res, next) => {
  try {
    await copyWebsiteSettings("active", "draft");
    setFlash(req, "success", "Homepage draft reverted to the published version.");
    res.redirect("/admin/homepage");
  } catch (error) {
    next(error);
  }
});

app.get("/admin/selections/export.csv", requireAdmin, async (req, res, next) => {
  try {
    const selections = await fetchAllSelections();
    const headers = [
      "Team Name",
      "Email Address",
      "Mobile Number",
      "Problem Statement",
      "Domain",
      "Selected At",
    ];

    const rows = selections.map((item) => [
      item.teamName,
      item.emailAddress,
      item.mobileNumber,
      item.problemTitle,
      item.problemDomain,
      item.createdAtFormatted,
    ]);

    const csv = [headers, ...rows]
      .map((row) => row.map(escapeCsvValue).join(","))
      .join("\n");

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="team-selections.csv"');
    res.send(csv);
  } catch (error) {
    next(error);
  }
});

app.get("/admin/selections/export.xlsx", requireAdmin, async (req, res, next) => {
  try {
    const selections = await fetchAllSelections();
    const workbook = XLSX.utils.book_new();
    const worksheet = XLSX.utils.json_to_sheet(
      selections.map((item) => ({
        "Team Name": item.teamName,
        "Email Address": item.emailAddress,
        "Mobile Number": item.mobileNumber,
        "Problem Statement": item.problemTitle,
        Domain: item.problemDomain,
        "Selected At": item.createdAtFormatted,
      }))
    );

    XLSX.utils.book_append_sheet(workbook, worksheet, "Selections");
    const buffer = XLSX.write(workbook, { bookType: "xlsx", type: "buffer" });

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", 'attachment; filename="team-selections.xlsx"');
    res.send(buffer);
  } catch (error) {
    next(error);
  }
});

app.post("/admin/problems", requireAdmin, async (req, res, next) => {
  const {
    problemCode,
    title,
    domain,
    description,
    persona,
    problemStatement,
    solutionIdea,
    whySelected,
    keyTechnologies,
  } = req.body;

  if (!title || !domain || !description) {
    setFlash(req, "error", "Title, domain, and description are all required.");
    return res.redirect("/admin");
  }

  let teamLimit;
  try {
    teamLimit = parseProblemTeamLimit(req.body.teamLimit);
  } catch (error) {
    setFlash(req, "error", error.message);
    return res.redirect("/admin");
  }

  try {
    await pool.query(
      `INSERT INTO problems
        (
          problem_code,
          title,
          domain,
          description,
          persona,
          problem_statement,
          solution_idea,
          why_selected,
          key_technologies,
          team_limit
        )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        cleanOptionalText(problemCode),
        title.trim(),
        domain.trim(),
        description.trim(),
        cleanOptionalText(persona),
        cleanOptionalText(problemStatement),
        cleanOptionalText(solutionIdea),
        cleanOptionalText(whySelected),
        cleanOptionalText(keyTechnologies),
        teamLimit,
      ]
    );

    setFlash(req, "success", "Problem statement created successfully.");
    return res.redirect("/admin");
  } catch (error) {
    return next(error);
  }
});

app.post("/admin/problems/:id/update", requireAdmin, async (req, res, next) => {
  const { id } = req.params;
  const {
    problemCode,
    title,
    domain,
    description,
    persona,
    problemStatement,
    solutionIdea,
    whySelected,
    keyTechnologies,
    isActive,
  } = req.body;

  if (!title || !domain || !description) {
    setFlash(req, "error", "Please complete the title, domain, and description fields.");
    return res.redirect("/admin");
  }

  let teamLimit;
  try {
    teamLimit = parseProblemTeamLimit(req.body.teamLimit);
  } catch (error) {
    setFlash(req, "error", error.message);
    return res.redirect("/admin");
  }

  try {
    await pool.query(
      `UPDATE problems
      SET
        problem_code = ?,
        title = ?,
        domain = ?,
        description = ?,
        persona = ?,
        problem_statement = ?,
        solution_idea = ?,
        why_selected = ?,
        key_technologies = ?,
        team_limit = ?,
        is_active = ?
      WHERE id = ?`,
      [
        cleanOptionalText(problemCode),
        title.trim(),
        domain.trim(),
        description.trim(),
        cleanOptionalText(persona),
        cleanOptionalText(problemStatement),
        cleanOptionalText(solutionIdea),
        cleanOptionalText(whySelected),
        cleanOptionalText(keyTechnologies),
        teamLimit,
        isActive === "1" ? 1 : 0,
        id,
      ]
    );

    setFlash(req, "success", "Problem statement updated.");
    return res.redirect("/admin");
  } catch (error) {
    return next(error);
  }
});

app.post("/admin/problems/:id/delete", requireAdmin, async (req, res, next) => {
  try {
    await pool.query("DELETE FROM problems WHERE id = ?", [req.params.id]);
    setFlash(req, "success", "Problem statement deleted.");
    return res.redirect("/admin");
  } catch (error) {
    return next(error);
  }
});

app.post("/admin/selections/:id/delete", requireAdmin, async (req, res, next) => {
  try {
    const deleted = await withPassTransaction(async (connection) => {
      const [selectionRows] = await connection.query(
        "SELECT participant_id AS participantId FROM problem_selections WHERE id = ?",
        [req.params.id]
      );
      if (!selectionRows.length) {
        return false;
      }

      if (!selectionRows[0].participantId) {
        const [result] = await connection.query(
          "DELETE FROM problem_selections WHERE id = ? AND participant_id IS NULL",
          [req.params.id]
        );
        return result.affectedRows > 0;
      }

      const participantId = Number(selectionRows[0].participantId);
      await connection.query("SELECT id FROM participants WHERE id = ? FOR UPDATE", [participantId]);
      const [lockedSelections] = await connection.query(
        "SELECT id FROM problem_selections WHERE id = ? AND participant_id = ? FOR UPDATE",
        [req.params.id, participantId]
      );
      if (!lockedSelections.length) {
        return false;
      }
      const [passes] = await connection.query(
        "SELECT id, pass_id AS passId, status FROM participant_passes WHERE participant_id = ? FOR UPDATE",
        [participantId]
      );
      const pass = passes[0];
      if (pass && pass.status !== "revoked") {
        await connection.query(
          "UPDATE participant_passes SET status = 'revoked', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          [pass.id]
        );
        await writePassAudit(connection, req.session.admin.id, "pass_revoked_selection_deleted", participantId, {
          passId: pass.passId,
        });
      }

      const [result] = await connection.query(
        "DELETE FROM problem_selections WHERE id = ? AND participant_id = ?",
        [req.params.id, participantId]
      );
      return result.affectedRows > 0;
    });

    if (!deleted) {
      setFlash(req, "error", "That team selection could not be found.");
      return res.redirect("/admin");
    }

    setFlash(req, "success", "Team selection deleted and its participant pass revoked.");
    return res.redirect("/admin");
  } catch (error) {
    return next(error);
  }
});

app.post("/admin/selections/:id/update", requireAdmin, async (req, res, next) => {
  const selectionId = String(req.params.id || "").trim();
  const teamName = String(req.body.teamName || "").trim();
  const emailAddress = String(req.body.emailAddress || "").trim().toLowerCase();
  const mobileNumber = String(req.body.mobileNumber || "").trim();
  const problemId = String(req.body.problemId || "").trim();

  if (!teamName || !emailAddress || !mobileNumber || !problemId) {
    setFlash(req, "error", "Please complete all selection edit fields.");
    return res.redirect("/admin");
  }

  if (!validEmailAddress(emailAddress)) {
    setFlash(req, "error", "Please enter a valid email address.");
    return res.redirect("/admin");
  }

  if (!validMobileNumber(mobileNumber)) {
    setFlash(req, "error", "Please enter a valid 10-digit mobile number.");
    return res.redirect("/admin");
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [selectionRows] = await connection.query(
      `SELECT id, participant_id AS participantId
      FROM problem_selections
      WHERE id = ?`,
      [selectionId]
    );

    if (selectionRows.length === 0) {
      throw new Error("That team selection could not be found.");
    }

    const selection = selectionRows[0];
    if (selection.participantId) {
      await connection.query("SELECT id FROM participants WHERE id = ? FOR UPDATE", [selection.participantId]);
    }
    const [lockedSelectionRows] = await connection.query(
      selection.participantId
        ? `SELECT id FROM problem_selections WHERE id = ? AND participant_id = ? FOR UPDATE`
        : `SELECT id FROM problem_selections WHERE id = ? AND participant_id IS NULL FOR UPDATE`,
      selection.participantId ? [selectionId, selection.participantId] : [selectionId]
    );
    if (!lockedSelectionRows.length) {
      throw new Error("That team selection could not be found.");
    }

    const [problemRows] = await connection.query(
      `SELECT id
      FROM problems
      WHERE id = ?
      LIMIT 1`,
      [problemId]
    );

    if (problemRows.length === 0) {
      throw new Error("The selected problem statement could not be found.");
    }

    await connection.query(
      `UPDATE problem_selections
      SET
        problem_id = ?,
        team_name = ?,
        team_leader_name = ?,
        email_address = ?,
        mobile_number = ?
      WHERE id = ?`,
      [problemId, teamName, emailAddress, emailAddress, mobileNumber, selectionId]
    );

    if (selection.participantId) {
      await connection.query(
        `UPDATE participants
        SET
          team_name = ?,
          team_leader_name = ?,
          email_address = ?,
          mobile_number = ?
        WHERE id = ?`,
        [teamName, emailAddress, emailAddress, mobileNumber, selection.participantId]
      );
    }

    await connection.commit();
    setFlash(req, "success", "Admin updated the team selection successfully.");
    return res.redirect("/admin");
  } catch (error) {
    await connection.rollback();

    if (error.code === "23505") {
      setFlash(req, "error", "That email or mobile number is already in use by another record.");
      return res.redirect("/admin");
    }

    setFlash(req, "error", error.message || "Could not update that team selection.");
    return res.redirect("/admin");
  } finally {
    connection.release();
  }
});

app.get("/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ ok: false, error: error.message });
  }
});

app.post(
  "/admin/settings/update",
  requireAdmin,
  logoUpload.any(),
  async (req, res, next) => {
  try {
    const {
      whatsapp_url,
      linkedin_url,
      instagram_url,
      hackathon_name,
      college_name,
      event_dates,
      hero_description,
      venue,
      team_size,
      registration_fee,
      hero_eyebrow,
      capacity_label,
      countdown_title,
      countdown_description,
      countdown_target,
      venue_label,
      dates_label,
      team_size_label,
      registration_fee_label,
      per_team_label,
      timer_label,
      timer_status,
      timer_running_status,
      selection_window_label,
      sponsors_heading,
      sponsors_description,
      sponsor_group_title,
      sponsor_group_remove,
      sponsor_group_delete,
      organised_by,
      studlyf_name,
      brand_separator,
    } = req.body;

    for (const [key, value] of Object.entries({ whatsapp_url, linkedin_url, instagram_url })) {
      await pool.query("UPDATE settings SET setting_value = ? WHERE setting_key = ?", [
        String(value || "").trim(),
        `${key}_draft`,
      ]);
      await pool.query("UPDATE settings SET setting_value = '' WHERE setting_key = ?", [key]);
    }
    await pool.query("UPDATE settings SET setting_value = ? WHERE setting_key = 'hackathon_name_draft'", [
      String(hackathon_name || "").trim() || "Venture Capital Hackathon",
    ]);
    await pool.query("UPDATE settings SET setting_value = ? WHERE setting_key = 'college_name_draft'", [
      String(college_name || "").trim() || "Malla Reddy University",
    ]);
    await pool.query("UPDATE settings SET setting_value = ? WHERE setting_key = 'event_dates_draft'", [
      String(event_dates || "").trim(),
    ]);
    for (const [key, value] of Object.entries({
      hero_description,
      venue,
      team_size,
      registration_fee,
      hero_eyebrow,
      capacity_label,
      countdown_title,
      countdown_description,
      countdown_target,
      venue_label,
      dates_label,
      team_size_label,
      registration_fee_label,
      per_team_label,
      timer_label,
      timer_status,
      timer_running_status,
      selection_window_label,
      sponsors_heading,
      sponsors_description,
      organised_by,
      studlyf_name,
      brand_separator,
    })) {
      const normalizedValue =
        key === "countdown_target" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(value || "").trim())
          ? `${String(value).trim()}:00+05:30`
          : String(value || "").trim();
      await pool.query(`UPDATE settings SET setting_value = ? WHERE setting_key = '${key}_draft'`, [
        normalizedValue,
      ]);
    }
    const currentSettings = await fetchSettings();
    const currentGroups = parseSponsorGroups(
      currentSettings.sponsor_groups_draft || currentSettings.sponsor_groups_active,
      currentSettings.sponsor_logos_draft || currentSettings.sponsor_logos_active
    );
    const titles = Array.isArray(sponsor_group_title) ? sponsor_group_title : [sponsor_group_title].filter(Boolean);
    const removals = new Set(
      (Array.isArray(sponsor_group_remove) ? sponsor_group_remove : [sponsor_group_remove])
        .filter(Boolean)
        .map((value) => {
          const [groupIndex, src] = String(value).split("|");
          return `${groupIndex}|${src}`;
        })
    );
    const deletedGroups = new Set(
      (Array.isArray(sponsor_group_delete) ? sponsor_group_delete : [sponsor_group_delete])
        .filter(Boolean)
        .map((value) => String(value))
    );
    const submittedGroups = titles.map((title, index) => {
      if (deletedGroups.has(String(index))) {
        return null;
      }
      const currentGroup = currentGroups[index] || { title: "", logos: [] };
      const retainedLogos = currentGroup.logos.filter((logo) => !removals.has(`${index}|${logo.src}`));
      const uploadedLogos = (req.files || [])
        .filter((file) => file.fieldname === `sponsor_group_${index}`)
        .map((file) => ({
          src: `/uploads/${file.filename}`,
          name: file.originalname.replace(/\.[^.]+$/, ""),
        }));
      return {
        title: String(title || "").trim() || `Partner group ${index + 1}`,
        logos: [...retainedLogos, ...uploadedLogos],
      };
    }).filter((group) => group && (group.logos.length > 0 || group.title));
    await pool.query("UPDATE settings SET setting_value = ? WHERE setting_key = 'sponsor_groups_draft'", [
      JSON.stringify(submittedGroups),
    ]);
    const uploadedFile = (fieldName) => (req.files || []).find((file) => file.fieldname === fieldName);
    if (uploadedFile("college_logo")) {
      await pool.query("UPDATE settings SET setting_value = ? WHERE setting_key = 'college_logo_draft'", [
        `/uploads/${uploadedFile("college_logo").filename}`,
      ]);
    }
    if (uploadedFile("poster")) {
      await pool.query("UPDATE settings SET setting_value = ? WHERE setting_key = 'poster_draft'", [
        `/uploads/${uploadedFile("poster").filename}`,
      ]);
    }
    if (uploadedFile("panel_image")) {
      await pool.query("UPDATE settings SET setting_value = ? WHERE setting_key = 'panel_image_draft'", [
        `/uploads/${uploadedFile("panel_image").filename}`,
      ]);
    }
    if (uploadedFile("sponsors_image")) {
      await pool.query("UPDATE settings SET setting_value = ? WHERE setting_key = 'sponsors_image_draft'", [
        `/uploads/${uploadedFile("sponsors_image").filename}`,
      ]);
    }
    publishedUploadsCache.expiresAt = 0;
    setFlash(req, "success", "Draft site branding saved. Publish it when ready.");
    res.redirect("/admin");
  } catch (error) {
    next(error);
  }
  }
);

app.post(
  "/admin/pass-settings/update",
  requireAdmin,
  logoUpload.single("pass_artwork"),
  async (req, res, next) => {
    try {
      await pool.query("UPDATE settings SET setting_value = ? WHERE setting_key = 'pass_title_draft'", [
        String(req.body.pass_title || "").trim().slice(0, 100),
      ]);
      await pool.query("UPDATE settings SET setting_value = ? WHERE setting_key = 'pass_subtitle_draft'", [
        String(req.body.pass_subtitle || "").trim().slice(0, 200),
      ]);
      await pool.query("UPDATE settings SET setting_value = ? WHERE setting_key = 'pass_accent_color_draft'", [
        validHexColor(req.body.pass_accent_color, "#e32879"),
      ]);
      await pool.query("UPDATE settings SET setting_value = ? WHERE setting_key = 'pass_background_color_draft'", [
        validHexColor(req.body.pass_background_color, "#fce8f3"),
      ]);

      if (req.file) {
        await pool.query("UPDATE settings SET setting_value = ? WHERE setting_key = 'pass_artwork_draft'", [
          `/uploads/${req.file.filename}`,
        ]);
      } else if (req.body.remove_pass_artwork === "1") {
        await pool.query("UPDATE settings SET setting_value = '' WHERE setting_key = 'pass_artwork_draft'");
      }

      await writePassAudit(pool, req.session.admin.id, "pass_template_draft_saved", null, {
        fields: ["title", "subtitle", "accentColor", "backgroundColor", "artwork"],
      });
      publishedUploadsCache.expiresAt = 0;
      setFlash(req, "success", "Participant pass draft saved.");
      res.redirect("/admin#participant-pass-settings");
    } catch (error) {
      next(error);
    }
  }
);

app.post("/admin/pass-settings/publish", requireAdmin, async (req, res, next) => {
  try {
    for (const setting of PASS_SETTING_KEYS) {
      await pool.query(
        "UPDATE settings SET setting_value = (SELECT setting_value FROM settings WHERE setting_key = ?) WHERE setting_key = ?",
        [`${setting}_draft`, `${setting}_active`]
      );
    }
    await writePassAudit(pool, req.session.admin.id, "pass_template_published", null, {
      fields: PASS_SETTING_KEYS,
    });
    publishedUploadsCache.expiresAt = 0;
    setFlash(req, "success", "Participant pass published.");
    res.redirect("/admin#participant-pass-settings");
  } catch (error) {
    next(error);
  }
});

app.post("/admin/pass-settings/revert", requireAdmin, async (req, res, next) => {
  try {
    for (const setting of PASS_SETTING_KEYS) {
      await pool.query(
        "UPDATE settings SET setting_value = (SELECT setting_value FROM settings WHERE setting_key = ?) WHERE setting_key = ?",
        [`${setting}_active`, `${setting}_draft`]
      );
    }
    await writePassAudit(pool, req.session.admin.id, "pass_template_reverted", null, {
      fields: PASS_SETTING_KEYS,
    });
    publishedUploadsCache.expiresAt = 0;
    setFlash(req, "success", "Unpublished pass changes were reverted.");
    res.redirect("/admin#participant-pass-settings");
  } catch (error) {
    next(error);
  }
});

app.post("/admin/settings/publish", requireAdmin, async (req, res, next) => {
  try {
    await copyWebsiteSettings("draft", "active");
    setFlash(req, "success", "Site branding published to the home page.");
    res.redirect("/admin");
  } catch (error) {
    next(error);
  }
});

app.post("/admin/settings/revert", requireAdmin, async (req, res, next) => {
  try {
    await copyWebsiteSettings("active", "draft");
    setFlash(req, "success", "Unpublished draft changes were reverted.");
    res.redirect("/admin");
  } catch (error) {
    next(error);
  }
});

app.use((error, req, res, next) => {
  console.error(error);
  const isUploadValidationError =
    error instanceof multer.MulterError
    || /Uploaded images must|Pass logos must/.test(error.message || "");
  res.status(isUploadValidationError ? 400 : 500).render("error", {
    title: isUploadValidationError ? "Invalid image upload" : "Something went wrong",
    message: error.message || "Unexpected server error.",
  });
});

async function startServer() {
  await fs.mkdir(path.join(__dirname, "public", "uploads"), { recursive: true });
  await fs.mkdir(path.join(__dirname, "private", "pass-drafts"), { recursive: true });
  await initializeDatabase();
  await ensureSettingsTable();
  await ensureProblemBriefColumns();
  await ensureParticipantSelectionSupport();
  await ensureParticipantEmailColumns();
  await ensureParticipantNameColumn();
  await ensureAdminAccount();
  await syncDefaultProblemCatalog();
  await ensurePassesForExistingSelections();

  app.listen(PORT, () => {
    console.log(`Hackathon selection app running on http://localhost:${PORT}`);
  });
}

startServer().catch((error) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
