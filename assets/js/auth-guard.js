(function(){
const token=localStorage.getItem("ecurie_prod_session")||"";
const activityUrl=new URL("pwa-activity.js?v=20261210-activite-prod1",document.currentScript.src);
document.documentElement.style.visibility="hidden";
if(!token){location.replace("connexion.html");return;}
fetch("https://ecurie-notifications-prod.damiensiri-pro.workers.dev/api/auth/me",{
headers:{authorization:"Bearer "+token},cache:"no-store"
}).then(response=>{
if(!response.ok)throw new Error("Session invalide");
document.documentElement.style.visibility="";
if(location.pathname.endsWith("/meteo.html")){
  import(activityUrl.href).then(({trackPageActivity})=>trackPageActivity(token)).catch(()=>{});
}
}).catch(()=>{
localStorage.removeItem("ecurie_prod_session");location.replace("connexion.html");
});
})();
