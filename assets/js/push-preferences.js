const PUSH_API="https://ecurie-notifications-prod.damiensiri-pro.workers.dev/api/push";
const INSTALLATION_KEY="ecurie_prod_push_installation";

export async function initializePushPreferences(user,token){
  if(!user?.id)return;

  const invitation=document.getElementById("pushInvitation");
  const controls=document.getElementById("pushSettings");
  const enable=document.getElementById("activatePushBtn");
  const disable=document.getElementById("deactivatePushBtn");
  const feedback=document.getElementById("pushSettingsMessage");
  const browserPermission=()=>globalThis.Notification?.permission||"default";
  let installation=localStorage.getItem(INSTALLATION_KEY);
  if(!installation){
    installation=crypto.randomUUID();
    localStorage.setItem(INSTALLATION_KEY,installation);
  }
  const key=`ecurie_prod_push_preference:${user.id}:${installation}`;
  function readLocal(){
    try{return JSON.parse(localStorage.getItem(key));}catch{return null;}
  }
  const preferencePath="preference?"+new URLSearchParams({installationId:installation});
  let choice=readLocal()?.choice||null;
  let choiceConfirmed=Boolean(choice);
  let choiceVersion=0;
  let sdk=null;
  let busy=false;
  let syncRequest=null;
  let serverChoice=null;
  let restoreRequest=null;
  let lastRestoreToken=null;
  let refreshRequest=null;
  let registeredId=null;
  let registrationFailed=false;
  let verificationVersion=0;
  let reactivationDialog=null;
  let reactivationTimer=null;
  let reactivationShown=false;
  const reactivationKey=`${key}:reactivation-dismissed`;

  async function api(path,method="GET",body=null){
    if(localStorage.getItem("ecurie_prod_session")!==token)throw new Error("Session modifiée");
    const response=await fetch(`${PUSH_API}/${path}`,{
      method,cache:"no-store",
      headers:{authorization:"Bearer "+token,...(body?{"content-type":"application/json"}:{})},
      ...(body?{body:JSON.stringify(body)}:{})
    });
    if(!response.ok)throw new Error("Réglage des notifications indisponible");
    return response.json();
  }

  function storeLocal(value,pending=false){
    localStorage.setItem(key,JSON.stringify({choice:value,pending}));
    choice=value;
  }

  function syncChoice(){
    if(syncRequest)return syncRequest;
    const pending=readLocal();
    if(!pending?.pending)return Promise.resolve();
    syncRequest=api(preferencePath,"PUT",{choice:pending.choice}).then(()=>{
      serverChoice=pending.choice;
      const latest=readLocal();
      if(latest?.choice===pending.choice&&latest.pending)storeLocal(latest.choice);
    }).catch(()=>{}).finally(()=>{
      syncRequest=null;
      const latest=readLocal();
      if(latest?.pending&&latest.choice!==pending.choice)void syncChoice();
    });
    return syncRequest;
  }

  async function loadChoice(){
    if(readLocal()?.pending){await syncChoice();return;}
    const version=choiceVersion;
    try{
      const data=await api(preferencePath);
      if(version===choiceVersion&&!readLocal()?.pending){
        choiceConfirmed=true;
        serverChoice=data.choice;
        storeLocal(data.choice);
      }
    }catch(error){}
  }

  const subscription=()=>sdk?.User?.PushSubscription;
  const permission=()=>sdk?.Notifications?.permissionNative||browserPermission();
  const supported=()=>sdk?.Notifications?.isPushSupported?.()===true;

  function needsReactivation(){
    return !busy&&!restoreRequest&&choice==="accepted"&&serverChoice==="accepted"
      &&supported()&&(permission()!=="granted"||subscription()?.optedIn===false);
  }

  function dismissReactivation(){
    try{sessionStorage.setItem(reactivationKey,"1");}catch{}
    reactivationDialog?.close();
  }

  function updateReactivation(){
    clearTimeout(reactivationTimer);
    if(!needsReactivation()){
      if(reactivationDialog?.open)reactivationDialog.close();
      return;
    }
    if(reactivationShown||document.visibilityState==="hidden")return;
    try{if(sessionStorage.getItem(reactivationKey)==="1")return;}catch{}
    reactivationTimer=setTimeout(()=>{
      if(!needsReactivation()||document.visibilityState==="hidden")return;
      const otherDialog=document.querySelector("dialog[open]");
      if(otherDialog){
        otherDialog.addEventListener("close",updateReactivation,{once:true});
        return;
      }

      const blocked=permission()==="denied";
      if(!document.querySelector('link[href*="/css/push-preferences.css"]')){
        const stylesheet=document.createElement("link");
        const url=new URL("../css/push-preferences.css",import.meta.url);
        url.search=new URL(import.meta.url).search;
        stylesheet.rel="stylesheet";
        stylesheet.href=url.href;
        document.head.appendChild(stylesheet);
      }
      const dialog=document.createElement("dialog");
      dialog.id="pushReactivation";
      dialog.className="push-invitation";
      dialog.setAttribute("aria-labelledby","pushReactivationTitle");
      dialog.setAttribute("aria-describedby","pushReactivationMessage");
      dialog.innerHTML=`
        <h2 id="pushReactivationTitle">Réactiver les notifications</h2>
        <p id="pushReactivationMessage">${blocked
          ?"Pour recevoir à nouveau les alertes et les rappels, autorisez les notifications de l’écurie dans les réglages de cet appareil."
          :"Réactivez les notifications sur cet appareil pour recevoir à nouveau les alertes et les rappels."}</p>
        <div class="push-actions">
          <button type="button" class="${blocked?"push-primary":"push-secondary"}" data-dismiss autofocus>${blocked?"J’ai compris":"Plus tard"}</button>
          ${blocked?"":'<button type="button" class="push-primary" data-reactivate>Réactiver</button>'}
        </div>`;
      dialog.querySelector("[data-dismiss]").addEventListener("click",dismissReactivation);
      dialog.querySelector("[data-reactivate]")?.addEventListener("click",()=>{
        dismissReactivation();
        void setChoice("accepted");
      });
      dialog.addEventListener("cancel",event=>{
        event.preventDefault();
        dismissReactivation();
      });
      dialog.addEventListener("close",()=>dialog.remove(),{once:true});
      document.body.appendChild(dialog);
      reactivationDialog=dialog;
      reactivationShown=true;
      dialog.showModal();
    },1200);
  }

  async function saveSubscription(id,method="PUT"){
    if(!id)return null;
    return api("subscription",method,{subscriptionId:id,installationId:installation});
  }

  function updateControls(){
    if(!controls)return;
    controls.hidden=false;
    const allowed=choice==="accepted";
    const declined=choice==="declined";
    const native=permission();
    const current=subscription();
    const enabledOnDevice=allowed&&native==="granted"&&current?.optedIn===true;
    const restoring=allowed&&Boolean(restoreRequest);
    const pending=readLocal()?.pending;
    const active=enabledOnDevice&&!pending&&Boolean(registeredId)&&registeredId===current.id;
    enable.textContent=enabledOnDevice&&!active?"Vérifier l’abonnement":"Activer les notifications";
    enable.hidden=active;
    enable.disabled=busy||restoring||!supported()||native==="denied";
    disable.hidden=declined;
    disable.disabled=busy;
    const label=active?"Notifications actives sur cet appareil.":
      declined?"Notifications désactivées sur cet appareil.":
      native==="denied"?"Notifications bloquées dans les réglages de cet appareil.":
      !supported()?"Sur iPhone, ouvrez la PWA depuis l’écran d’accueil pour activer les notifications.":
      enabledOnDevice&&registrationFailed?"Impossible de synchroniser l’abonnement. Réessayez.":
      enabledOnDevice||restoring?"Synchronisation de l’abonnement en cours.":
      allowed?"Notifications à activer sur cet appareil.":"Choisissez si vous souhaitez recevoir des notifications sur cet appareil.";
    feedback.textContent=label+(pending?" Choix en attente de synchronisation.":"");
  }

  async function verifySubscription(){
    const version=++verificationVersion;
    const current=subscription();
    if(!busy&&choice==="accepted"&&serverChoice==="accepted"&&permission()==="granted"
      &&current?.optedIn===false&&current.token&&current.token!==lastRestoreToken&&!restoreRequest){
      // With an existing push token, OneSignal can opt in without requesting permission.
      lastRestoreToken=current.token;
      restoreRequest=(async()=>current.optIn())().catch(()=>{});
      updateControls();
    }
    if(restoreRequest){
      const pending=restoreRequest;
      await pending;
      if(restoreRequest===pending)restoreRequest=null;
    }
    if(version!==verificationVersion)return;
    const optedIn=permission()==="granted"&&current?.optedIn===true;
    if(!optedIn||choice!=="accepted"||registeredId!==current.id)registeredId=null;
    registrationFailed=false;
    updateControls();
    updateReactivation();
    if(!current)return;
    if(choice==="declined"){
      const id=current.id;
      if(current.optedIn===true)await current.optOut();
      await saveSubscription(id,"DELETE");
      return;
    }
    if(!optedIn)return;
    // Keep an existing OneSignal opt-in when there is no recorded choice for this installation.
    if(choice===null&&choiceConfirmed){
      choiceVersion++;
      storeLocal("accepted",true);
      invitation?.close();
    }
    if(choice!=="accepted")return;
    if(!current.id){
      updateControls();
      return;
    }
    const id=current.id;
    await syncChoice();
    if(version!==verificationVersion||choice!=="accepted"||current.id!==id)return;
    try{
      if(readLocal()?.pending)throw new Error("Choix en attente de synchronisation");
      const result=await saveSubscription(id);
      if(result?.registered!==true)throw new Error("Abonnement non enregistré");
      if(version===verificationVersion&&choice==="accepted"&&permission()==="granted"&&current.optedIn===true&&current.id===id){
        registeredId=id;
      }
    }catch{
      if(version===verificationVersion){
        registeredId=null;
        registrationFailed=true;
      }
    }
    if(version===verificationVersion)updateControls();
  }

  async function setChoice(value){
    if(busy)return;
    busy=true;
    verificationVersion++;
    registeredId=null;
    registrationFailed=false;
    choiceVersion++;
    choiceConfirmed=true;
    storeLocal(value,true);
    invitation?.close();
    updateControls();
    updateReactivation();
    const saved=syncChoice();
    try{
      if(value==="accepted"&&supported()){
        // Invoke the native prompt in the tap handler, before awaiting the server.
        if(permission()==="default")await sdk.Notifications.requestPermission();
        if(permission()==="granted"&&subscription()?.optedIn!==true)await subscription().optIn();
      }
      await saved;
      await verifySubscription();
    }catch(error){}
    finally{
      busy=false;
      updateControls();
      updateReactivation();
    }
  }

  function mountActions(){
    enable?.addEventListener("click",()=>setChoice("accepted"));
    disable?.addEventListener("click",()=>setChoice("declined"));
    document.getElementById("pushInviteAccept")?.addEventListener("click",()=>setChoice("accepted"));
    document.getElementById("pushInviteDecline")?.addEventListener("click",()=>setChoice("declined"));
    invitation?.addEventListener("cancel",event=>{
      event.preventDefault();
      void setChoice("declined");
    });
    const refresh=()=>{
      if(busy||refreshRequest)return;
      lastRestoreToken=null;
      refreshRequest=loadChoice().then(()=>{
        if(!busy)return verifySubscription();
      }).catch(()=>{}).finally(()=>{refreshRequest=null;});
    };
    window.addEventListener("online",refresh);
    window.addEventListener("pageshow",event=>{if(event.persisted)refresh();});
    window.addEventListener("storage",event=>{
      if(event.key!==key)return;
      choiceVersion++;
      choice=readLocal()?.choice||null;
      if(choice)invitation?.close();
      if(!busy)verifySubscription().catch(()=>{});
    });
    document.addEventListener("visibilitychange",()=>{
      if(document.visibilityState==="visible")refresh();
    });
  }

  mountActions();
  await loadChoice();
  updateControls();
  if(!invitation&&!controls&&choice!=="accepted"&&browserPermission()!=="granted")return;
  if(invitation&&choice==="declined"&&!controls&&browserPermission()!=="granted")return;

  // Typical Site settings can inject the vendor prompt independently of our own dialog.
  const style=document.createElement("style");
  style.textContent="#onesignal-slidedown-container,.onesignal-slidedown-container,#onesignal-popover-container,.onesignal-popover-container{display:none!important}";
  document.head.appendChild(style);

  window.OneSignalDeferred=window.OneSignalDeferred||[];
  window.EcuriePushIdentity={
    async logout(){
      if(!sdk)return;
      verificationVersion++;
      try{await saveSubscription(subscription()?.id,"DELETE");}catch(error){}
      try{await sdk.logout();}catch(error){}
    }
  };
  window.OneSignalDeferred.push(async OneSignal=>{
    try{
      await OneSignal.init({appId:"85a477ff-3d8d-4975-960d-c7e69100a0ff",notifyButton:{enable:false},welcomeNotification:{disable:true},
        serviceWorkerPath:"OneSignalSDKWorker.js",serviceWorkerParam:{scope:"/"},
        promptOptions:{slidedown:{prompts:[{type:"push",autoPrompt:false}]}}});
      await OneSignal.login(`prod-user-${user.id}`);
      sdk=OneSignal;
      const check=()=>{if(!busy&&!restoreRequest)verifySubscription().catch(()=>{});};
      subscription().addEventListener("change",check);
      sdk.Notifications.addEventListener("permissionChange",check);
      await verifySubscription().catch(()=>{});
      if(invitation&&choiceConfirmed&&choice===null&&supported())invitation.showModal();
    }catch(error){
      if(feedback)feedback.textContent="Réglages de notification indisponibles pour le moment.";
    }
  });

  if(!document.querySelector("script[data-onesignal-production]")){
    const script=document.createElement("script");
    script.src="https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js";
    script.defer=true;
    script.dataset.onesignalProduction="";
    document.head.appendChild(script);
  }
}
