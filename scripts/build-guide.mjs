// Run after npm run build. The demo directory deliberately excludes accounts and environment files.
import {build} from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
const dir='work/home/portable'
const result=await build({
  entryPoints:['server/demo-server.mjs'],platform:'node',format:'esm',target:'node22',
  banner:{js:"import {createRequire} from 'node:module';const require=createRequire(import.meta.url);"},
  bundle:true,legalComments:'eof',metafile:true,outfile:dir+'/server/start.mjs'
})
const notices=[]
const packages=new Set()
for(const f of Object.keys(result.metafile.inputs)){
  const match=f.match(/^(.+?node_modules\/(?:@[^/]+\/)?[^/]+|node_modules\/(?:@[^/]+\/)?[^/]+)\//)
  if(!match||packages.has(match[1]))continue
  const root=match[1]
  packages.add(root)
  const info=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'))
  const license=fs.readdirSync(root).find(n=>/^licen[cs]e(\.(md|txt))?$/i.test(n))
  notices.push(info.name+' '+info.version+' / '+info.license+'\n'+(license?fs.readFileSync(path.join(root,license),'utf8'):'https://www.npmjs.com/package/'+info.name))
}
fs.writeFileSync(dir+'/THIRD-PARTY.txt',notices.join('\n\n'))
fs.cpSync('dist',dir+'/dist',{recursive:true})
console.log('Bundled service and site',packages.size)
