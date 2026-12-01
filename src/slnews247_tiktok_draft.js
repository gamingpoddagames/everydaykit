// Owner-only TikTok Sandbox draft upload. Never invokes Direct Post.
const KEY="slnews247-sandbox-owner-authorization";
const LIMIT=8*1024*1024;
const h={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"};
const respond=(message,status=200)=>new Response(message,{status,headers:{...h,"Content-Type":"text/plain; charset=utf-8"}});
function equal(a,b){if(typeof a!=="string"||typeof b!=="string"||a.length!==b.length||a.length<32)return false;let x=0;for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);return x===0;}
function decode(s){return Uint8Array.from(atob(s),c=>c.charCodeAt(0));}
async function token(env){
 const saved=await env.TIKTOK_AUTH.get(KEY);
 if(!saved)throw Error("Sandbox OAuth connection not found");
 const obj=JSON.parse(saved);
 const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(env.TIKTOK_ENCRYPTION_SECRET));
 const key=await crypto.subtle.importKey("raw",hash,{name:"AES-GCM"},false,["decrypt"]);
 const clear=await crypto.subtle.decrypt({name:"AES-GCM",iv:decode(obj.iv)},key,decode(obj.ciphertext));
 return JSON.parse(new TextDecoder().decode(clear));
}
export async function handleSLNewsDraft(request,env){
 if(request.method==="GET"){
  return new Response('<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>SL NEWS Sandbox draft test</title><body style="font:17px system-ui;max-width:600px;margin:5vh auto;padding:20px"><h2>SL NEWS 24/7 - Sandbox draft test</h2><p>Uploads one MP4 to TikTok inbox/drafts only. It will not publish publicly. Use a video you own, 1-8 MB.</p><form method="post" enctype="multipart/form-data"><label>Owner authorization key <input type="password" name="admin_key" required></label><p><input type="file" name="video" accept="video/mp4" required></p><button>Upload test draft</button></form></body></html>',{headers:{...h,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'"}});
 }
 if(request.method!=="POST")return respond("Method not allowed",405);
 if(!env.TIKTOK_AUTH?.get||!env.SLNEWS247_OAUTH_ADMIN_KEY||!env.TIKTOK_ENCRYPTION_SECRET)return respond("Worker configuration incomplete",503);
 if(Number(request.headers.get("content-length")||0)>LIMIT+100000)return respond("Video too large",413);
 let form;try{form=await request.formData();}catch{return respond("Invalid form",400);}
 if(!equal(form.get("admin_key"),env.SLNEWS247_OAUTH_ADMIN_KEY))return respond("Unauthorized",403);
 const file=form.get("video");
 if(!(file instanceof File)||file.size<1024||file.size>LIMIT||file.type!=="video/mp4")return respond("Choose an MP4 between 1 KB and 8 MB",400);
 const header=new Uint8Array(await file.slice(0,16).arrayBuffer());
 if(String.fromCharCode(...header.slice(4,8))!=="ftyp")return respond("Not an MP4 container",400);
 let auth;try{auth=await token(env);}catch{return respond("Cannot read authorized Sandbox token. Reconnect TikTok.",503);}
 if(!String(auth.scope||"").split(",").includes("video.upload"))return respond("video.upload permission missing",403);
 if(Date.now()>Number(auth.expires_at||0)-60000)return respond("Sandbox token expired. Reconnect TikTok before testing.",401);
 let init;
 try{
  const response=await fetch("https://open.tiktokapis.com/v2/post/publish/inbox/video/init/",{method:"POST",headers:{"Authorization":"Bearer "+auth.access_token,"Content-Type":"application/json"},body:JSON.stringify({source_info:{source:"FILE_UPLOAD",video_size:file.size,chunk_size:file.size,total_chunk_count:1}}),signal:AbortSignal.timeout(20000)});
  init=await response.json();
  if(!response.ok||init.error?.code!=="ok"||!init.data?.upload_url)return respond("TikTok draft initialization failed: "+String(init.error?.code||response.status),502);
 }catch{return respond("TikTok draft initialization unavailable",502);}
 try{
  const bytes=await file.arrayBuffer();
  const uploaded=await fetch(init.data.upload_url,{method:"PUT",headers:{"Content-Type":"video/mp4","Content-Length":String(file.size),"Content-Range":"bytes 0-"+(file.size-1)+"/"+file.size},body:bytes,signal:AbortSignal.timeout(60000)});
  if(!uploaded.ok)return respond("TikTok draft binary upload failed (HTTP "+uploaded.status+")",502);
 }catch{return respond("TikTok draft binary upload timed out or failed",502);}
 return respond("Sandbox draft upload accepted by TikTok. Check TikTok inbox for the draft. Nothing was published publicly.");
}
