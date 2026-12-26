// npm ci && node build.cjs. Tauri embeds dist/index.html.
const fs=require('node:fs'),path=require('node:path'),esbuild=require('esbuild');
const src=name=>path.join(__dirname,'src',name);
const read=name=>fs.readFileSync(src(name),'utf8').trim();
const vue=esbuild.buildSync({entryPoints:[src('graph.ts')],bundle:true,write:false,format:'iife',
  globalName:'Scene',minify:true,target:'es2021',define:{'process.env.NODE_ENV':'"production"',__VUE_OPTIONS_API__:'false',__VUE_PROD_DEVTOOLS__:'false',__VUE_PROD_HYDRATION_MISMATCH_DETAILS__:'false'}}).outputFiles[0].text;
const js=[vue,...['base','storage','library','resources','settings','llm-settings','link-assistant','graph','app'].map(name=>read(name+'.js'))].join('\n\n');
const css=['app','library','resources','graph','llm-settings','link-assistant'].map(name=>read(name+'.css')).join('\n');
new Function(js);
if (/<\/script/i.test(js)) throw new Error('Unexpected HTML delimiter in script');
const html=read('shell.html').replace('/*STYLES*/',()=>css).replace('/*SCRIPT*/',()=>js)
  .replace('@@PNG@@',fs.readFileSync(src('reference-art.png')).toString('base64'));
fs.mkdirSync('dist',{recursive:true});
if(fs.readdirSync('dist').some(name=>name!=='index.html'))throw Error('Unexpected file in dist/. Inspect before packaging.');
fs.writeFileSync('dist/index.html',html.replace(/<meta http-equiv="Content-Security-Policy".*?>/,''));
fs.writeFileSync('SuperEagle.html',html);
console.log('SuperEagle.html',Buffer.byteLength(html),'bytes');

