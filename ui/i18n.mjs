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

// Deliberately locale-independent display formats; IDs and source evidence stay exact.
const integerFormatter=new Intl.NumberFormat('en-US',{maximumFractionDigits:0});
const decimalFormatter=new Intl.NumberFormat('en-US',{maximumFractionDigits:1});
export const formatCount=value=>Number.isSafeInteger(value)&&value>=0?integerFormatter.format(value):null;
export const formatDecimal=value=>typeof value==='number'&&Number.isFinite(value)?decimalFormatter.format(value):null;
export function formatTimestamp(value){
 if(!Number.isFinite(value)||value<=0)return null;
 const d=new Date(value);if(!Number.isFinite(d.getTime()))return null;
 const pad=n=>String(n).padStart(2,'0');
 return String(d.getFullYear()).padStart(4,'0')+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+' '+pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds());
}
