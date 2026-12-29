// Generate the exact self-contained deploy bundles; does not deploy or read secrets.
import {mkdir,copyFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,join,dirname} from 'node:path';
const here=dirname(fileURLToPath(import.meta.url));
const target=process.argv[2];
if(!target)throw Error('Provide an isolated output directory');
const root=resolve(target);
for(const name of ['beta-recharge','beta-recharge-webhook']){
 const out=join(root,name);
 await mkdir(out,{recursive:true});
 await copyFile(join(here,'..','supabase','functions',name,'index.ts'),join(out,'index.ts'));
 for(const module of ['beta-recharge-edge.mjs','mercadopago-checkout-beta.mjs','mercadopago-sandbox.mjs'])await copyFile(join(here,module),join(out,module));
}
