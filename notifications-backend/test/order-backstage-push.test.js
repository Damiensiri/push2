import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {Miniflare} from "miniflare";
import worker from "../src/worker.js";

test("une commande notifie Backstage même si le temps réel et le mailer échouent",async t=>{
  const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("ok")}}',
    d1Databases:{DB:"order-push-test"},compatibilityDate:"2026-07-14"});
  t.after(()=>mf.dispose());
  const DB=await mf.getD1Database("DB");
  const schema=await readFile(new URL("../schema.sql",import.meta.url),"utf8");
  const statements=schema.replace(/--[^\n]*/g,"").match(/\s*CREATE TRIGGER[\s\S]*?END;|[^;]+;/g)||[];
  await DB.batch(statements.map(sql=>DB.prepare(sql.trim())));
  const tokenHash=Buffer.from(await crypto.subtle.digest("SHA-256",new TextEncoder().encode("client-session"))).toString("base64");
  await DB.batch([
    DB.prepare(`INSERT INTO users(id,email,first_name,last_name,password_hash,password_salt,password_iterations,created_at,updated_at)
      VALUES(1,'client@example.invalid','Camille','Test','x','x',1,'now','now')`),
    DB.prepare("INSERT INTO user_sessions(user_id,token_hash,created_at,expires_at) VALUES(1,?,'now','2099-01-01')").bind(tokenHash),
    DB.prepare("INSERT INTO catalog_products(id,category,name,price_cents,updated_at) VALUES('fixture','soins','Soin',1000,'now')"),
    DB.prepare("INSERT INTO admin_push_subscriptions(subscription_id,created_at,updated_at) VALUES('backstage-device','now','now')"),
    DB.prepare("INSERT INTO user_push_subscriptions(subscription_id,user_id,created_at,updated_at) VALUES('client-device',1,'now','now')")
  ]);
  let releaseMailer;
  const mailer=new Promise(resolve=>{releaseMailer=resolve;});
  let recordPush;
  const push=new Promise(resolve=>{recordPush=resolve;});
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async(url,options)=>{
    if(url==="https://mailer.example.invalid")return mailer;
    assert.equal(url,"https://api.onesignal.com/notifications");
    recordPush({key:options.headers.authorization,payload:JSON.parse(options.body)});
    return Response.json({id:"accepted"});
  };
  t.after(()=>{globalThis.fetch=originalFetch;});
  const env={DB,ADMIN_ONESIGNAL_APP_ID:"backstage-app",ADMIN_ONESIGNAL_REST_API_KEY:"backstage-key",
    ONESIGNAL_APP_ID:"client-app",ONESIGNAL_REST_API_KEY:"client-key",MAILER_ENDPOINT:"https://mailer.example.invalid",
    REALTIME_HUB:{idFromName:()=>({}),get:()=>({fetch:async()=>{throw new Error("Temps réel simulé indisponible");}})}};
  const deferred=[];
  const request=new Request("https://test.invalid/api/orders",{method:"POST",
    headers:{authorization:"Bearer client-session","content-type":"application/json"},
    body:JSON.stringify({source:"soins",items:[{productId:"fixture",quantity:1}]})});
  const responsePromise=worker.fetch(request,env,{waitUntil:promise=>deferred.push(promise)});
  const timeout=AbortSignal.timeout(3000);
  try{
    const delivery=await Promise.race([push,new Promise((_,reject)=>timeout.addEventListener("abort",()=>reject(timeout.reason),{once:true}))]);
    assert.equal(delivery.key,"Key backstage-key");
    assert.equal(delivery.payload.app_id,"backstage-app");
    assert.deepEqual(delivery.payload.include_subscription_ids,["backstage-device"]);
    assert.equal(delivery.payload.url,"https://backstage.damiensiri.com/orders.html");
    assert.equal(delivery.payload.headings.fr,"Nouvelle commande");
  }finally{
    releaseMailer(new Response(null,{status:503}));
    await responsePromise;
    await Promise.all(deferred);
  }
  const response=await responsePromise;
  assert.equal(response.status,201);
  assert.equal((await response.json()).email.sent,false);
});
