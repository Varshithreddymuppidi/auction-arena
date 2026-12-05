import { createServer } from 'node:http'
import { existsSync } from 'node:fs'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { players as legacyPlayers } from '../src/data/players.ts'

type Credit={file:string;author:string;licence:string;licenceUrl:string;sourceUrl:string}
type ReviewPhoto={key:string;player:string;file:string;author:string;licence:string;licenceUrl:string;sourceUrl:string;rejected:boolean}
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const publicDir=path.join(root,'public')
const photoDir=path.join(publicDir,'players')
const manifestPath=path.join(root,'src','data','photos.json')
const rejectedPath=path.join(root,'src','data','photos.rejected.json')
const outputPath=path.join(root,'photo-review.html')
const extensions=new Set(['.jpg','.jpeg','.png','.webp'])
const manifest=JSON.parse(await readFile(manifestPath,'utf8')) as Record<string,Credit|null>
let rejected:string[]=[]
try{rejected=JSON.parse(await readFile(rejectedPath,'utf8')) as string[]}catch{}
const official=JSON.parse(await readFile(path.join(root,'src','data','ipl2027.json'),'utf8')) as {auctionPlayers:Array<{id:string;name:string}>;retainedPlayers:Array<{id:string;name:string}>}
const names=new Map<string,string>(legacyPlayers.map(player=>[player.id,player.name]))
for(const player of [...official.auctionPlayers,...official.retainedPlayers])names.set(player.id,player.name)
const reviews:ReviewPhoto[]=[]
const seen=new Set<string>()
const add=(key:string,file:string,credit:Credit|null|undefined)=>{
  const diskPath=path.join(publicDir,file.replace(/^\/+/,''))
  if(seen.has(diskPath)||!existsSync(diskPath))return
  seen.add(diskPath)
  reviews.push({key,player:names.get(key)??names.get(path.parse(file).name)??key,file:'/'+path.relative(publicDir,diskPath).replace(/\\/g,'/'),author:credit?.author??'Credit missing',licence:credit?.licence??'Credit missing',licenceUrl:credit?.licenceUrl??'',sourceUrl:credit?.sourceUrl??'',rejected:rejected.includes(key)})
}
for(const [key,credit] of Object.entries(manifest))if(credit?.file)add(key,credit.file,credit)
for(const filename of await readdir(photoDir)){
  if(!extensions.has(path.extname(filename).toLowerCase()))continue
  const key=path.parse(filename).name
  add(key,'/players/'+filename,manifest[key])
}
const records=JSON.stringify(reviews).replace(/</g,'\\u003c')
const html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Player photo review</title>'+
'<style>:root{font-family:Arial,sans-serif;color:#16181d;background:#f5f2ea}*{box-sizing:border-box}body{margin:0;padding:20px}header{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0;background:#f5f2ea;border-bottom:1px solid #d8d3c8}h1{margin:0;font-size:22px}#status{font-size:13px;color:#555}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px;padding:14px 0}.photo{display:flex;flex-direction:column;gap:6px;padding:8px;border:1px solid #d8d3c8;border-radius:6px}.photo img{width:100%;aspect-ratio:4/5;object-fit:cover;object-position:center 20%;background:#ddd}.photo b{font-size:14px}.photo p{margin:0;font-size:12px;line-height:1.4}.review{display:flex;align-items:center;gap:8px;font-size:13px}.review input{width:18px;height:18px;accent-color:#155b3b}button{min-height:38px;padding:0 12px;border:1px solid #155b3b;border-radius:5px;background:#155b3b;color:white;font-size:14px;cursor:pointer}</style>'+
'<body><header><h1>Player photo review ('+reviews.length+')</h1><span id="status">Rejections save to src/data/photos.rejected.json</span></header><main class="grid" id="grid"></main><script>'+
'const records='+records+';const grid=document.getElementById("grid");const status=document.getElementById("status");'+
'grid.innerHTML=records.map((photo,index)=>"<article class=\\"photo\\"><img loading=\\"lazy\\" src=\\""+photo.file.replace(/&/g,"&amp;").replace(/"/g,"&quot;")+"\\" alt=\\"\\"><b>"+escapeText(photo.player)+"</b><p>Photo: "+escapeText(photo.author)+"<br>Licence: "+escapeText(photo.licence)+"</p>"+(photo.sourceUrl?"<p><a href=\\""+escapeText(photo.sourceUrl)+"\\" target=\\"_blank\\" rel=\\"noreferrer\\">Source</a> | <a href=\\""+escapeText(photo.licenceUrl)+"\\" target=\\"_blank\\" rel=\\"noreferrer\\">Licence</a></p>":"")+"<label class=\\"review\\"><input type=\\"checkbox\\" data-index=\\""+index+"\\" "+(photo.rejected?"checked":"")+"> Reject photo</label></article>").join("");'+
'function escapeText(value){return String(value).replace(/[&<>"]/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;","\\"":"&quot;"}[char]))}'+
'async function save(){const values=records.filter((photo,index)=>grid.querySelector("[data-index=\\""+index+"\\"]").checked).map(photo=>photo.key);status.textContent="Saving...";try{const response=await fetch("/rejects",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(values)});if(!response.ok)throw new Error("Save failed");status.textContent="Saved "+values.length+" rejected photo(s) to src/data/photos.rejected.json"}catch{status.textContent="Could not save. Open this page from the local photo review server."}}grid.addEventListener("change",save);fetch("/rejects").then(response=>response.json()).then(values=>records.forEach((photo,index)=>grid.querySelector("[data-index=\\""+index+"\\"]").checked=values.includes(photo.key))).catch(()=>{});'+
'</script></body></html>'
await writeFile(outputPath,html,'utf8')
console.log('Created '+outputPath+' with '+reviews.length+' matched photo(s).')
if(process.argv.includes('--generate-only'))process.exit(0)
const server=createServer(async(request,response)=>{
  if(request.method==='GET'&&request.url==='/rejects'){
    try{response.writeHead(200,{'content-type':'application/json'}).end(await readFile(rejectedPath,'utf8'))}catch{response.writeHead(200,{'content-type':'application/json'}).end('[]')}
    return
  }
  if(request.method==='POST'&&request.url==='/rejects'){
    try{
      let body=''
      for await(const chunk of request)body+=chunk
      const values=JSON.parse(body) as unknown
      if(!Array.isArray(values)||values.some(value=>typeof value!=='string'))throw new Error('Invalid reject list')
      await writeFile(rejectedPath,JSON.stringify([...new Set(values)],null,2)+'\n','utf8')
      response.writeHead(200,{'content-type':'application/json'}).end('{"saved":true}')
    }catch{response.writeHead(400).end('Invalid reject list')}
    return
  }
  const filename=request.url==='/photo-review.html'?outputPath:request.url?.startsWith('/players/')?path.join(photoDir,path.basename(request.url)):null
  if(filename){
    try{const data=await readFile(filename);response.writeHead(200,{'content-type':filename.endsWith('.html')?'text/html; charset=utf-8':filename.endsWith('.png')?'image/png':filename.endsWith('.webp')?'image/webp':'image/jpeg'}).end(data)}catch{response.writeHead(404).end('Not found')}
    return
  }
  response.writeHead(404).end('Not found')
})
server.listen(4177,'127.0.0.1',()=>console.log('Photo review server: http://127.0.0.1:4177/photo-review.html'))
