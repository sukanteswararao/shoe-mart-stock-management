// One-time local-only key setup page. Run node tests/configure-gemini.mjs.
// The key is never sent to a third party by this helper, logged or echoed.
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const port=Number(process.argv[2]||3192);
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const envPath=path.join(root,'.env.local');
const nonce=randomBytes(24).toString('hex');
const setupPath=`/setup/${nonce}`;
const host=`127.0.0.1:${port}`;
let saved=false;
const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"};
function page(message='',complete=false){return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Shoe Mart · Gemini setup</title><style>body{margin:0;font:16px system-ui,sans-serif;background:#eff4fa;color:#18263a;display:grid;min-height:100dvh;place-items:center}main{box-sizing:border-box;max-width:460px;width:calc(100% - 32px);background:white;padding:28px;border-radius:22px;box-shadow:0 14px 45px #172f5a19}h1{font-size:26px;margin:6px 0 10px}p{line-height:1.55;color:#536177}label{display:block;font-weight:650;margin:22px 0 8px}input,button{box-sizing:border-box;width:100%;font:inherit;min-height:50px;border-radius:11px;padding:12px}input{border:1px solid #9cabc0}button{border:0;background:#2457d6;color:white;font-weight:700;margin-top:13px}a{color:#2457d6}.notice{background:#edf4ff;color:#214c9a;padding:12px;border-radius:10px}.brand{font-size:13px;font-weight:800;color:#2457d6}</style></head><body><main><div class="brand">SHOE MART</div><h1>${complete?'Gemini key saved':'Connect Gemini Vision'}</h1>${complete?'<p class="notice">Saved securely to .env.local. You can close this tab and tell ChatGPT “saved”.</p><p>Your existing stock and environment settings have not been changed.</p>':`<p>Get your key from <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer noopener">Google AI Studio</a>, then paste it below. This one-time setup page runs only on your computer.</p>${message?`<p class="notice">${message}</p>`:''}<form method="POST" action="${setupPath}" autocomplete="off"><label for="key">Gemini API key</label><input id="key" name="key" type="password" required minlength="20" maxlength="200" autocomplete="off" autocapitalize="none" spellcheck="false"><button type="submit">Save private API key</button></form><p>Never share your API key in chat or GitHub. The key remains server-side.</p>`}</main></body></html>`}
const server=http.createServer(async(req,res)=>{
  if(req.headers.host!==host||req.url!==setupPath||saved){res.writeHead(404,headers);res.end('Setup unavailable.');return;}
  if(req.method==='GET'){res.writeHead(200,headers);res.end(page());return;}
  // The embedded browser may send an opaque Origin on form submission. The
  // loopback-only listener, exact Host and 192-bit one-time path capability
  // guard this request without requiring a particular browser Origin header.
  if(req.method!=='POST'||!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded')){res.writeHead(403,headers);res.end('Forbidden: unexpected request. Reopen the setup portal.');return;}
  let body='';
  try{
    for await(const chunk of req){body+=chunk;if(body.length>2048){res.writeHead(413,headers);res.end('Request too large');return;}}
    const raw=new URLSearchParams(body).get('key')||'';
    const received=raw.length;
    body='';
    // Accept plain keys, shell/ENV assignments, quoted keys, and accidental
    // newlines or invisible characters copied from the AI Studio UI.
    let key=raw.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g,'').trim()
      .replace(/^(?:export\s+)?(?:GEMINI_API_KEY|GOOGLE_API_KEY|API_KEY)\s*[:=]\s*/i,'')
      .trim().replace(/^["'`]|["'`]$/g,'').replace(/\s+/g,'');
    if(!/^[A-Za-z0-9_-]{20,200}$/.test(key)){
      const matches=raw.match(/AIza[A-Za-z0-9_-]{33,}/g)||[];
      if(matches.length===1)key=matches[0];
    }
    if(key.length<20||key.length>200||/[\x00-\x1f\x7f]/.test(key)){
      const message=received===0?'No key text reached the server. Try pasting again, or use the local file setup.':`Received ${received} characters. Please paste one complete key without control characters.`;
      console.log(`Key validation did not pass (received ${received} characters; no secret logged).`);
      res.writeHead(400,headers);res.end(page(message));return;
    }
    const previous=await readFile(envPath,'utf8').catch(error=>{if(error.code==='ENOENT')return '';throw error;});
    const lines=previous.split(/\r?\n/).filter(line=>!/^\s*(?:export\s+)?GEMINI_API_KEY(?:_BASE64)?\s*=/.test(line));
    while(lines.length&&!lines.at(-1))lines.pop();
    // Accept punctuation and unfamiliar provider key formats without assuming
    // they are valid. Let the actual API verify the credential. Encoding avoids
    // introducing dotenv quoting, expansion or comment characters.
    lines.push(/^[A-Za-z0-9_-]+$/.test(key)?`GEMINI_API_KEY=${key}`:`GEMINI_API_KEY_BASE64=${Buffer.from(key,'utf8').toString('base64')}`,'');
    await writeFile(envPath,lines.join('\r\n'),{encoding:'utf8',mode:0o600});
    saved=true;res.writeHead(200,headers);res.end(page('',true));
    console.log('Gemini API key saved successfully.');
    setTimeout(()=>server.close(),1000).unref();
  }catch{res.writeHead(500,headers);res.end(page('Could not save the key. Please check file permissions and retry.'));}
});
server.listen(port,'127.0.0.1',()=>console.log(`http://${host}${setupPath}`));
setTimeout(()=>server.close(),30*60*1000).unref();
