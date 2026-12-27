import {makeRelayEndpoint} from './relay-endpoint.mjs';
Deno.serve(makeRelayEndpoint({
 enabled:Deno.env.get('BETA_XIRSYS_ENABLED')==='true',
 projectUrl:Deno.env.get('SUPABASE_URL'),
 publicKey:Deno.env.get('SUPABASE_ANON_KEY'),
 secret:Deno.env.get('BETA_XIRSYS_SECRET')
}));
