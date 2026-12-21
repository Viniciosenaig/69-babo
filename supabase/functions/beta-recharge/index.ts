import { createCheckoutHandler } from "./beta-recharge-edge.mjs";
Deno.serve(createCheckoutHandler({ env: (name: string) => Deno.env.get(name) }));
