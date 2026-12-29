import staticText from './locales/en-static.mjs';
import graphText from './locales/en-dynamic-graph.mjs';
import taskText from './locales/en-dynamic-task.mjs';
import setupText from './locales/en-dynamic-setup.mjs';
import extraText from './locales/en-extra.mjs';
const dictionary=Object.freeze({...staticText,...graphText,...taskText,...setupText,...extraText});
export const LANGUAGE_KEY='cliGraphLanguage';
export const validLocale=value=>value==='en'?'en':'zh-CN';
export function readLocale(storage){try{return validLocale(storage?.getItem(LANGUAGE_KEY));}catch{return 'zh-CN';}}
export function persistLocale(storage,locale){try{storage.setItem(LANGUAGE_KEY,validLocale(locale));return true;}catch{return false;}}
export function translate(locale,authoredText){
 return locale==='en'&&typeof authoredText==='string'&&Object.hasOwn(dictionary,authoredText)?dictionary[authoredText]:authoredText;
}
export function localizeStatic(document,locale){
 document.documentElement.lang=locale;
 if(locale!=='en')return;
 // Run once before UI renders. Only translate packaged copy, not provider data.
 const walk=document.createTreeWalker(document.documentElement,4);let node;
 while(node=walk.nextNode()){
  const value=node.nodeValue,key=value.trim();
  if(Object.hasOwn(staticText,key))node.nodeValue=value.replace(key,staticText[key]);
 }
 for(const el of document.querySelectorAll('[aria-label],[title],[placeholder],[alt]')){
  for(const attr of ['aria-label','title','placeholder','alt']){
   const value=el.getAttribute(attr);
   if(value!==null&&Object.hasOwn(staticText,value))el.setAttribute(attr,staticText[value]);
  }
 }
}
