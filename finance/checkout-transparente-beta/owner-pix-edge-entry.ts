
import postgres from 'npm:postgres@3.4.7';
import {makeCheckoutEdge} from './owner-pix-edge.mjs';
// Disarmed by default. This entrypoint never activates the route or seed by itself.
const dsn=Deno.env.get('SUPABASE_DB_URL');
const enabled=Boolean(dsn&&Deno.env.get('MP_OWNER_PILOT_ROUTE_ENABLED')==='true');
const sql=enabled?postgres(dsn,{prepare:false,max:2,connect_timeout:5,idle_timeout:10}):null;
const adapter=raw=>({query:async(s,args=[])=>({rows:await raw.unsafe(s,args)})});
const db=sql?{...adapter(sql),transaction:fn=>sql.begin(tx=>fn(adapter(tx)))}:null;
Deno.serve(db?makeCheckoutEdge({db,env:n=>Deno.env.get(n)}):()=>Response.json({status:'closed'},{status:503,headers:{'cache-control':'no-store'}}));
