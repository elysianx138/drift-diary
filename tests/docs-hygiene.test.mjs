import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

function readDoc(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function lineCount(text) {
  return text.split(/\r?\n/).length;
}

/**
 * Extract repo-relative file/dir paths from Markdown links and inline code spans
 * so dead references fail CI immediately (Living Documentation gate).
 */
function extractRepoPaths(markdown) {
  const paths = new Set();

  // 1. Markdown links: [label](./path/to/file) or [label](path/to/file)
  const linkRe = /\[[^\]]*\]\(([^)]+)\)/g;
  let m;
  while ((m = linkRe.exec(markdown)) !== null) {
    const raw = m[1].trim().split('#')[0];
    if (!raw || /^(?:https?:|mailto:|#)/.test(raw)) continue;
    paths.add(raw.replace(/^\.\//, ''));
  }

  // 2. Inline code spans pointing to known repo roots (skip globs/placeholders)
  const codeRe = /`((?:\.github|src|docs|scripts|tests|public)\/[A-Za-z0-9._/-]+)`/g;
  while ((m = codeRe.exec(markdown)) !== null) {
    const raw = m[1].trim();
    if (raw.includes('*') || raw.includes('<') || raw.includes('{')) continue;
    if (raw.includes('NNNN')) continue;
    paths.add(raw);
  }

  return [...paths].sort();
}

test('core living docs stay within strict Context Engineering line budgets', () => {
  const budgets = [
    ['README.md', 160],
    ['HANDOFF_DEV.md', 130],
    ['ARCHITECTURE.md', 130],
    ['docs/DOCS_STANDARD.md', 90],
  ];

  for (const [rel, maxLines] of budgets) {
    const count = lineCount(readDoc(rel));
    assert.ok(count <= maxLines, `${rel} exceeded line budget: ${count} > ${maxLines}`);
  }
});

test('all repo file and directory paths referenced in core docs exist on disk', () => {
  const docs = [
    'README.md',
    'HANDOFF_DEV.md',
    'ARCHITECTURE.md',
    'docs/DOCS_STANDARD.md',
  ];

  const missing = [];
  for (const doc of docs) {
    const text = readDoc(doc);
    for (const ref of extractRepoPaths(text)) {
      const full = path.join(ROOT, ref);
      if (!fs.existsSync(full)) {
        missing.push(`${doc} -> ${ref}`);
      }
    }
  }

  assert.deepEqual(missing, [], `Dead path references found in docs:\n${missing.join('\n')}`);
});

test('core docs contain zero stale legacy paths or personal machine references', () => {
  const docs = ['README.md', 'HANDOFF_DEV.md', 'ARCHITECTURE.md', 'docs/DOCS_STANDARD.md'];
  const banned = [
    'Desktop\\月光小镇',
    '_backup/phase1',
    '_backup/phase3-blocks',
    '43c66df',
    'C:\\Users\\',
    'c:\\Users\\',
  ];

  for (const doc of docs) {
    const text = readDoc(doc);
    for (const needle of banned) {
      assert.equal(
        text.includes(needle),
        false,
        `${doc} contains stale/banned reference "${needle}"`,
      );
    }
  }
});

test('README.md, HANDOFF_DEV.md, and PR template contain required high-bar sections', () => {
  const readme = readDoc('README.md');
  assert.match(readme, /## Highlights/);
  assert.match(readme, /## Quickstart/);
  assert.match(readme, /## Agent Quick Index/);
  assert.match(readme, /elysianx138\.github\.io\/drift-diary/);

  const handoff = readDoc('HANDOFF_DEV.md');
  assert.match(handoff, /## 1\. Current State Snapshot/);
  assert.match(handoff, /## 2\. Intent → Target Files Routing Table/);
  assert.match(handoff, /## 3\. Mandatory Verification Gate/);
  assert.match(handoff, /## 4\. Release & Packaging Playbook/);
  assert.match(handoff, /docs\/DOCS_STANDARD\.md/);

  const prTemplate = readDoc('.github/pull_request_template.md');
  assert.match(prTemplate, /## Review Mode/);
  assert.match(prTemplate, /## Context Map/);
  assert.match(prTemplate, /## Docs-Sync Definition of Done/);
});
