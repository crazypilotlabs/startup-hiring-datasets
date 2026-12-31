#!/usr/bin/env node
/**
 * Daily Living Dataset Refresh Script for Backdoor AI Public Datasets.
 * Writes refreshed CSV and Markdown files ONLY to the target staging directory ("--out <dir>").
 * Refreshes ALL 3 datasets from public Backdoor AI endpoints:
 *   1. us-everify-h1b-startups-hiring/
 *   2. remote-startups-hiring-from-india/
 *   3. recently-funded-startups-hiring/
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const argVal = (name, fallback) => {
  const idx = process.argv.indexOf(name);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
};

const outDir = resolve(argVal("--out", ""));
if (!argVal("--out", "")) {
  console.error("Usage: node scripts/refresh-datasets.mjs --out <staging-dir>");
  process.exit(1);
}

const SITE_URL = (process.env.SITE_URL || "https://backdoorai.app").replace(/\/+$/, "");
const JOBS_API_URL = (process.env.JOBS_API_URL || "https://jobs-api.backdoorai.app").replace(/\/+$/, "");
const ORIGIN_SECRET = (process.env.ORIGIN_SECRET || "").trim();
const AS_OF = new Date().toISOString().slice(0, 10);

const NON_STARTUP_TLD_RE = /\.(?:edu|gov|mil)(?:\.[a-z]{2})?$/i;
const NON_STARTUP_NAME_RE =
  /\b(university|college|school district|hospital|medical center|health system|county of|city of|state of|department of|staffing|recruiting|consulting|consultancy|partners lp|capital management|asset management|investment management|investment corporation|investment partners|investments\b|venture partners|ventures\b|private equity|wealth manag\w*|family office|hedge fund|capital partners|equity partners|properties\b|realty|securities|bank of|bancorp|financial services|insurance|semiconductors?|technologies ltd|communications inc|motors|aerospace|pharmaceuticals|biosciences inc|therapeutics|biopharma|pharma\b|holdings)\b/i;

const REMOTE_RE = /\bremote\b/i;
const INDIA_RE = /\bindia\b|\bbengaluru\b|\bbangalore\b|\bhyderabad\b|\bmumbai\b|\bdelhi\b|\bpune\b|\bgurugram\b|\bnoida\b|\bchennai\b/i;
const WORLDWIDE_RE = /\b(?:worldwide|anywhere|global)\b/i;
const APAC_RE = /\b(?:apac|asia[\s-]pacific)\b/i;
const ONSITE_OR_HYBRID_RE = /\b(?:on-?site|in-?office|hybrid)\b/i;
const EXCLUDE_LIST_INDIA_RE = /\b(?:except(?:\s+for)?|excluding|excludes?|outside(?:\s+of)?)(?:\s*[:\-–—/]\s*|\s+)(?:[^.;()]*?\b)?india\b/i;
const DIRECT_NEG_INDIA_RE = /\b(?:(?:not(?:\s+(?:in|open\s+to|available\s+in|hiring\s+in|accepting\s+from))?|no(?:\s+(?:hiring\s+in|applicants\s+from))?)(?:\s*[:\-–—/]\s*|\s+)|ex\s*[-–—:]\s*)(?:(?:[a-z]+(?:\s*,\s*|\s+(?:and|or|\/|&)\s+)){0,4})?india\b/i;
const INDIA_EXCLUDED_AFTER_RE = /\bindia\b[^.;()]{0,24}\b(?:excluded|not\s+(?:eligible|supported|available|accepted|included|open))\b/i;
const NON_INDIA_ONLY_RE = /\b(?:u\.?s\.?a?\.?|united\s+states|north\s+america|americas?|europe(?:an\s+union)?|eu|eea|u\.?k\.?|united\s+kingdom|emea|latam|latin\s+america|south\s+america|canada|australia|anz|new\s+zealand|singapore|japan|germany|france|spain|netherlands|brazil|mexico|us\s*(?:\/|&|and|or)\s*canada|us\s*(?:\/|&|and|or)\s*eu|us\s*(?:\/|&|and|or)\s*uk)(?:\s*[-–—:/]\s*|\s+)only\b/i;
const ONLY_IN_NON_INDIA_RE = /\b(?:(?:only\s+(?:in|from)|must\s+(?:be\s+(?:based|located)\s+in|reside\s+in))(?:\s*[:\-–—]\s*|\s+)|only\s*:\s*)(?:the\s+)?(?:u\.?s\.?a?\.?|united\s+states|north\s+america|americas?|europe(?:an\s+union)?|eu|eea|u\.?k\.?|united\s+kingdom|emea|latam|latin\s+america|canada|australia|anz)\b/i;

function normalizeDomain(raw) {
  return String(raw || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] || "";
}

function isClean(name, domain) {
  const n = String(name || "").trim();
  const d = normalizeDomain(domain);
  if (!n || NON_STARTUP_NAME_RE.test(n)) return false;
  if (d && NON_STARTUP_TLD_RE.test(d)) return false;
  return true;
}

function classifyIndiaRemote(whereRaw, remotePolicy = "remote_ok") {
  const where = String(whereRaw || "").trim();
  if (EXCLUDE_LIST_INDIA_RE.test(where) || DIRECT_NEG_INDIA_RE.test(where) || INDIA_EXCLUDED_AFTER_RE.test(where)) return null;
  if (NON_INDIA_ONLY_RE.test(where) || ONLY_IN_NON_INDIA_RE.test(where)) return null;
  if (ONSITE_OR_HYBRID_RE.test(where) && !REMOTE_RE.test(where)) return null;
  const isRemote = REMOTE_RE.test(where) || remotePolicy === "remote_only";
  if (INDIA_RE.test(where) && isRemote) return "Remote (India)";
  if (WORLDWIDE_RE.test(where) && (isRemote || remotePolicy === "remote_ok")) return "Worldwide Remote";
  if (APAC_RE.test(where) && isRemote) return "APAC Remote (India Eligible)";
  return null;
}

function escCsv(v) {
  const s = String(v ?? "").replace(/\r?\n/g, " ").trim();
  return /[",]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function escMd(v) {
  return String(v ?? "").replace(/\r?\n/g, " ").replace(/\|/g, "/").trim();
}

function stripTags(raw) {
  return String(raw || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&middot;/g, "·")
    .replace(/\s+/g, " ")
    .trim();
}

function matchUrl(slug, jobId) {
  return jobId
    ? SITE_URL + "/match?job=" + encodeURIComponent(jobId)
    : SITE_URL + "/match?company=" + encodeURIComponent(slug);
}

function extractJobId(fragment) {
  const m = /\/match\?[^"'\s<>]*\bjob=([^&"'\s<>#]+)/i.exec(fragment);
  if (m && m[1]) {
    try {
      return decodeURIComponent(m[1]).trim() || null;
    } catch {
      return m[1].trim() || null;
    }
  }
  const attr = /\bdata-job-id\s*=\s*["']([^"']+)["']/i.exec(fragment);
  return attr && attr[1] ? attr[1].trim() : null;
}

function collectHtmlJobIds(html, bySlug) {
  if (!html) return;
  const artRe = /<article\b[^>]*\bdata-job-id\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/article>/gi;
  for (const m of html.matchAll(artRe)) {
    const body = m[2] || "";
    const sm = /href\s*=\s*["']\/startups\/([a-z0-9-]+)["']/i.exec(body);
    if (!sm) continue;
    const slug = sm[1].trim();
    const jobId = extractJobId(body) || m[1].trim() || null;
    if (slug && jobId && !bySlug.has(slug)) bySlug.set(slug, jobId);
  }
  const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  for (const m of html.matchAll(rowRe)) {
    const tr = m[1] || "";
    const sm = /href\s*=\s*["']\/startups\/([a-z0-9-]+)["']/i.exec(tr);
    if (!sm) continue;
    const slug = sm[1].trim();
    const jobId = extractJobId(tr);
    if (slug && jobId && !bySlug.has(slug)) bySlug.set(slug, jobId);
  }
}

function writeOut(relPath, content) {
  const dest = join(outDir, relPath);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, content, "utf8");
}

async function fetchJson(url, extraHeaders = {}) {
  try {
    const res = await fetch(url, {
      headers: { accept: "application/json", ...extraHeaders },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchHtml(url) {
  try {
    const res = await fetch(url, {
      headers: { accept: "text/html" },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

const secretHeaders = ORIGIN_SECRET ? { "x-backdoor-origin-secret": ORIGIN_SECRET } : {};

// Pre-fetch live Worker JSON + HTML job indexes so visa/remote/funded rows preserve verified /match?job=<id> links.
const liveJobIdBySlug = new Map();
const liveJobIdByDomain = new Map();

const liveJobsPayload = await fetchJson(JOBS_API_URL + "/api/jobs", secretHeaders);
const liveJobs = Array.isArray(liveJobsPayload) ? liveJobsPayload : Array.isArray(liveJobsPayload?.jobs) ? liveJobsPayload.jobs : [];
for (const j of liveJobs) {
  const jobId = String(j?.featuredJobId || j?.jobId || j?.id || "").trim();
  const slug = String(j?.employerSlug || "").trim();
  const domain = normalizeDomain(j?.domain);
  if (jobId && slug && !liveJobIdBySlug.has(slug)) liveJobIdBySlug.set(slug, jobId);
  if (jobId && domain && !liveJobIdByDomain.has(domain)) liveJobIdByDomain.set(domain, jobId);
}

const h1bHtml = await fetchHtml(SITE_URL + "/h1b-startups");
collectHtmlJobIds(h1bHtml, liveJobIdBySlug);

// 1. Refresh US E-Verify, H-1B & PERM Startups dataset (strictly separated federal columns)
const visaPayload =
  (await fetchJson(SITE_URL + "/api/visa-index")) ||
  (await fetchJson(JOBS_API_URL + "/api/visa-index", secretHeaders));

const visaRows = [];
if (visaPayload && Array.isArray(visaPayload.startups)) {
  const defaultAsOf = String(visaPayload?.generatedAt || AS_OF).slice(0, 10);
  const uscisAsOf = String(visaPayload?.sources?.uscisH1bAsOf || defaultAsOf).slice(0, 10);
  const dolLcaAsOf = String(visaPayload?.sources?.dolLcaAsOf || defaultAsOf).slice(0, 10);
  const dolPermAsOf = String(visaPayload?.sources?.dolPermAsOf || defaultAsOf).slice(0, 10);
  const eVerifyAsOf = String(visaPayload?.sources?.eVerifyAsOf || defaultAsOf).slice(0, 10);
  for (const s of visaPayload.startups) {
    if (!s || !isClean(s.name, s.domain)) continue;
    const uscisH1bApprovals = Number(s.uscisApprovals || 0);
    const dolLcaFilings = Number(s.lcaFilings || 0);
    const eVerifyEnrolled = Boolean(s.eVerify);
    const dolPermFilings = Number(s.permFilings || 0);
    if (uscisH1bApprovals <= 0 && dolLcaFilings <= 0 && !eVerifyEnrolled && dolPermFilings <= 0) continue;
    const slug = (s.employerSlug || String(s.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "startup");
    const domain = normalizeDomain(s.domain);
    const directJobId = String(s.featuredJobId || s.jobId || s.topJobId || "").trim();
    const jobId = directJobId || liveJobIdBySlug.get(slug) || (domain ? liveJobIdByDomain.get(domain) : null) || null;
    visaRows.push({
      name: String(s.name).trim(),
      slug,
      domain,
      city: String(s.hqCity || "").trim(),
      state: String(s.hqState || "").trim(),
      hiringStates: Array.isArray(s.hiringStates) ? s.hiringStates.filter(Boolean) : [],
      uscisH1bApprovals,
      uscisNewHires: Number(s.uscisNewEmployment || 0),
      uscisTransfers: Number(s.uscisTransfers || 0),
      uscisAsOf,
      dolLcaFilings,
      dolLcaEntryLevel: Number(s.lcaEntryLevel || 0),
      dolLcaAsOf,
      dolPermFilings,
      dolPermAsOf,
      eVerifyEnrolled,
      eVerifyAsOf,
      roles: Array.isArray(s.roles) ? s.roles.filter(Boolean) : [],
      jobId,
    });
  }
}

if (visaRows.length > 0) {
  const header = "name,slug,domain,city,state,hiring_states,uscis_h1b_approvals,uscis_new_hires,uscis_transfers,uscis_as_of,dol_lca_filings,dol_lca_entry_level,dol_lca_as_of,dol_perm_filings,dol_perm_as_of,e_verify_enrolled,e_verify_as_of,roles,backdoor_profile_url,match_url";
  const csv = [
    header,
    ...visaRows.map((r) => [
      r.name, r.slug, r.domain, r.city, r.state, r.hiringStates.join("; "),
      r.uscisH1bApprovals, r.uscisNewHires, r.uscisTransfers, r.uscisAsOf,
      r.dolLcaFilings, r.dolLcaEntryLevel, r.dolLcaAsOf,
      r.dolPermFilings, r.dolPermAsOf, r.eVerifyEnrolled, r.eVerifyAsOf,
      r.roles.join("; "), SITE_URL + "/startups/" + r.slug, matchUrl(r.slug, r.jobId),
    ].map(escCsv).join(",")),
  ].join("\n") + "\n";
  writeOut("us-everify-h1b-startups-hiring/data.csv", csv);

  const tableRows = visaRows.slice(0, 25).map((r) =>
    "| [" + escMd(r.name) + "](" + SITE_URL + "/startups/" + r.slug + ") | " +
    escMd([r.city, r.state].filter(Boolean).join(", ")) + " | " +
    r.uscisH1bApprovals + " | " + r.dolLcaFilings + " | " + (r.eVerifyEnrolled ? "Yes" : "No") + " | " +
    r.dolPermFilings + " | [Match](" + matchUrl(r.slug, r.jobId) + ") |"
  ).join("\n");
  writeOut(
    "us-everify-h1b-startups-hiring/README.md",
    "# US E-Verify, H-1B & Green Card (PERM) Startups Hiring\n\n" +
    "- **Rows**: " + visaRows.length.toLocaleString("en-US") + " clean startup employers\n" +
    "- **Last synced**: " + AS_OF + "\n" +
    "- **Interactive tools**: [Backdoor Visa Check](" + SITE_URL + "/visa-check) · [H-1B Startups](" + SITE_URL + "/h1b-startups)\n" +
    "- **Data file**: [data.csv](./data.csv)\n\n" +
    "## Top Verified Startups\n\n" +
    "| Startup | HQ | USCIS H-1B Approvals | DOL LCA Filings | E-Verify | DOL PERM | Match |\n| --- | --- | ---: | ---: | :---: | ---: | --- |\n" +
    tableRows + "\n"
  );
}

// 2. Refresh Remote Startups Hiring from India dataset
const remoteBySlug = new Map();
const remotePages = [SITE_URL + "/remote-jobs/india", SITE_URL + "/remote-jobs/india/software-engineer"];
for (const pageUrl of remotePages) {
  const html = await fetchHtml(pageUrl);
  if (!html) continue;
  const re = /<article\b[^>]*\bdata-job-id\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/article>/gi;
  for (const m of html.matchAll(re)) {
    const body = m[2] || "";
    const sm = /href\s*=\s*["']\/startups\/([a-z0-9-]+)["'][^>]*>([^<]+)<\/a>/i.exec(body);
    if (!sm) continue;
    const slug = sm[1].trim();
    const name = stripTags(sm[2]);
    if (!isClean(name, "")) continue;
    const titleM = /<h3[^>]*>([\s\S]*?)<\/h3>/i.exec(body);
    const title = titleM ? stripTags(titleM[1]) : "";
    const metaM = /<div\s+class=["']cs["'][^>]*>([\s\S]*?)<\/div>/i.exec(body);
    const badgeM = /data-eligibility-badge=["']1["'][^>]*>([^<]+)<\/span>/i.exec(body);
    const elig = classifyIndiaRemote([badgeM ? stripTags(badgeM[1]) : "", metaM ? stripTags(metaM[1]) : ""].filter(Boolean).join(" · "), "remote_ok");
    if (!elig) continue;
    const jobId = extractJobId(body) || m[1].trim() || null;
    const prev = remoteBySlug.get(slug);
    if (!prev) {
      remoteBySlug.set(slug, { name, slug, domain: "", stage: "unknown", hqLocation: "", remotePolicy: "remote_ok", remoteEligibility: elig, industries: [], openings: title ? [title] : [], jobId });
    } else {
      if (title) prev.openings.push(title);
      if (!prev.jobId && jobId) prev.jobId = jobId;
    }
  }
}

for (const j of liveJobs) {
  const jobId = String(j?.featuredJobId || j?.jobId || j?.id || "").trim();
  const name = String(j?.employerName || "").trim();
  const slug = String(j?.employerSlug || "").trim();
  if (!jobId || !name || !slug || !isClean(name, j?.domain)) continue;
  const elig = classifyIndiaRemote(j?.locationLabel || "", String(j?.remotePolicy || "unknown"));
  if (!elig) continue;
  const prev = remoteBySlug.get(slug);
  if (!prev) {
    remoteBySlug.set(slug, {
      name, slug, domain: String(j?.domain || ""), stage: String(j?.stage || "unknown"),
      hqLocation: String(j?.hqLocation || ""), remotePolicy: String(j?.remotePolicy || "remote_ok"),
      remoteEligibility: elig, industries: Array.isArray(j?.industries) ? j.industries : [],
      openings: j?.title ? [String(j.title)] : [], jobId,
    });
  } else {
    if (j?.title) prev.openings.push(String(j.title));
    if (!prev.jobId) prev.jobId = jobId;
  }
}

const remoteRows = [...remoteBySlug.values()];
if (remoteRows.length > 0) {
  const header = "name,slug,domain,stage,hq_location,remote_policy,remote_eligibility,industries,open_roles_count,sample_openings,backdoor_profile_url,match_url";
  const csv = [
    header,
    ...remoteRows.map((r) => [
      r.name, r.slug, r.domain, r.stage, r.hqLocation, r.remotePolicy, r.remoteEligibility,
      r.industries.join("; "), Math.max(1, r.openings.length), [...new Set(r.openings)].slice(0, 5).join("; "),
      SITE_URL + "/startups/" + r.slug, matchUrl(r.slug, r.jobId),
    ].map(escCsv).join(",")),
  ].join("\n") + "\n";
  writeOut("remote-startups-hiring-from-india/data.csv", csv);

  const tableRows = remoteRows.slice(0, 25).map((r) =>
    "| [" + escMd(r.name) + "](" + SITE_URL + "/startups/" + r.slug + ") | " +
    escMd(r.remoteEligibility) + " | " + Math.max(1, r.openings.length) + " | " +
    escMd([...new Set(r.openings)].slice(0, 2).join("; ")) + " | [Match](" + matchUrl(r.slug, r.jobId) + ") |"
  ).join("\n");
  writeOut(
    "remote-startups-hiring-from-india/README.md",
    "# Remote Startups Hiring from India\n\n" +
    "- **Rows**: " + remoteRows.length.toLocaleString("en-US") + " actively hiring startups\n" +
    "- **Last synced**: " + AS_OF + "\n" +
    "- **Interactive directory**: [Remote SWE Jobs Open to India](" + SITE_URL + "/remote-jobs/india/software-engineer)\n" +
    "- **Data file**: [data.csv](./data.csv)\n\n" +
    "## Top Remote Startups Open to India\n\n" +
    "| Startup | Eligibility | Open Roles | Sample Openings | Match |\n| --- | --- | ---: | --- | --- |\n" +
    tableRows + "\n"
  );
}

// 3. Refresh Recently Funded Startups Hiring dataset
const fundedBySlug = new Map();
const fundingHtml = await fetchHtml(SITE_URL + "/funding");
if (fundingHtml) {
  const cardJobs = new Map();
  const artRe = /<article\b[^>]*\bdata-job-id\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/article>/gi;
  for (const m of fundingHtml.matchAll(artRe)) {
    const body = m[2] || "";
    const sm = /href\s*=\s*["']\/startups\/([a-z0-9-]+)["'][^>]*>([^<]+)<\/a>/i.exec(body);
    if (!sm) continue;
    const slug = sm[1].trim();
    const titleM = /<h3[^>]*>([\s\S]*?)<\/h3>/i.exec(body);
    const title = titleM ? stripTags(titleM[1]) : "";
    const jobId = extractJobId(body) || m[1].trim() || null;
    const info = cardJobs.get(slug) || { jobId: null, openings: [] };
    if (!info.jobId && jobId) info.jobId = jobId;
    if (title) info.openings.push(title);
    cardJobs.set(slug, info);
  }
  const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  for (const m of fundingHtml.matchAll(rowRe)) {
    const tr = m[1] || "";
    const cells = [...tr.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => c[1] || "");
    if (cells.length < 4) continue;
    const sm = /href\s*=\s*["']\/startups\/([a-z0-9-]+)["'][^>]*>([^<]+)<\/a>/i.exec(cells[0]);
    if (!sm) continue;
    const slug = sm[1].trim();
    const name = stripTags(sm[2]);
    if (!isClean(name, "")) continue;
    const openMatch = /(\d+)\s+open/i.exec(stripTags(cells[6] || ""));
    const info = cardJobs.get(slug);
    const jobId = extractJobId(tr) || (info ? info.jobId : null);
    const openRolesCount = Math.max(openMatch ? Number(openMatch[1]) : 0, info ? info.openings.length : 0, jobId ? 1 : 0);
    if (openRolesCount <= 0) continue;
    fundedBySlug.set(slug, {
      name, slug, domain: "", stage: stripTags(cells[1] || "") || "funded",
      fundingAmount: stripTags(cells[2] || ""), lastFundedDate: stripTags(cells[3] || ""),
      hqLocation: "", remotePolicy: "unknown", industries: [], openRolesCount,
      openings: info ? [...info.openings] : [], jobId,
    });
  }
}

for (const j of liveJobs) {
  const jobId = String(j?.featuredJobId || j?.jobId || j?.id || "").trim();
  const name = String(j?.employerName || "").trim();
  const slug = String(j?.employerSlug || "").trim();
  if (!jobId || !name || !slug || !isClean(name, j?.domain)) continue;
  if (!j?.lastFundedDate && !j?.fundingAmount) continue;
  const prev = fundedBySlug.get(slug);
  if (!prev) {
    fundedBySlug.set(slug, {
      name, slug, domain: String(j?.domain || ""), stage: String(j?.stage || "funded"),
      fundingAmount: String(j?.fundingAmount || ""), lastFundedDate: String(j?.lastFundedDate || ""),
      hqLocation: String(j?.hqLocation || ""), remotePolicy: String(j?.remotePolicy || "unknown"),
      industries: Array.isArray(j?.industries) ? j.industries : [],
      openRolesCount: 1, openings: j?.title ? [String(j.title)] : [], jobId,
    });
  } else {
    if (j?.title) prev.openings.push(String(j.title));
    if (!prev.jobId) prev.jobId = jobId;
  }
}

const fundedRows = [...fundedBySlug.values()];
if (fundedRows.length > 0) {
  const header = "name,slug,domain,stage,funding_amount,last_funded_date,hq_location,remote_policy,industries,open_roles_count,sample_openings,backdoor_profile_url,match_url";
  const csv = [
    header,
    ...fundedRows.map((r) => [
      r.name, r.slug, r.domain, r.stage, r.fundingAmount, r.lastFundedDate,
      r.hqLocation, r.remotePolicy, r.industries.join("; "), Math.max(r.openRolesCount, r.openings.length),
      [...new Set(r.openings)].slice(0, 5).join("; "),
      SITE_URL + "/startups/" + r.slug, matchUrl(r.slug, r.jobId),
    ].map(escCsv).join(",")),
  ].join("\n") + "\n";
  writeOut("recently-funded-startups-hiring/data.csv", csv);

  const tableRows = fundedRows.slice(0, 25).map((r) =>
    "| [" + escMd(r.name) + "](" + SITE_URL + "/startups/" + r.slug + ") | " +
    escMd(r.stage) + " | " + escMd(r.fundingAmount) + " | " + escMd(r.lastFundedDate) + " | " +
    Math.max(r.openRolesCount, r.openings.length) + " | [Match](" + matchUrl(r.slug, r.jobId) + ") |"
  ).join("\n");
  writeOut(
    "recently-funded-startups-hiring/README.md",
    "# Recently Funded Startups Hiring\n\n" +
    "- **Rows**: " + fundedRows.length.toLocaleString("en-US") + " funded startups with open roles\n" +
    "- **Last synced**: " + AS_OF + "\n" +
    "- **Interactive directory**: [Recently Funded Startups Hiring](" + SITE_URL + "/funding)\n" +
    "- **Data file**: [data.csv](./data.csv)\n\n" +
    "## Recently Funded Startups\n\n" +
    "| Startup | Stage | Funding | Announced | Open Roles | Match |\n| --- | --- | --- | --- | ---: | --- |\n" +
    tableRows + "\n"
  );
}

console.log(
  "Staged daily refresh (" + AS_OF + "): visa=" + visaRows.length +
  ", remote_india=" + remoteRows.length + ", funded=" + fundedRows.length
);
