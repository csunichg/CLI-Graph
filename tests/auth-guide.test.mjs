// Reference-only help: test declared links and desktop navigation policy
// without launching vendor software, making network requests or reading keys.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {authenticationGuide} from '../ui/auth-guide.mjs';
test('four fixed vendor guides, no unknown ID or arbitrary URL injection',()=>{
 const expected={
  codex:'https://learn.chatgpt.com/docs/auth',
  dsh:'https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/index.md',
  'kimi-code':'https://www.kimi.com/code/docs/kimi-code-cli/guides/getting-started.html',
  'minimax-code':'https://github.com/MiniMax-AI/minimax-code#2-sign-in-or-bring-your-own-api-key'};
 for(const [id,url] of Object.entries(expected)){
  const g=authenticationGuide(id);assert.equal(g.url,url);assert.deepEqual(Object.keys(g),['url','account','key','check']);assert.ok(Object.isFrozen(g));for(const v of [g.account,g.key,g.check])assert.equal(typeof v,'string');
  // Both native desktop hosts must permit precisely these documented URLs.
  for(const f of ['collector/linux/desktop/desktop.py','collector/windows/desktop/Program.cs'])assert.ok(fs.readFileSync(f,'utf8').includes('"'+g.url+'"'),f+' missing approved help URL');
 }
 for(const id of ['constructor','__proto__','https://evil.test','codex?key=fake',''])assert.equal(authenticationGuide(id),null);
});
