const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
test('beta deploy cannot target production worker or route',()=>{
 const cfg=JSON.parse(read('wrangler.jsonc'));
 assert.equal(cfg.name,'69-babo-beta');
 assert.equal(cfg.assets.directory,'./beta-public');
 assert.equal(cfg.workers_dev,true);
 assert.equal(cfg.route,undefined);assert.deepEqual(cfg.routes||[],[]);
 assert.equal(cfg.env,undefined);
});
test('beta assets have isolated Supabase, no indexing and no commercial permissions',()=>{
 const app=read('beta-public/beta.js'),headers=read('beta-public/_headers'),page=read('beta-public/index.html');
 assert.match(app,/https:\/\/qbqwppcpihcunmdbcodv\.supabase\.co/);
 assert.doesNotMatch(app,/kbaesuwpsrbnijtfepfz/);
 assert.match(app,/69babo-beta-auth/);
 assert.match(headers,/X-Robots-Tag: noindex/);assert.match(headers,/Cache-Control: no-store/);
 assert.match(headers,/camera=\(self\), microphone=\(self\), geolocation=\(\), payment=\(\)/);
 assert.match(page,/id="chat-workspace" hidden/);
});
