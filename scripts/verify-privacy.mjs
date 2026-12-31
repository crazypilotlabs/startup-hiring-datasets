#!/usr/bin/env node
/**
 * Hard CI Privacy Gate for Backdoor AI Public Living Datasets.
 * Accepts an optional target directory argument (defaults to current working directory).
 * Fails non-zero if ANY scanned file leaks:
 *   1. Non-UTF8 byte sequences or suspicious control bytes
 *   2. Any raw "@" character (bare "@", internal addresses, Unicode emails, handles — zero allowlist;
 *      inside .github/workflows/*.yml ONLY the exact leading "uses: owner/repo@ref" token is stripped
 *      and the remainder of the line, including "# comments", is still scanned)
 *   3. Any obfuscated "@" ("%40", "&#64;", "&#x40;") or "mailto:" URI
 *   4. Any banned internal Backdoor database/outreach token (case-insensitive substring match)
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const BANNED_TOKENS = [
  "company_writes",
  "companywrites",
  "company_contacts",
  "companycontacts",
  "verified_contact",
  "verifiedcontact",
  "founder_replied",
  "founderreplied",
  "reply_week",
  "replyweek",
  "reply_rate",
  "replyrate",
  "other_people_wrote",
  "otherpeoplewrote",
  "writers_in_30d",
  "writersin30d",
  "dnc_addresses",
  "dncaddresses",
  "metadata.reports",
  "gmail_email",
  "gmailemail",
  "replied_domains",
  "replieddomains",
  "crowding",
  "mailbox_messages",
  "mailboxmessages",
  "send_claims",
  "sendclaims",
  "backdoor-outreach",
  "backdoor_outreach",
  "backdoor-accounts",
  "backdoor-user",
  "gmail_thread_id",
  "gmail_message_id",
  "contact_email",
  "estimatedsalary",
  "wagebenchmarks",
  "statefactor",
];

const MAILTO_RE = /mailto:/i;
const OBFUSCATED_AT_RE = /(?:%40|&#0*64;?|&#x0*40;?)/gi;
const RAW_AT_TOKEN_RE = /[^,\s"'<>()]*@[^,\s"'<>()]*/gu;
const SUSPICIOUS_CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u0080-\u009F\uFFFD]/g;
const WORKFLOW_USES_REF_RE =
  /^(\s*(?:-\s*)?)uses:\s+[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+@[A-Za-z0-9._-]+/;

const SKIP_DIRS = new Set([".git", "node_modules"]);
const SKIP_FILES = new Set(["scripts/verify-privacy.mjs"]);

function isWorkflowFile(relPath) {
  return relPath.startsWith(".github/workflows/") && /\.ya?ml$/i.test(relPath);
}

function walk(dir, root) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      files.push(...walk(full, root));
    } else {
      const rel = relative(root, full).replace(/\\/g, "/");
      if (!SKIP_FILES.has(rel)) files.push({ full, rel });
    }
  }
  return files;
}

const targetRoot = resolve(process.argv[2] || process.cwd());
const files = walk(targetRoot, targetRoot);
const violations = [];
const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

if (files.length === 0) {
  console.error("PRIVACY GATE FAILED: no files found in " + targetRoot);
  process.exit(1);
}

for (const { full, rel } of files) {
  const rawBytes = readFileSync(full);
  let content;
  try {
    content = utf8Decoder.decode(rawBytes);
  } catch {
    violations.push({ file: rel, rule: "invalid_encoding", match: "non-utf8 bytes" });
    continue;
  }

  for (const m of content.matchAll(SUSPICIOUS_CONTROL_RE)) {
    const code = m[0].charCodeAt(0);
    violations.push({
      file: rel,
      rule: "control_bytes",
      match: "0x" + code.toString(16).padStart(2, "0"),
    });
    break;
  }

  const lower = content.toLowerCase();
  for (const token of BANNED_TOKENS) {
    if (lower.includes(token)) {
      violations.push({ file: rel, rule: "banned_internal_token", match: token });
    }
  }

  if (MAILTO_RE.test(content)) {
    violations.push({ file: rel, rule: "mailto", match: "mailto:" });
  }

  for (const m of content.matchAll(OBFUSCATED_AT_RE)) {
    violations.push({ file: rel, rule: "obfuscated_at", match: m[0] });
    break;
  }

  const atScanContent = isWorkflowFile(rel)
    ? content
        .split(/\r?\n/)
        .map((line) => line.replace(WORKFLOW_USES_REF_RE, "$1"))
        .join("\n")
    : content;

  for (const m of atScanContent.matchAll(RAW_AT_TOKEN_RE)) {
    violations.push({ file: rel, rule: "raw_at", match: m[0] || "@" });
    break;
  }
}

if (violations.length > 0) {
  console.error("PRIVACY GATE FAILED with " + violations.length + " violation(s):");
  for (const v of violations) {
    console.error("  [" + v.rule + "] " + v.file + " -> " + v.match);
  }
  process.exit(1);
}

console.log("PRIVACY GATE PASSED (" + files.length + " files verified clean in " + targetRoot + ").");
