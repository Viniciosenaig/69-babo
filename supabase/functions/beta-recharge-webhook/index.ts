import { createWebhookHandler } from "./beta-recharge-edge.mjs";
Deno.serve(createWebhookHandler({ env: (name: string) => Deno.env.get(name) }));
