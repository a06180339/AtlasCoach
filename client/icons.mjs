import {Resvg} from '@resvg/resvg-js'
import {readFileSync,writeFileSync} from 'node:fs'
const svg=readFileSync('src/mark.svg')
const sizes=[16,20,24,32,40,48,64,96,128,256]
const header=Buffer.alloc(6+16*sizes.length)
header.writeUInt16LE(1,2);header.writeUInt16LE(sizes.length,4)
let pos=header.length
const imgs=sizes.map((s,i)=>{
 const bytes=new Resvg(svg,{fitTo:{mode:'width',value:s}}).render().asPng()
 let k=6+16*i
 header[k]=header[k+1]=s%256;header.writeUInt16LE(1,k+4);header.writeUInt16LE(32,k+6)
 header.writeUInt32LE(bytes.length,k+8);header.writeUInt32LE(pos,k+12);pos+=bytes.length
 return bytes
})
writeFileSync('src-tauri/icons/icon.ico',Buffer.concat([header,...imgs]))
writeFileSync('src-tauri/icons/icon.png',imgs.at(-1))
