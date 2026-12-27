/**
 * EU AI Act Art. 50: Omi, the avatar agents and the live-call avatar must say they are AI in the UI.
 * Run: node scripts/test-ai-disclosure.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

const { outputText } = ts.transpileModule(read('src/lib/ai-disclosure.ts'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
});
const lib = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);

const omi = read('src/components/platform/ClientAiAssistant.tsx');
const avatars = read('src/components/platform/ConversationalAvatarPanel.tsx');
const live = read('src/components/platform/LiveCallPanel.tsx');
const disclosure = read('src/components/platform/AiDisclosure.tsx');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

test('disclosure text says AI and not a human', () => {
  assert.match(lib.AI_DISCLOSURE_TEXT, /\bAI\b/);
  assert.match(lib.AI_DISCLOSURE_TEXT, /not a human/);
  assert.match(disclosure, /AI_DISCLOSURE_TEXT/);
  assert.match(disclosure, /role="note"/);
});

test('aiAgentLabel marks avatar names as AI once', () => {
  assert.equal(lib.aiAgentLabel('Mila'), 'Mila (AI)');
  assert.equal(lib.aiAgentLabel('Omi AI'), 'Omi AI');
  assert.equal(lib.aiAgentLabel(''), 'Assistant (AI)');
});

test('Omi chat shows the AI badge and notice before the first message', () => {
  assert.match(omi, /<AiBadge \/>/);
  const notice = omi.indexOf('<AiDisclosureNotice');
  const messages = omi.indexOf('{messages.map(');
  assert.ok(notice > 0 && notice < messages, 'notice must render above the transcript');
  assert.doesNotMatch(omi, /'OMI · Omni business assistant'/);
});

test('avatar picker and chat label every agent as AI', () => {
  assert.ok((avatars.match(/<AiBadge \/>/g) ?? []).length >= 2, 'scene and picker cards need the AI badge');
  assert.match(avatars, /<AiDisclosureNotice/);
  assert.match(avatars, /Chat with \{aiAgentLabel\(agent\?\.name\)\}/);
  assert.doesNotMatch(avatars, /'Support team'|'Sales team'/);
});

test('live-call avatar panel discloses AI in heading, notice and transcript', () => {
  assert.match(live, /<AiBadge \/>/);
  assert.match(live, /<AiDisclosureNotice/);
  assert.match(live, /Mila \(AI assistant\)/);
  assert.match(live, /m\.role === 'user' \? 'You' : AI_AGENT/);
  assert.doesNotMatch(live, /\? 'You' : 'Mila'/);
});

console.log(`\n${passed} passed`);
