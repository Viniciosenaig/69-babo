import { handler } from './core.mjs';
Deno.serve(handler({env:(name:string)=>Deno.env.get(name)}));
