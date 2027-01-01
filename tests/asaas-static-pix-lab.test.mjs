import test from "node:test";
import assert from "node:assert/strict";
import {createStaticPixLab} from "../finance/asaas-static-pix-lab.mjs";
const reservation={id:"sandbox-order-001",userId:"sandbox-user-001",amountCents:100,coins:10};
const qr={id:"sandbox-qr-00001",payload:"FIXTURE_ONLY_NOT_PAYABLE_123456789"};
const payment={id:"pay_fixture0001",pixQrCodeId:qr.id,billingType:"PIX",deleted:false,value:1,
  status:"RECEIVED",refunds:null,creditDate:"2026-12-28"};
const entry={id:"statement-fixture-001",type:"PAYMENT_RECEIVED",paymentId:payment.id,value:1};
const config={environment:"sandbox",qrApiKey:"$aact_fixture_qr_not_a_secret",readApiKey:"$aact_fixture_read_not_a_secret",addressKey:"fixture-not-a-real-pix-key"};
function mock({qrResponse=qr,list,detail=payment,statement,issueError=false,issueDelay=false}={}){
  let t=Date.parse("2026-12-28T20:00:00Z"), calls=[];
  const bank={list:list??{data:[payment],hasMore:false},detail,statement:statement??{data:[entry],hasMore:false}};
  const request=async (url,opts)=>{
    const u=new URL(url);assert.equal(u.origin,"https://api-sandbox.asaas.com");assert.equal(opts.redirect,"error");
    assert.equal(opts.headers.access_token,opts.method==="POST"?config.qrApiKey:config.readApiKey);
    calls.push({method:opts.method,path:u.pathname,query:u.searchParams,body:opts.body?JSON.parse(opts.body):null});
    let body;
    if(u.pathname==="/v3/pix/qrCodes/static"&&opts.method==="POST"){
      if(issueDelay)await new Promise(r=>setImmediate(r));
      if(issueError)throw new Error("timeout");
      body=qrResponse;
    }else if(u.pathname==="/v3/payments"&&opts.method==="GET")body=bank.list;
    else if(u.pathname.startsWith("/v3/payments/")&&opts.method==="GET")body=bank.detail;
    else if(u.pathname==="/v3/financialTransactions"&&opts.method==="GET")body=bank.statement;
    else throw new Error("Unexpected bank endpoint");
    return new Response(JSON.stringify(body),{status:200});
  };
  const lab=createStaticPixLab({...config,request,now:()=>t});
  lab.reserve(reservation);
  return {lab,calls,bank,advance:ms=>t+=ms};
}
const issue = lab=>lab.issue(reservation.id,reservation.userId);
const confirm = lab=>lab.reconcile(reservation.id,reservation.userId);
test("blocks production and requires injected transport",()=>{
  assert.throws(()=>createStaticPixLab({...config,environment:"production",request:async()=>{}}));
  assert.throws(()=>createStaticPixLab(config));
  assert.throws(()=>createStaticPixLab({...config,readApiKey:config.qrApiKey,request:async()=>{}}));
});
test("creates only a fixed-value single-use expiring QR, no payer/customer or checkout",async()=>{
  const {lab,calls}=mock();const q=await issue(lab);
  assert.equal(q.qrId,qr.id);assert.equal(q.testOnly,true);
  assert.deepEqual(calls[0].body,{addressKey:config.addressKey,description:"Recarga 69 BABO - Sandbox",
    value:1,format:"PAYLOAD",expirationSeconds:900,allowsMultiplePayments:false,externalReference:reservation.id});
  assert.equal(calls.length,1);assert.equal(lab.testBalance(reservation.userId),0);
});
test("duplicate issue reuses QR, only one POST",async()=>{
  const {lab,calls}=mock();assert.deepEqual(await issue(lab),await issue(lab));
  assert.equal(calls.filter(c=>c.method==="POST").length,1);
});
test("concurrent issue refuses second POST",async()=>{
  const {lab,calls}=mock({issueDelay:true});
  const one=issue(lab);await assert.rejects(issue(lab));await one;
  assert.equal(calls.filter(c=>c.method==="POST").length,1);
});
test("unknown issuance result never triggers another POST",async()=>{
  const {lab,calls}=mock({issueError:true});await assert.rejects(issue(lab));await assert.rejects(issue(lab));
  assert.equal(calls.length,1);
});
test("wrong account access and changed reservation blocked before network",async()=>{
  const {lab,calls}=mock();await assert.rejects(lab.issue(reservation.id,"sandbox-user-other"));
  await assert.rejects(lab.reconcile(reservation.id,"sandbox-user-other"));
  assert.throws(()=>lab.reserve({...reservation,amountCents:200}));assert.equal(calls.length,0);
});
test("no receipt leaves pending, no coins",async()=>{
  const {lab}=mock({list:{data:[],hasMore:false}});await issue(lab);
  assert.equal((await confirm(lab)).state,"pending");assert.equal(lab.testBalance(reservation.userId),0);
});
test("received and posted in statement credits test balance only",async()=>{
  const {lab,calls}=mock();await issue(lab);assert.deepEqual(await confirm(lab),
    {state:"credited",creditedNow:true,testOnly:true,realWalletCredited:false});
  assert.equal(calls[1].query.get("pixQrCodeId"),qr.id);
  assert.equal(calls[3].query.get("startDate"),payment.creditDate);
  assert.equal(lab.testBalance(reservation.userId),10);
});
test("eight concurrent reconciliations credit exactly once in the isolated process",async()=>{
  const {lab}=mock();await issue(lab);const results=await Promise.all(Array.from({length:8},()=>confirm(lab)));
  assert.equal(results.filter(r=>r.creditedNow).length,1);assert.equal(lab.testBalance(reservation.userId),10);
});
for(const delta of [{pixQrCodeId:"sandbox-qr-other"},{value:2},{billingType:"BOLETO"},{deleted:true},
  {refunds:[{}]},{status:"RECEIVED_IN_CASH"},{status:"REFUNDED"},{id:"pay_foreign1"},{creditDate:null}]){
  test("rejects detail mismatch "+JSON.stringify(delta),async()=>{
    const {lab}=mock({detail:{...payment,...delta}});await issue(lab);
    assert.equal((await confirm(lab)).creditedNow,false);assert.equal(lab.testBalance(reservation.userId),0);
  });
}
test("confirmed but not available never credits",async()=>{
  const {lab,calls}=mock({detail:{...payment,status:"CONFIRMED"}});await issue(lab);
  assert.equal((await confirm(lab)).state,"pending");assert.equal(calls.length,3);assert.equal(lab.testBalance(reservation.userId),0);
});
test("ambiguous multiple receipts or truncated list fail closed",async()=>{
  for(const list of [{data:[payment,payment],hasMore:false},{data:[payment],hasMore:true}]){
    const {lab}=mock({list});await issue(lab);assert.equal((await confirm(lab)).state,"review");
    assert.equal(lab.testBalance(reservation.userId),0);
  }
});
test("statement missing, wrong amount, incomplete or adverse means no credit",async()=>{
  for(const statement of [{data:[],hasMore:false},{data:[{...entry,value:2}],hasMore:false},
    {data:[entry],hasMore:true},{data:[entry,{...entry,id:"statement-refund-01",type:"PAYMENT_REVERSAL"}],hasMore:false}]){
    const {lab}=mock({statement});await issue(lab);assert.equal((await confirm(lab)).state,"review");
    assert.equal(lab.testBalance(reservation.userId),0);
  }
});
test("QR cannot be reused for a different order",async()=>{
  const {lab}=mock();await issue(lab);lab.reserve({...reservation,id:"sandbox-order-002",userId:"sandbox-user-002"});
  await assert.rejects(lab.issue("sandbox-order-002","sandbox-user-002"));
  assert.equal(lab.testBalance("sandbox-user-002"),0);
});
test("expired QR is not automatically issued again",async()=>{
  const {lab,calls,advance}=mock({list:{data:[],hasMore:false}});await issue(lab);advance(901000);
  await assert.rejects(issue(lab));assert.equal((await confirm(lab)).state,"review");
  assert.equal(calls.filter(c=>c.method==="POST").length,1);
});
test("later refund marks already credited simulated order for review, never duplicates",async()=>{
  const {lab,bank}=mock();await issue(lab);await confirm(lab);bank.detail={...payment,status:"REFUNDED"};
  assert.equal((await confirm(lab)).state,"review");assert.equal(lab.testBalance(reservation.userId),10);
});

test("late receipt is routed to manual review, not lost or automatically credited",async()=>{
  const {lab,advance}=mock();await issue(lab);advance(901000);
  assert.equal((await confirm(lab)).state,"review");assert.equal(lab.testBalance(reservation.userId),0);
});
