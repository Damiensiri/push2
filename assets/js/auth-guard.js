(function(){
const token=localStorage.getItem("ecurie_prod_session")||"";
const guardUrl=new URL(document.currentScript.src);
const activityUrl=new URL("pwa-activity.js?v=20261210-activite-prod1",guardUrl);
const preferencesUrl=new URL("push-preferences.js",guardUrl);
preferencesUrl.search=guardUrl.search;
document.documentElement.style.visibility="hidden";
if(!token){location.replace("connexion.html");return;}
fetch("https://ecurie-notifications-prod.damiensiri-pro.workers.dev/api/auth/me",{
headers:{authorization:"Bearer "+token},cache:"no-store"
}).then(response=>{
if(!response.ok)throw new Error("Session invalide");
document.documentElement.style.visibility="";
if(location.pathname.endsWith("/meteo.html")){
  const startPush=()=>response.json()
    .then(({user})=>import(preferencesUrl.href).then(({initializePushPreferences})=>initializePushPreferences(user,token)))
    .catch(()=>{});
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",startPush,{once:true});
  else startPush();
  import(activityUrl.href).then(({trackPageActivity})=>trackPageActivity(token)).catch(()=>{});
}
}).catch(()=>{
localStorage.removeItem("ecurie_prod_session");location.replace("connexion.html");
});
})();
