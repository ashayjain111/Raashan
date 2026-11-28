import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {respond} from './lib/http.mjs';

const assets={
  '/':['index.html','text/html; charset=utf-8'],
  '/app.js':['app.js','text/javascript; charset=utf-8'],
  '/style.css':['style.css','text/css; charset=utf-8'],
  '/icon.svg':['icon.svg','image/svg+xml'],
  '/pantry.jpg':['pantry.jpg','image/jpeg'],
  '/manifest.webmanifest':['manifest.webmanifest','application/manifest+json'],
  '/sw.js':['sw.js','text/javascript; charset=utf-8']
};
const port=Number(process.env.PORT||3000);
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path.startsWith('/api/'))return respond(req,res);
  const asset=assets[path];
  if(!asset||!['GET','HEAD'].includes(req.method)){
    res.writeHead(404);return res.end('Page not found');
  }
  try{
    const data=await readFile(new URL('./public/'+asset[0],import.meta.url));
    res.writeHead(200,{'Content-Type':asset[1],'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin'});
    res.end(req.method==='HEAD'?undefined:data);
  }catch{
    res.writeHead(500);res.end('Page unavailable');
  }
});
server.listen(port,'127.0.0.1',()=>console.log('Raashan http://127.0.0.1:'+server.address().port));
