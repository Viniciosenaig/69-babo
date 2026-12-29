import { simulationHandler } from './core.mjs';
Deno.serve(simulationHandler({env:(key:string)=>Deno.env.get(key)}));
