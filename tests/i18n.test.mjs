import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {LANGUAGE_KEY,validLocale,readLocale,persistLocale,translate} from '../ui/i18n.mjs';
import enStatic from '../ui/locales/en-static.mjs';
test('locale preference defaults to Chinese; only an explicit valid choice is stored',()=>{
 const values=new Map(),storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
 assert.equal(readLocale(storage),'zh-CN');assert.equal(values.size,0);assert.equal(validLocale('untrusted'),'zh-CN');
 assert.equal(persistLocale(storage,'en'),true);assert.equal(values.get(LANGUAGE_KEY),'en');assert.equal(readLocale(storage),'en');
 assert.equal(persistLocale(storage,'zh-CN'),true);assert.equal(readLocale(storage),'zh-CN');
 assert.equal(readLocale({getItem(){throw Error();}}),'zh-CN');assert.equal(persistLocale(null,'en'),false);
});
test('English translation is exact and authored; unknown keys and data are not modified',()=>{
 for(const [k,v] of Object.entries(enStatic)){assert.equal(translate('en',k),v);assert.equal(translate('zh-CN',k),k);assert.equal(/[\u3400-\u9fff]/.test(v),false);}
 assert.equal(translate('en','等待审批'),'Awaiting approval');assert.equal(translate('en','账号配置：未核实'),'Account setup: unverified');assert.equal(translate('en','我自己的项目 / unknown model'),'我自己的项目 / unknown model');
 assert.equal(translate('en',null),null);assert.equal(translate('en','waiting_approval'),'waiting_approval');
});
test('all literal tr() strings in the app have English coverage, without translating business state keys',()=>{
 // The app uses explicit tr('authored text') calls; verify those without eval
 // or a parser dependency. Authored strings use escaped backslash/newline only.
 const source=fs.readFileSync(new URL('../ui/app.js',import.meta.url),'utf8');
 const matches=[...source.matchAll(/\btr\('((?:[^'\\]|\\.)*)'\)/g)];
 assert.ok(matches.length>500);
 for(const m of matches){const key=m[1].replace(/\\n/g,'\n').replace(/\\'/g,"'").replace(/\\\\/g,'\\');if(/[\u3400-\u9fff]/.test(key))assert.notEqual(translate('en',key),key,'Missing: '+key);}
 assert.doesNotMatch(source,/anon\([^)]*\)\s*!==\s*tr\(/);
});

test('display dates and quantities are stable in Chinese and English, including unknowns',async()=>{
 const {formatTimestamp,formatCount,formatDecimal}=await import('../ui/i18n.mjs');
 assert.equal(formatTimestamp(new Date(2026,11,30,9,3,5).getTime()),'2026-12-30 09:03:05');
 for(const bad of [null,undefined,NaN,Infinity,0,-1,9e99])assert.equal(formatTimestamp(bad),null);
 assert.equal(formatCount(1234567),'1,234,567');assert.equal(formatCount(0),'0');
 assert.equal(formatCount(null),null);assert.equal(formatCount(1.1),null);
 assert.equal(formatDecimal(1234.56),'1,234.6');assert.equal(formatDecimal(0),'0');
 assert.equal(formatDecimal(null),null);
});
