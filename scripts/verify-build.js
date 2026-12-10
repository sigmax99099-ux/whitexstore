import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { execFileSync } from 'child_process';

const ROOT = process.cwd();
const JS_DIRS = ['api', 'lib', 'services', 'server', 'public/assets/js'];
const REQUIRED_FILES = [
  'vercel.json',
  'package.json',
  'api/index.js',
  'public/index.html',
  'public/assets/css/style.css',
  'public/assets/css/prism-ui.css',
  'server/security/verify.js'
];
const RUNTIME_DB_DIRS = ['api', 'lib', 'services', 'server'];
const FORBIDDEN_DB_PATTERNS = [/\bDROP\s+TABLE\b/i, /\bTRUNCATE\s+TABLE\b/i];

function collectJsFiles(dirRel) {
  const full = path.join(ROOT, dirRel);
  if (!fs.existsSync(full)) return [];
  const results = [];
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    const rel = path.join(dirRel, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectJsFiles(rel));
    } else if (entry.isFile() && entry.name.endsWith('.js') && !entry.name.endsWith('.min.js')) {
      results.push(rel);
    }
  }
  return results;
}

let failures = 0;

for (const reqFile of REQUIRED_FILES) {
  if (!fs.existsSync(path.join(ROOT, reqFile))) {
    console.error(`[verify] Missing required file: ${reqFile}`);
    failures++;
  }
}

const jsFiles = ['dev-server.js', ...JS_DIRS.flatMap(collectJsFiles)];
for (const file of jsFiles) {
  try {
    execFileSync(process.execPath, ['--check', path.join(ROOT, file)], { stdio: 'pipe' });
  } catch (err) {
    console.error(`[verify] Syntax check failed in ${file}:`, err.stderr?.toString() || err.message);
    failures++;
  }
}

for (const dir of RUNTIME_DB_DIRS) {
  for (const file of collectJsFiles(dir)) {
    const content = fs.readFileSync(path.join(ROOT, file), 'utf-8');
    for (const pat of FORBIDDEN_DB_PATTERNS) {
      if (pat.test(content)) {
        console.error(`[verify] Unsafe database statement (${pat}) found in runtime file: ${file}`);
        failures++;
      }
    }
  }
}

const htmlFiles = fs.existsSync(path.join(ROOT, 'public'))
  ? fs.readdirSync(path.join(ROOT, 'public')).filter((f) => f.endsWith('.html'))
  : [];

for (const file of htmlFiles) {
  const htmlPath = path.join(ROOT, 'public', file);
  const html = fs.readFileSync(htmlPath, 'utf-8');
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
  scripts.forEach((match, idx) => {
    try {
      new vm.Script(match[1], { filename: `public/${file}#script-${idx}` });
    } catch (err) {
      console.error(`[verify] Inline JS syntax check failed in public/${file}#script-${idx}:`, err.message);
      failures++;
    }
  });
}

if (failures > 0) {
  console.error(`[verify] Failed with ${failures} error(s). Deployment aborted to protect production.`);
  process.exit(1);
}

console.log(`[verify] Checked ${jsFiles.length} JS files, ${htmlFiles.length} HTML files, and ${REQUIRED_FILES.length} core assets: OK (DB safe).`);
