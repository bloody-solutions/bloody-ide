// Package the site's offline layers. Desktop draws and animates them in Blood.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { gunzipSync } from 'node:zlib';
import { gothic } from '../browser/host/gothic.mjs';
import { performances } from '../browser/host/countess-lines.mjs';
import { webSources } from '../browser/host/web-catalogue.mjs';
const lib = process.argv[2];
const host = new URL('../browser/host/', import.meta.url);
const require = createRequire(new URL('package.json', host));
const sharp = require('sharp');
const read = file => readFileSync(new URL(file, host));
const decode = url => Buffer.from(url.split(',')[1].slice(0, -2), 'base64');
const out = join(lib, 'scene');
mkdirSync(out, { recursive: true });
const save = (name, data) => writeFileSync(join(out, name + '.rgba'), data);
const plates = async (name, image, w, h) => {
  const dst = await image.resize(w, h, {fit:'fill'}).ensureAlpha().raw().toBuffer();
  if (dst.length !== w * h * 4) throw Error('Bad layer ' + name);
  save(name, dst);
};
await plates('castle', sharp(read('citadel.webp')), 1600, 666);
for (let i=0;i<8;i++) {
  await plates('bat'+i, sharp(decode(gothic.bat)).extract({left:0,top:80*i,width:100,height:80}), 100, 80);
}
const wing = sharp(decode(gothic.wing),{density:180});
await plates('left', wing.clone(), 278, 84);
await plates('right', wing.flop(), 278, 84);
function ellipse(bytes,w,h,cx,cy,rx,ry,solid){
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    let t = Math.hypot((x/w-cx)/rx,(y/h-cy)/ry);
    let at = (y*w+x)*4+3;
    bytes[at] = Math.round(bytes[at]*Math.min(1,Math.max(0,(1-t)/(1-solid))));
  }
}
for(const pose of ['smile','laugh']){
  const rgba=await sharp(read('countess-'+pose+'.webp')).ensureAlpha().raw().toBuffer();
  ellipse(rgba,700,582,pose==='laugh'?.48:.55,.14,.59,.83,.62);
  save(pose,rgba);
}
for (const [file,w,h,n] of [['speech',168,132,4],['blink',245,92,1]]){
  for(let i=0;i<n;++i){
    const rgba=await sharp(read('countess-'+file+'.webp')).extract({left:w*i,top:0,width:w,height:h}).ensureAlpha().raw().toBuffer();
    ellipse(rgba,w,h,.5,.5,.5,.5,.70);
    save(file+i,rgba);
  }
}
for(let i=0;i<2;++i){
  const rgba=await sharp(read('horns.webp')).extract({left:384*i,top:0,width:384,height:384}).ensureAlpha().raw().toBuffer();
  for(let y=244;y<384;y++)for(let x=0;x<384;x++) rgba[(y*384+x)*4+3]*=Math.max(0,(360-y)/116);
  save('horn'+i,rgba);
}
const wrath=JSON.parse(read('wrath/lips.json'));
for (const [key,shape] of Object.entries(wrath)) {
  performances[key]={blink:2100,lips:[...shape].map((s,i)=>[100*i,s])};
}
for(const [key,pose] of Object.entries(performances)){
  const map=Array.from({length:160},(_,i)=>{
    const ms = i*25;
    const lip = pose.lips.findLast(([at])=>ms>=at)?.[1] || '-';
    const eye = ms >= pose.blink-40 && ms < pose.blink+90;
    return '0123456789'['-MOEA'.indexOf(lip)+(eye?5:0)];
  }).join('');
  writeFileSync(join(out,key+'.track'),map);
}
for (const [i,name] of ['wood','dress','watch','grab','face','bark','eye'].entries()) {
  await plates('night'+i,sharp(read('night-'+name+'.webp')), [1280,404,1280,1280,960,500,1280][i], [720,1088,720,720,960,750,720][i]);
}
const data=Buffer.alloc(640*360*4);
for(let y=0;y<360;y++) for(let x=0;x<640;x++){
  const r=Math.hypot((x-320)/208,(y-180)/190);
  data[(y*640+x)*4+3]=Math.floor(Math.min(1,.04+.96*r**2.5)*255);
}
save('beam',data);
// The web worker stores a compressed source map. Only unpack trusted paths.
const ref=join(lib,'reference');
mkdirSync(ref,{recursive:true});
for(const [key,bytes] of Object.entries({...JSON.parse(read('../catalogue/sources.json')), ...webSources()})) {
  if(!/^(std|pkg\/web)\/[a-zA-Z0-9_/-]+\.blood$/.test(key)) throw Error('Bad source name '+key);
  writeFileSync(join(ref,key.replaceAll('/','@')),gunzipSync(Buffer.from(bytes,'base64')));
}
